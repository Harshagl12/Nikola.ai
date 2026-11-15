'use strict';

require('./electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { RAGDocumentService, SUPPORTED_EXTENSIONS, MAX_FILE_SIZE_BYTES } = require('../src/main/rag/documents');
const { RAGBridge } = require('../src/main/rag/bridge');
const { RAGOrchestrator } = require('../src/main/rag/orchestrator');

/**
 * Creates a mock bridge for document service testing.
 */
function createMockBridge(customHandlers = {}) {
  const docs = new Map();

  return {
    docs,
    request: async (op, params) => {
      if (customHandlers[op]) {
        return customHandlers[op](params);
      }
      if (op === 'index_document') {
        const docId = `doc-${Date.now()}`;
        const fileName = path.basename(params.file_path);
        const record = {
          document_id: docId,
          file_name: fileName,
          file_path: params.file_path,
          chunk_count: 5,
          status: 'indexed',
          message: 'Document indexed successfully.',
          file_type: path.extname(fileName),
          file_size: 1024,
          indexed_at: new Date().toISOString(),
          processing_status: 'indexed',
        };
        docs.set(docId, record);
        return {
          document_id: docId,
          file_name: fileName,
          file_path: params.file_path,
          chunk_count: 5,
          status: 'indexed',
          message: 'Document indexed successfully.',
        };
      }
      if (op === 'list_documents') {
        const list = [...docs.values()];
        return { documents: list, count: list.length };
      }
      if (op === 'delete_document') {
        const had = docs.has(params.document_id);
        docs.delete(params.document_id);
        return { deleted: had, document_id: params.document_id };
      }
      if (op === 'search') {
        return {
          query: params.query,
          retrieval_mode: 'hybrid',
          keyword_count: 2,
          semantic_count: 2,
          rrf_k: 60,
          keyword_error: null,
          semantic_error: null,
          count: 1,
          results: [
            {
              chunk_id: 'chk-1',
              document_id: 'doc-1',
              file_name: 'sample.pdf',
              page_number: 2,
              section_title: 'Overview',
              chunk_text: 'Bigfoot Hybrid RAG matches queries across keyword and semantic indices.',
              rrf_score: 0.032,
              sources: ['keyword', 'semantic'],
              bm25_rank: 1,
              similarity_rank: 1,
            },
          ],
        };
      }
      throw new Error(`Unexpected mock bridge op: ${op}`);
    },
  };
}

// =========================================================================
// 1. Document Import and File Validation Tests
// =========================================================================

test('security: renderer cannot submit arbitrary filesystem paths directly', async () => {
  const service = new RAGDocumentService({
    bridge: createMockBridge(),
    dialogFn: async () => ({ canceled: false, filePaths: ['/safe/dialog/file.pdf'] }),
  });

  // Attempt to pass arbitrary path directly
  const res = await service.importDocument({ filePath: 'C:\\Windows\\System32\\cmd.exe' });
  assert.equal(res.ok, false);
  assert.match(res.error, /direct path submission is not permitted/i);
});

test('import: dialog cancellation returns canceled: true without errors', async () => {
  const service = new RAGDocumentService({
    bridge: createMockBridge(),
    dialogFn: async () => ({ canceled: true, filePaths: [] }),
  });

  const res = await service.importDocument({});
  assert.equal(res.ok, true);
  assert.equal(res.canceled, true);
});

test('import: validates and indexes trusted file from native dialog', async () => {
  const tmpFile = path.join(os.tmpdir(), `test-rag-import-${Date.now()}.txt`);
  fs.writeFileSync(tmpFile, 'Valid test document content for indexing.');

  try {
    const bridge = createMockBridge();
    const service = new RAGDocumentService({
      bridge,
      dialogFn: async () => ({ canceled: false, filePaths: [tmpFile] }),
    });

    const res = await service.importDocument({});
    assert.equal(res.ok, true);
    assert.equal(res.canceled, false);
    assert.equal(res.file_name, path.basename(tmpFile));
    assert.equal(res.status, 'indexed');
    assert.ok(res.document_id);
    assert.equal(res.chunk_count, 5);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
});

test('import: rejects unsupported file extensions', async () => {
  const tmpFile = path.join(os.tmpdir(), `test-rag-bad-${Date.now()}.exe`);
  fs.writeFileSync(tmpFile, 'Binary content');

  try {
    const service = new RAGDocumentService({
      bridge: createMockBridge(),
      dialogFn: async () => ({ canceled: false, filePaths: [tmpFile] }),
    });

    const res = await service.importDocument({});
    assert.equal(res.ok, false);
    assert.match(res.error, /unsupported format/i);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
});

test('import: rejects empty files (0 bytes)', async () => {
  const tmpFile = path.join(os.tmpdir(), `test-rag-empty-${Date.now()}.txt`);
  fs.writeFileSync(tmpFile, '');

  try {
    const service = new RAGDocumentService({
      bridge: createMockBridge(),
      dialogFn: async () => ({ canceled: false, filePaths: [tmpFile] }),
    });

    const res = await service.importDocument({});
    assert.equal(res.ok, false);
    assert.match(res.error, /empty/i);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
});

test('import: rejects oversized files (> 50 MB)', async () => {
  const fakeFs = {
    statSync: () => ({ isFile: () => true, size: 55 * 1024 * 1024 }),
  };

  const service = new RAGDocumentService({
    bridge: createMockBridge(),
    dialogFn: async () => ({ canceled: false, filePaths: ['/path/to/huge.pdf'] }),
    fsModule: fakeFs,
  });

  const res = await service.importDocument({});
  assert.equal(res.ok, false);
  assert.match(res.error, /too large/i);
  assert.match(res.error, /50 MB/i);
});

test('import: handles bridge failure cleanly', async () => {
  const tmpFile = path.join(os.tmpdir(), `test-rag-fail-${Date.now()}.txt`);
  fs.writeFileSync(tmpFile, 'Some content');

  try {
    const bridge = {
      request: async () => {
        throw new Error('Database disk full');
      },
    };

    const service = new RAGDocumentService({
      bridge,
      dialogFn: async () => ({ canceled: false, filePaths: [tmpFile] }),
    });

    const res = await service.importDocument({});
    assert.equal(res.ok, false);
    assert.match(res.error, /indexing failed/i);
    assert.match(res.error, /database disk full/i);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
});

// =========================================================================
// 2. Document Listing and Sanitization Tests
// =========================================================================

test('list: returns empty array when no documents are indexed', async () => {
  const service = new RAGDocumentService({ bridge: createMockBridge() });
  const res = await service.listDocuments();

  assert.equal(res.ok, true);
  assert.deepEqual(res.documents, []);
  assert.equal(res.count, 0);
});

test('list: sanitizes document metadata without leaking internal DB paths', async () => {
  const bridge = createMockBridge();
  // Pre-populate mock bridge
  bridge.docs.set('doc-abc', {
    document_id: 'doc-abc',
    file_name: 'report.pdf',
    file_path: 'C:\\Users\\User\\Documents\\report.pdf',
    internal_db_path: 'C:\\AppData\\hybrid_rag.db',
    file_type: '.pdf',
    file_size: 4096,
    chunk_count: 12,
    processing_status: 'indexed',
    indexed_at: '2026-10-31T10:00:00Z',
  });

  const service = new RAGDocumentService({ bridge });
  const res = await service.listDocuments();

  assert.equal(res.ok, true);
  assert.equal(res.count, 1);
  const doc = res.documents[0];
  assert.equal(doc.document_id, 'doc-abc');
  assert.equal(doc.file_name, 'report.pdf');
  assert.equal(doc.file_type, '.pdf');
  assert.equal(doc.file_size, 4096);
  assert.equal(doc.chunk_count, 12);
  assert.equal(doc.processing_status, 'indexed');
  assert.equal(doc.internal_db_path, undefined, 'Internal DB fields must not be exposed');
});

// =========================================================================
// 3. Document Deletion Tests
// =========================================================================

test('delete: deletes indexed document and reports status', async () => {
  const bridge = createMockBridge();
  bridge.docs.set('doc-to-del', { document_id: 'doc-to-del', file_name: 'del.txt' });

  const service = new RAGDocumentService({ bridge });

  // Delete existing
  const res1 = await service.deleteDocument('doc-to-del');
  assert.equal(res1.ok, true);
  assert.equal(res1.deleted, true);
  assert.equal(res1.document_id, 'doc-to-del');

  // Delete already deleted/non-existent
  const res2 = await service.deleteDocument('doc-to-del');
  assert.equal(res2.ok, true);
  assert.equal(res2.deleted, false);
});

test('delete: rejects invalid or empty document ID', async () => {
  const service = new RAGDocumentService({ bridge: createMockBridge() });

  const r1 = await service.deleteDocument('');
  assert.equal(r1.ok, false);
  assert.match(r1.error, /invalid document id/i);

  const r2 = await service.deleteDocument(null);
  assert.equal(r2.ok, false);
});

// =========================================================================
// 4. Search Retrieval Tests
// =========================================================================

test('search: executes hybrid search and sanitizes chunk metadata', async () => {
  const service = new RAGDocumentService({ bridge: createMockBridge() });

  const res = await service.search('hybrid search query', { limit: 5 });
  assert.equal(res.ok, true);
  assert.equal(res.query, 'hybrid search query');
  assert.equal(res.count, 1);
  assert.equal(res.retrieval_mode, 'hybrid');

  const chunk = res.results[0];
  assert.equal(chunk.chunk_id, 'chk-1');
  assert.equal(chunk.file_name, 'sample.pdf');
  assert.equal(chunk.page_number, 2);
  assert.equal(chunk.section_title, 'Overview');
  assert.match(chunk.chunk_text, /Hybrid RAG/);
  assert.deepEqual(chunk.sources, ['keyword', 'semantic']);
});

test('search: validates empty query and bounds limit', async () => {
  let requestedLimit = null;
  const bridge = createMockBridge({
    search: (params) => {
      requestedLimit = params.limit;
      return { query: params.query, count: 0, results: [] };
    },
  });

  const service = new RAGDocumentService({ bridge });

  // Empty query rejected
  const rEmpty = await service.search('');
  assert.equal(rEmpty.ok, false);
  assert.match(rEmpty.error, /non-empty string/i);

  // Clamps limit between 1 and 100
  await service.search('test', { limit: 999 });
  assert.equal(requestedLimit, 100);

  await service.search('test', { limit: -5 });
  assert.equal(requestedLimit, 1);
});

// =========================================================================
// 5. IPC Registration & Preload Allowlist Tests
// =========================================================================

test('preload: INVOKE allowlist contains all required RAG document & search channels', () => {
  // Read preload.js source to verify allowlisted channels
  const preloadSrc = fs.readFileSync(path.resolve(__dirname, '../src/main/preload.js'), 'utf8');

  assert.ok(preloadSrc.includes("'rag:document-import'"), 'rag:document-import must be in preload');
  assert.ok(preloadSrc.includes("'rag:document-list'"), 'rag:document-list must be in preload');
  assert.ok(preloadSrc.includes("'rag:document-delete'"), 'rag:document-delete must be in preload');
  assert.ok(preloadSrc.includes("'rag:search'"), 'rag:search must be in preload');
  assert.ok(preloadSrc.includes("'rag:ask'"), 'rag:ask must be in preload');
  assert.ok(preloadSrc.includes("'rag:readiness'"), 'rag:readiness must be in preload');
});

// =========================================================================
// 6. Real Integration with Live Python Bridge
// =========================================================================

test('integration: document service executes import, list, search, and delete against actual Python bridge', async () => {
  const { resolvePythonExecutable } = require('../src/main/rag/bridge');
  const pythonPath = resolvePythonExecutable({});
  const cwd = path.resolve(__dirname, '..');
  const tempDb = path.join(os.tmpdir(), `rag-ipc-real-test-${Date.now()}.db`);
  const tempDoc = path.join(os.tmpdir(), `rag-ipc-sample-${Date.now()}.txt`);

  fs.writeFileSync(tempDoc, 'Bigfoot RAG Document Service integrates desktop indexing with local SQLite FTS5 and ONNX embeddings.');

  const bridge = new RAGBridge({
    pythonPath,
    cwd,
    dbPath: tempDb,
    startupTimeoutMs: 12000,
  });

  try {
    await bridge.start();

    const service = new RAGDocumentService({
      bridge,
      dialogFn: async () => ({ canceled: false, filePaths: [tempDoc] }),
    });

    // 1. Import via dialog
    const importRes = await service.importDocument();
    assert.equal(importRes.ok, true);
    assert.equal(importRes.canceled, false);
    assert.ok(importRes.document_id);
    assert.equal(importRes.file_name, path.basename(tempDoc));

    // 2. List documents
    const listRes = await service.listDocuments();
    assert.equal(listRes.ok, true);
    assert.equal(listRes.count, 1);
    assert.equal(listRes.documents[0].file_name, path.basename(tempDoc));

    // 3. Search documents
    const searchRes = await service.search('desktop indexing', { limit: 5 });
    assert.equal(searchRes.ok, true);
    assert.ok(searchRes.count >= 1);
    assert.match(searchRes.results[0].chunk_text, /Bigfoot RAG Document Service/);

    // 4. Delete document
    const deleteRes = await service.deleteDocument(importRes.document_id);
    assert.equal(deleteRes.ok, true);
    assert.equal(deleteRes.deleted, true);

    // Verify deletion in list
    const listAfter = await service.listDocuments();
    assert.equal(listAfter.count, 0);

    await bridge.stop();
  } finally {
    try { await bridge.stop(); } catch {}
    try { if (fs.existsSync(tempDb)) fs.unlinkSync(tempDb); } catch {}
    try { if (fs.existsSync(tempDoc)) fs.unlinkSync(tempDoc); } catch {}
  }
});

