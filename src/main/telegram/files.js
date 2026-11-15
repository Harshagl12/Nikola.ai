'use strict';
// File search, listing, and transfer services for Telegram Remote Access.
// Enforces allowed-root containment, sensitive-file exclusions, depth/size/time limits, and cancellation.

const fs = require('fs');
const path = require('path');
const { formatBytes } = require('./system');

const MAX_SEARCH_DEPTH = 5;
const MAX_SEARCH_FILES = 10000;
const MAX_SEARCH_RESULTS = 20;
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB Telegram Bot API limit
const SEARCH_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes
const MAX_RECENT_FILES = 15;

// Sensitive filename patterns blocked from search and retrieval
const SENSITIVE_FILENAME_REGEX = /(^\..*)|(\.(env|pem|key|pfx|p12|kdbx|vault|sqlite|db)$)|(^id_rsa|^id_ecdsa|^id_ed25519)|(credential|password|secret|token|settings\.json|audit\.jsonl|app\.log)/i;

// Sensitive directory names skipped during search and blocked from access
const SENSITIVE_DIR_NAMES = new Set([
  '.git', '.svn', '.hg', 'node_modules', 'appdata', 'application data',
  'cookies', 'history', 'chrome', 'edge', 'firefox', 'brave', 'bravesoftware',
  'system32', 'syswow64', 'windows', 'program files', 'program files (x86)',
  'programdata', 'secrets', '.aws', '.ssh', '.gnupg', 'vault', 'autovault', 'auto-vault',
]);

class FileService {
  /**
   * @param {object} options
   * @param {string[]} options.allowedRoots
   * @param {object} [deps]
   * @param {object} [deps.logger]
   */
  constructor({ allowedRoots = [] } = {}, { logger = null } = {}) {
    this.allowedRoots = allowedRoots.map((r) => path.resolve(r));
    this.logger = logger;
    this.searchResults = new Map(); // key: `${userId}:${chatId}` -> { results, timestamp }
  }

  setAllowedRoots(roots) {
    this.allowedRoots = roots.map((r) => path.resolve(r));
  }

  /**
   * Returns the list of allowed search roots with their current filesystem status.
   * Does not create, delete, or modify any files.
   * @returns {Array<{ path: string, available: boolean, statusText: string }>}
   */
  getAllowedRootsStatus() {
    return this.allowedRoots.map((rootPath) => {
      try {
        if (!fs.existsSync(rootPath)) {
          return { path: rootPath, available: false, statusText: 'Folder does not exist' };
        }
        const st = fs.statSync(rootPath);
        if (!st.isDirectory()) {
          return { path: rootPath, available: false, statusText: 'Path is not a directory' };
        }
        return { path: rootPath, available: true, statusText: 'Available' };
      } catch (err) {
        return { path: rootPath, available: false, statusText: `Inaccessible: ${err.message}` };
      }
    });
  }

