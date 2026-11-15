'use strict';
/**
 * Bigfoot Hybrid RAG — Document Management and Retrieval Service
 *
 * Coordinates safe document intake, indexing, metadata listing, deletion,
 * and search retrieval between Electron Main and the persistent Python bridge.
 *
 * Security & Validation Principles:
 * - Direct submission of arbitrary filesystem paths from the renderer is strictly rejected.
 * - Trusted document selection occurs via Electron's native dialog in Main (`showOpenDialog`).
 * - Validates file existence, regular file type, allowed extensions, and file size limits (50MB) in Main.
 * - Does not expose internal database paths, Python paths, or execution internals to the renderer.
 * - Search queries are bounded (max 2000 chars) and limit parameters are strictly clamped (1-100).
 * - Deletion affects only the indexed database records, chunks, FTS entries, and vectors;
 *   it NEVER deletes original source files from user storage.
 */

const fs = require('fs');
const path = require('path');
const { dialog, BrowserWindow } = require('electron');

const SUPPORTED_EXTENSIONS = new Set(['.pdf', '.txt', '.docx', '.md', '.csv', '.json']);
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_SEARCH_QUERY_LENGTH = 2000;
const DEFAULT_SEARCH_LIMIT = 10;
const MAX_SEARCH_LIMIT = 100;

class RAGDocumentService {
  /**
   * @param {Object} options
   * @param {import('./bridge').RAGBridge} options.bridge Persistent Python RAG bridge instance
   * @param {Object} [options.logger] Optional logger
   * @param {Function} [options.dialogFn] Custom showOpenDialog function for testing / dependency injection
   * @param {Object} [options.fsModule] Custom fs module for testing / dependency injection
   */
  constructor({ bridge, logger = null, dialogFn = null, fsModule = null } = {}) {
    if (!bridge) {
      throw new Error('RAGDocumentService requires a valid RAGBridge instance');
    }
    this.bridge = bridge;
    this.logger = logger;
    this.dialogFn = dialogFn || (dialog && dialog.showOpenDialog ? dialog.showOpenDialog.bind(dialog) : null);
    this.fs = fsModule || fs;
  }

  /**
   * Open the native OS file picker to let the user select a trusted document,
   * validate it in Electron Main, and index it via the Python bridge.
   *
   * @param {Object} [params]
   * @param {Electron.WebContents|Electron.BrowserWindow} [params.sender] Calling renderer window/sender
   * @param {string} [params.filePath] Direct path submitted by renderer (STRICTLY FORBIDDEN)
   * @returns {Promise<{ ok: boolean, canceled?: boolean, document_id?: string, file_name?: string, file_path?: string, chunk_count?: number, status?: string, message?: string, error?: string }>}
   */
  async importDocument(params = {}) {
    // Security defense: Reject any direct arbitrary path passed from the renderer
    if (params && params.filePath) {
      return {
        ok: false,
        error: 'Direct path submission is not permitted. Documents must be selected through the native file dialog.',
      };
    }

    // Determine parent window for dialog if provided
    let parentWin = null;
    if (params && params.sender) {
      if (params.sender instanceof BrowserWindow) {
        parentWin = params.sender;
      } else if (typeof BrowserWindow.fromWebContents === 'function') {
        parentWin = BrowserWindow.fromWebContents(params.sender);
      }
    }

    if (!this.dialogFn) {
      return {
        ok: false,
        error: 'Native file dialog is not available.',
      };
    }

    let dialogResult;
    try {
      const dialogOpts = {
        title: 'Select Document to Index',
        buttonLabel: 'Index Document',
        properties: ['openFile'],
        filters: [
          { name: 'Supported Documents (*.pdf, *.txt, *.docx, *.md, *.csv, *.json)', extensions: ['pdf', 'txt', 'docx', 'md', 'csv', 'json'] },
          { name: 'PDF Documents (*.pdf)', extensions: ['pdf'] },
          { name: 'Text Documents (*.txt, *.md)', extensions: ['txt', 'md'] },
          { name: 'Word Documents (*.docx)', extensions: ['docx'] },
          { name: 'Data Files (*.csv, *.json)', extensions: ['csv', 'json'] },
          { name: 'All Files (*.*)', extensions: ['*'] },
        ],
      };

      dialogResult = parentWin ? await this.dialogFn(parentWin, dialogOpts) : await this.dialogFn(dialogOpts);
    } catch (err) {
      this._log('error', `Failed to display file dialog: ${err.message}`);
      return { ok: false, error: `File picker error: ${err.message}` };
    }

    if (!dialogResult || dialogResult.canceled || !dialogResult.filePaths || !dialogResult.filePaths[0]) {
      return { ok: true, canceled: true };
    }

    const selectedPath = path.resolve(dialogResult.filePaths[0]);
    return this._indexValidatedFile(selectedPath);
  }

  /**
   * Internal validated indexing handler.
   */
  async _indexValidatedFile(targetPath) {
    // 1. Verify existence & regular file status
    let stat;
    try {
      stat = this.fs.statSync(targetPath);
    } catch (err) {
      return { ok: false, error: `File not found or unreadable: ${err.message}` };
    }

    if (!stat.isFile()) {
      return { ok: false, error: 'Selected path is a directory or special file, not a regular document.' };
    }

    // 2. Validate file extension
    const ext = path.extname(targetPath).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.has(ext)) {
      return {
        ok: false,
        error: `Unsupported format '${ext}'. Supported extensions: ${[...SUPPORTED_EXTENSIONS].join(', ')}`,
      };
    }

