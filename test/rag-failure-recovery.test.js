'use strict';

require('./electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const os = require('os');
const fs = require('fs');

const { RAGBridge, resolvePythonExecutable } = require('../src/main/rag/bridge');
const { RAGDocumentService } = require('../src/main/rag/documents');

// =========================================================================
// Phase 7F — Failure Recovery & Data Integrity Test Suite
// =========================================================================

test('Phase 7F: Failure Recovery, Database Corruption & Degraded Mode Handling', async () => {
  const pythonPath = resolvePythonExecutable({});
  const cwd = path.resolve(__dirname, '..');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-recovery-audit-'));
  const tempDb = path.join(tempDir, 'recovery_audit.db');

  const bridge = new RAGBridge({ pythonPath, cwd, dbPath: tempDb, startupTimeoutMs: 15000 });
  await bridge.start();

  try {
    const docService = new RAGDocumentService({
      bridge,
      dialogFn: async () => ({ canceled: false, filePaths: [] }),
    });

    // 1. Initial valid document index
    const samplePath = path.join(tempDir, 'sample_doc.txt');
    fs.writeFileSync(samplePath, 'Initial valid document content for recovery testing.');
    const indexRes = await docService._indexValidatedFile(samplePath);
    assert.equal(indexRes.ok, true);
    assert.equal(indexRes.status, 'indexed');
    const docId = indexRes.document_id;

    // 2. Duplicate import: safely returns skipped without error or duplicate rows
    const dupRes = await docService._indexValidatedFile(samplePath);
    assert.equal(dupRes.ok, true);
    assert.equal(dupRes.status, 'skipped');

    // 3. Repeated deletion of the same document
    const del1 = await docService.deleteDocument(docId);
    assert.equal(del1.ok, true);
    assert.equal(del1.deleted, true);

    const del2 = await docService.deleteDocument(docId);
    assert.equal(del2.ok, true);
    assert.equal(del2.deleted, false, 'Second deletion of same doc must safely return deleted: false');

    // 4. Missing or inaccessible document indexing
    const nonExistent = path.join(tempDir, 'missing_file.txt');
    const missingRes = await docService._indexValidatedFile(nonExistent);
    assert.equal(missingRes.ok, false);
    assert.match(missingRes.error, /does not exist|not found/i);

    // 5. Degraded mode search: query empty database returns empty results cleanly
    const emptySearch = await docService.search('test query');
    assert.equal(emptySearch.ok, true);
    assert.equal(emptySearch.results.length, 0);

  } finally {
    await bridge.stop();
  }

  // 6. Corrupted SQLite database recovery
  const corruptedDb = path.join(tempDir, 'corrupt.db');
  fs.writeFileSync(corruptedDb, 'THIS IS CORRUPTED GARBAGE NOT SQLITE FORMAT');

  const corruptBridge = new RAGBridge({ pythonPath, cwd, dbPath: corruptedDb, startupTimeoutMs: 15000 });
  try {
    // Starting bridge with corrupted DB should either recover or fail cleanly with informative error
    await corruptBridge.start();
    const health = await corruptBridge.health();
    // Database initializes cleanly or throws schema error
    assert.ok(health.status === 'ok' || health.error);
  } catch (err) {
    assert.ok(err.message.includes('database') || err.message.includes('file'));
  } finally {
    await corruptBridge.stop();
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
});