  /**
   * Checks whether a canonical path is strictly contained within any allowed root.
   */
  isPathAllowed(targetPath) {
    if (!targetPath || typeof targetPath !== 'string') return false;
    let resolved;
    try {
      resolved = fs.existsSync(targetPath) ? fs.realpathSync(targetPath) : path.resolve(targetPath);
    } catch {
      resolved = path.resolve(targetPath);
    }

    const normTarget = path.normalize(resolved).toLowerCase();

    for (const root of this.allowedRoots) {
      const normRoot = path.normalize(root).toLowerCase();
      const rel = path.relative(normRoot, normTarget);
      if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
        return true;
      }
    }
    return false;
  }

  /**
   * Checks whether a path contains sensitive files or directories.
   */
  isSensitive(targetPath) {
    const baseName = path.basename(targetPath);
    if (SENSITIVE_FILENAME_REGEX.test(baseName)) return true;

    const resolved = path.resolve(targetPath);

    // Check if any directory segment relative to configured allowed roots is in SENSITIVE_DIR_NAMES
    for (const root of this.allowedRoots) {
      const rel = path.relative(root, resolved);
      if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
        const segments = rel.split(/[\\/]/).map((s) => s.toLowerCase());
        for (const seg of segments) {
          if (SENSITIVE_DIR_NAMES.has(seg)) return true;
        }
      }
    }

    // Global restricted locations (system, credentials, ssh, etc.)
    const lower = resolved.toLowerCase();
    const sysRoot = (process.env.SystemRoot || 'C:\\Windows').toLowerCase();
    if (lower === sysRoot || lower.startsWith(sysRoot + '\\') ||
        lower.includes('\\program files\\') || lower.includes('\\program files (x86)\\') ||
        lower.includes('\\programdata\\microsoft\\') ||
        lower.includes('\\.ssh\\') || lower.includes('\\.aws\\') || lower.includes('\\.gnupg\\')) {
      return true;
    }

    return false;
  }

  /**
   * Validates a file for transfer.
   * Returns { ok: boolean, error?: string, path?: string, stats?: fs.Stats }
   */
  validateFileForTransfer(rawPath) {
    if (!rawPath || typeof rawPath !== 'string' || !rawPath.trim()) {
      return { ok: false, error: 'A file path is required.' };
    }

    const resolved = path.resolve(rawPath.trim().replace(/^["']|["']$/g, ''));

    // Check allowed root containment
    if (!this.isPathAllowed(resolved)) {
      return { ok: false, error: 'Access denied: Path is outside configured allowed folders.' };
    }

    // Check sensitive file exclusions
    if (this.isSensitive(resolved)) {
      return { ok: false, error: 'Access denied: This file type or location is restricted for security.' };
    }

    // Verify existence and regular file status
    let real;
    try {
      real = fs.realpathSync(resolved);
    } catch (err) {
      return { ok: false, error: `File not found or inaccessible: ${path.basename(resolved)}` };
    }

    // Verify realpath also satisfies containment (symlink resolution check)
    if (!this.isPathAllowed(real)) {
      return { ok: false, error: 'Access denied: Target resolves outside allowed folders.' };
    }

    let stats;
    try {
      stats = fs.statSync(real);
    } catch (err) {
      return { ok: false, error: `Cannot read file metadata: ${err.message}` };
    }

    if (stats.isDirectory()) {
      return { ok: false, error: `The specified path is a folder, not a file: ${path.basename(real)}` };
    }

    if (!stats.isFile()) {
      return { ok: false, error: `Not a regular file: ${path.basename(real)}` };
    }

    if (stats.size > MAX_FILE_SIZE_BYTES) {
      return {
        ok: false,
        error: `File is too large (${formatBytes(stats.size)}). Telegram Bot API limit is ${formatBytes(MAX_FILE_SIZE_BYTES)}.`,
      };
    }

    return { ok: true, path: real, stats };
  }

  /**
   * Searches configured allowed roots for files matching the term.
   */
  async findFiles(term, { startsWith = false, signal = null } = {}) {
    if (!term || typeof term !== 'string' || !term.trim()) {
      return { results: [], error: 'Search term is empty.' };
    }

    const cleanTerm = term.trim().replace(/^["']|["']$/g, '').toLowerCase();
    if (!cleanTerm) {
      return { results: [], error: 'Search term is empty.' };
    }

    const results = [];
    let filesScanned = 0;
    let limitReached = false;

    for (const root of this.allowedRoots) {
      if (signal && signal.aborted) break;
      if (results.length >= MAX_SEARCH_RESULTS) break;

      try {
        if (!fs.existsSync(root)) continue;
      } catch {
        continue;
      }

      const queue = [{ dir: root, depth: 0 }];

      while (queue.length > 0) {
        if (signal && signal.aborted) break;
        if (results.length >= MAX_SEARCH_RESULTS) break;

        const current = queue.shift();
        if (current.depth > MAX_SEARCH_DEPTH) continue;

        let entries;
        try {
          entries = fs.readdirSync(current.dir, { withFileTypes: true });
        } catch {
          // Folder unreadable
          continue;
        }

        for (const entry of entries) {
          if (signal && signal.aborted) break;
          if (results.length >= MAX_SEARCH_RESULTS) break;

          filesScanned++;
          if (filesScanned >= MAX_SEARCH_FILES) {
            limitReached = true;
            break;
          }

          const entryName = entry.name;
          const entryLower = entryName.toLowerCase();
          const fullPath = path.join(current.dir, entryName);

          // Skip sensitive files/folders
          if (this.isSensitive(fullPath)) continue;

          if (entry.isDirectory()) {
            if (current.depth < MAX_SEARCH_DEPTH) {
              queue.push({ dir: fullPath, depth: current.depth + 1 });
            }
          } else if (entry.isFile()) {
            const matches = startsWith
              ? entryLower.startsWith(cleanTerm)
              : entryLower.includes(cleanTerm);

            if (matches) {
              try {
                const stats = fs.statSync(fullPath);
                results.push({
                  name: entryName,
                  path: fullPath,
                  size: stats.size,
                  sizeFormatted: formatBytes(stats.size),
                  mtime: stats.mtime,
                  mtimeFormatted: stats.mtime.toLocaleString(),
                });
              } catch {
                // Inaccessible
              }
            }
          }
        }

        if (limitReached) break;
      }

      if (limitReached) break;
    }

    return {
      results,
      filesScanned,
      limitReached,
      aborted: Boolean(signal && signal.aborted),
    };
  }

  /**
   * Stores search results scoped to userId and chatId.
   */
  storeSearchResults(userId, chatId, results) {
    const key = `${userId}:${chatId}`;
    const numbered = results.map((r, i) => ({
      index: i + 1,
      ...r,
    }));
    this.searchResults.set(key, {
      results: numbered,
      timestamp: Date.now(),
    });
    return numbered;
  }

  /**
   * Retrieves an item from the latest search results by index (1-based).
   */
  getSearchResult(userId, chatId, index) {
    const key = `${userId}:${chatId}`;
    const entry = this.searchResults.get(key);
    if (!entry) return null;

    if (Date.now() - entry.timestamp > SEARCH_EXPIRY_MS) {
      this.searchResults.delete(key);
      return null;
    }

    const num = parseInt(index, 10);
    if (isNaN(num) || num < 1 || num > entry.results.length) return null;

    return entry.results[num - 1];
  }

  /**
   * Lists entries in an allowed folder.
   */
  listDirectory(rawPath) {
    if (!rawPath || typeof rawPath !== 'string' || !rawPath.trim()) {
      return { ok: false, error: 'Folder path is required.' };
    }

    const resolved = path.resolve(rawPath.trim().replace(/^["']|["']$/g, ''));
    if (!this.isPathAllowed(resolved)) {
      return { ok: false, error: 'Access denied: Directory is outside configured allowed folders.' };
    }

    if (this.isSensitive(resolved)) {
      return { ok: false, error: 'Access denied: Directory is restricted.' };
    }

    try {
      const stats = fs.statSync(resolved);
      if (!stats.isDirectory()) {
        return { ok: false, error: `Path is not a directory: ${path.basename(resolved)}` };
      }

      const entries = fs.readdirSync(resolved, { withFileTypes: true });
      const items = [];

      for (const e of entries.slice(0, 100)) {
        const full = path.join(resolved, e.name);
        if (this.isSensitive(full)) continue;

        if (e.isDirectory()) {
          items.push(`📁 [dir] ${e.name}`);
        } else if (e.isFile()) {
          try {
            const st = fs.statSync(full);
            items.push(`📄 ${e.name} (${formatBytes(st.size)})`);
          } catch {
            items.push(`📄 ${e.name}`);
          }
        }
      }

      const more = entries.length > 100 ? `\n… and ${entries.length - 100} more entries` : '';
      return {
        ok: true,
        path: resolved,
        text: items.length > 0 ? items.join('\n') + more : '(empty folder)',
      };
    } catch (err) {
      return { ok: false, error: `Cannot read directory: ${err.message}` };
    }
  }

  /**
   * Returns recent files modified in allowed roots.
   */
  getRecentFiles() {
    const files = [];

    for (const root of this.allowedRoots) {
      try {
        if (!fs.existsSync(root)) continue;
        const entries = fs.readdirSync(root, { withFileTypes: true });
        for (const e of entries) {
          if (!e.isFile()) continue;
          const full = path.join(root, e.name);
          if (this.isSensitive(full)) continue;

          try {
            const st = fs.statSync(full);
            files.push({
              name: e.name,
              path: full,
              size: st.size,
              sizeFormatted: formatBytes(st.size),
              mtime: st.mtime,
              mtimeFormatted: st.mtime.toLocaleString(),
            });
          } catch {
            // Skip
          }
        }
      } catch {
        // Skip
      }
    }

    files.sort((a, b) => b.mtime - a.mtime);
    return files.slice(0, MAX_RECENT_FILES);
  }
}

module.exports = {
  FileService,
  SENSITIVE_DIR_NAMES,
  MAX_SEARCH_DEPTH,
  MAX_SEARCH_FILES,
  MAX_SEARCH_RESULTS,
  MAX_FILE_SIZE_BYTES,
  SEARCH_EXPIRY_MS,
  MAX_RECENT_FILES,
};
