'use strict';
// Configuration and environment loader for Telegram Remote Access.
// Enforces main-process-only loading, credential validation, and secret protection.

const fs = require('fs');
const os = require('os');
const path = require('path');

const BOT_TOKEN_REGEX = /^\d{6,14}:[A-Za-z0-9_-]{20,60}$/;
const NUMERIC_ID_REGEX = /^-?\d+$/;

/**
 * Loads a .env file into process.env if present.
 * Does not overwrite existing environment variables.
 * Main process only.
 */
function loadDotEnv(filePath) {
  const target = filePath || path.join(process.cwd(), '.env');
  try {
    if (!fs.existsSync(target)) return false;
    const content = fs.readFileSync(target, 'utf8');
    const lines = content.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns default safe allowed roots in the user's home directory.
 */
function getDefaultAllowedRoots() {
  const home = os.homedir();
  return [
    path.join(home, 'Documents'),
    path.join(home, 'Downloads'),
    path.join(home, 'Desktop'),
    path.join(home, 'Pictures'),
  ];
}

/**
 * Normalizes and validates configured allowed roots.
 * Rejects root drive letters (C:\), system directories, and app-internal folders.
 */
function normalizeAllowedRoots(configuredRoots) {
  let roots = [];
  const isExplicit = configuredRoots !== null && configuredRoots !== undefined && (typeof configuredRoots !== 'string' || configuredRoots.trim() !== '');
  if (Array.isArray(configuredRoots)) {
    roots = configuredRoots;
  } else if (typeof configuredRoots === 'string' && configuredRoots.trim()) {
    roots = configuredRoots.split(',').map((r) => r.trim()).filter(Boolean);
  } else {
    roots = getDefaultAllowedRoots();
  }

  const validRoots = [];
  const home = os.homedir();
  const sysRoot = (process.env.SystemRoot || 'C:\\Windows').toLowerCase();

  for (let r of roots) {
    if (typeof r !== 'string' || !r.trim()) continue;
    // Expand %ENV% variables
    r = r.trim().replace(/%([^%]+)%/g, (m, v) => process.env[v] ?? m);
    // Expand ~
    if (r === '~' || r.startsWith('~/') || r.startsWith('~\\')) {
      r = path.join(home, r.slice(1));
    }
    const resolved = path.resolve(r);
    const lower = resolved.toLowerCase().replace(/\\+$/, '');

    // Refuse entire drive roots like C:\ or D:\
    if (/^[a-z]:$/i.test(lower) || /^[a-z]:\\$/i.test(lower)) continue;

    // Refuse system directories
    if (lower === sysRoot || lower.startsWith(sysRoot + '\\') ||
        lower === 'c:\\program files' || lower.startsWith('c:\\program files\\') ||
        lower === 'c:\\program files (x86)' || lower.startsWith('c:\\program files (x86)\\') ||
        lower === 'c:\\programdata\\microsoft' || lower.startsWith('c:\\programdata\\microsoft\\')) {
      continue;
    }

    // Refuse entire home directory itself as a blanket search root
    if (lower === path.resolve(home).toLowerCase()) continue;

    if (!validRoots.includes(resolved)) {
      validRoots.push(resolved);
    }
  }

  if (validRoots.length > 0) {
    return validRoots;
  }

  if (isExplicit) {
    return [];
  }

  return getDefaultAllowedRoots();
}

/**
 * Loads Telegram configuration from environment and settings.
 * @param {object} [options]
 * @param {object} [options.settings]
 * @param {string} [options.envPath]
 */
function loadConfig({ settings = null, envPath = null } = {}) {
  loadDotEnv(envPath);

  const botToken = (process.env.TELEGRAM_BOT_TOKEN || (settings && settings.secret ? settings.secret('telegramBotToken') : '') || '').trim();
  const allowedUserId = (process.env.TELEGRAM_ALLOWED_USER_ID || (settings && settings.get ? settings.get('telegramAllowedUserId') : '') || '').toString().trim();
  const allowedChatId = (process.env.TELEGRAM_ALLOWED_CHAT_ID || (settings && settings.get ? settings.get('telegramAllowedChatId') : '') || '').toString().trim();
  const configuredRoots = process.env.TELEGRAM_ALLOWED_ROOTS || (settings && settings.get ? settings.get('telegramAllowedRoots') : '');

  const allowedRoots = normalizeAllowedRoots(configuredRoots);

  return {
    botToken,
    allowedUserId,
    allowedChatId,
    allowedRoots,
  };
}

/**
 * Validates Telegram configuration values.
 * Returns { valid: boolean, errors: string[] }
 */
function validateConfig(config) {
  const errors = [];

  if (!config || typeof config !== 'object') {
    return { valid: false, errors: ['Configuration is missing or not an object'] };
  }

  if (!config.botToken) {
    errors.push('Telegram bot token is required');
  } else if (!BOT_TOKEN_REGEX.test(config.botToken)) {
    errors.push('Telegram bot token format is invalid (expected format: <id>:<secret>)');
  }

  if (!config.allowedUserId) {
    errors.push('Telegram allowed user ID is required');
  } else if (!NUMERIC_ID_REGEX.test(String(config.allowedUserId))) {
    errors.push('Telegram allowed user ID must be numeric');
  }

  if (!config.allowedChatId) {
    errors.push('Telegram allowed chat ID is required');
  } else if (!NUMERIC_ID_REGEX.test(String(config.allowedChatId))) {
    errors.push('Telegram allowed chat ID must be numeric');
  }

  if (!Array.isArray(config.allowedRoots) || config.allowedRoots.length === 0) {
    errors.push('At least one valid allowed directory root is required');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Redacts a secret for display or logging.
 */
function redactSecret(token) {
  if (!token || typeof token !== 'string') return '[NONE]';
  const colon = token.indexOf(':');
  if (colon !== -1) {
    return `${token.slice(0, colon)}:***`;
  }
  return token.length > 4 ? `${token.slice(0, 4)}***` : '***';
}

module.exports = {
  loadDotEnv,
  loadConfig,
  validateConfig,
  getDefaultAllowedRoots,
  normalizeAllowedRoots,
  redactSecret,
};