    // 3. Validate file size (max 50 MB)
    if (stat.size > MAX_FILE_SIZE_BYTES) {
      const sizeMB = (stat.size / (1024 * 1024)).toFixed(1);
      return {
        ok: false,
        error: `File is too large (${sizeMB} MB). Maximum supported file size is 50 MB.`,
      };
    }

    if (stat.size === 0) {
      return {
        ok: false,
        error: 'File is empty (0 bytes).',
      };
    }

    // 4. Dispatch indexing to Python bridge
    try {
      this._log('info', `Indexing document: ${targetPath}`);
      const result = await this.bridge.request('index_document', { file_path: targetPath });
      return {
        ok: true,
        canceled: false,
        document_id: result.document_id,
        file_name: result.file_name,
        file_path: result.file_path,
        chunk_count: result.chunk_count,
        status: result.status,
        message: result.message,
      };
    } catch (err) {
      this._log('error', `Indexing failed for ${targetPath}: ${err.message}`);
      return {
        ok: false,
        error: `Indexing failed: ${err.message}`,
        details: err.details || null,
      };
    }
  }

  /**
   * List all indexed documents.
   *
   * @returns {Promise<{ ok: boolean, documents: Array, count: number, error?: string }>}
   */
  async listDocuments() {
    try {
      const result = await this.bridge.request('list_documents', {});
      const rawDocs = Array.isArray(result.documents) ? result.documents : [];

      // Sanitize document metadata: do not leak internal database specifics
      const sanitized = rawDocs.map((doc) => ({
        document_id: doc.document_id,
        file_name: doc.file_name,
        file_type: doc.file_type || path.extname(doc.file_name || ''),
        file_size: doc.file_size || 0,
        chunk_count: doc.chunk_count || 0,
        processing_status: doc.processing_status || 'indexed',
        indexed_at: doc.indexed_at || null,
      }));

      return {
        ok: true,
        documents: sanitized,
        count: sanitized.length,
      };
    } catch (err) {
      this._log('error', `list_documents failed: ${err.message}`);
      return {
        ok: false,
        error: `Failed to list documents: ${err.message}`,
        documents: [],
        count: 0,
      };
    }
  }

  /**
   * Delete an indexed document by its document ID.
   *
   * @param {string} documentId Unique document ID
   * @returns {Promise<{ ok: boolean, deleted: boolean, document_id?: string, error?: string }>}
   */
  async deleteDocument(documentId) {
    if (!documentId || typeof documentId !== 'string' || !documentId.trim()) {
      return {
        ok: false,
        error: 'Invalid document ID provided for deletion.',
        deleted: false,
      };
    }

    const cleanId = documentId.trim();
    try {
      this._log('info', `Deleting document: ${cleanId}`);
      const result = await this.bridge.request('delete_document', { document_id: cleanId });
      return {
        ok: true,
        deleted: Boolean(result.deleted),
        document_id: cleanId,
      };
    } catch (err) {
      this._log('error', `delete_document failed for ${cleanId}: ${err.message}`);
      return {
        ok: false,
        error: `Failed to delete document: ${err.message}`,
        deleted: false,
      };
    }
  }

  /**
   * Search indexed documents using Hybrid RAG retrieval (BM25 + Dense Semantic vectors via RRF).
   *
   * @param {string} query Search query string
   * @param {Object} [options]
   * @param {number} [options.limit] Max results to return (1-100)
   * @returns {Promise<{ ok: boolean, query?: string, count: number, results: Array, retrieval_mode?: string, rrf_k?: number, error?: string }>}
   */
  async search(query, options = {}) {
    if (typeof query !== 'string' || !query.trim()) {
      return {
        ok: false,
        error: 'Search query must be a non-empty string.',
        results: [],
        count: 0,
      };
    }

    const sanitizedQuery = query.trim().slice(0, MAX_SEARCH_QUERY_LENGTH);
    let limit = DEFAULT_SEARCH_LIMIT;
    if (options && options.limit !== undefined) {
      const parsed = parseInt(options.limit, 10);
      if (!isNaN(parsed)) {
        limit = Math.max(1, Math.min(parsed, MAX_SEARCH_LIMIT));
      }
    }

    try {
      const result = await this.bridge.request('search', {
        query: sanitizedQuery,
        limit,
      });

      const rawResults = Array.isArray(result.results) ? result.results : [];
      const sanitizedResults = rawResults.map((r) => ({
        chunk_id: r.chunk_id,
        document_id: r.document_id,
        file_name: r.file_name,
        page_number: r.page_number != null ? r.page_number : null,
        section_title: r.section_title || null,
        chunk_text: r.chunk_text || '',
        rrf_score: r.rrf_score,
        sources: r.sources || [],
        bm25_rank: r.bm25_rank != null ? r.bm25_rank : null,
        similarity_rank: r.similarity_rank != null ? r.similarity_rank : null,
      }));

      return {
        ok: true,
        query: sanitizedQuery,
        count: sanitizedResults.length,
        results: sanitizedResults,
        retrieval_mode: result.retrieval_mode || 'hybrid',
        rrf_k: result.rrf_k || 60,
      };
    } catch (err) {
      this._log('error', `Search failed for query "${sanitizedQuery.slice(0, 60)}": ${err.message}`);
      return {
        ok: false,
        error: `Search failed: ${err.message}`,
        results: [],
        count: 0,
      };
    }
  }

  _log(level, msg) {
    if (this.logger && typeof this.logger[level] === 'function') {
      this.logger[level](`[RAGDocumentService] ${msg}`);
    }
  }
}

module.exports = {
  RAGDocumentService,
  SUPPORTED_EXTENSIONS,
  MAX_FILE_SIZE_BYTES,
  MAX_SEARCH_QUERY_LENGTH,
  DEFAULT_SEARCH_LIMIT,
  MAX_SEARCH_LIMIT,
};

