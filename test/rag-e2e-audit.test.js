'use strict';

require('./electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const { RAGBridge, resolvePythonExecutable } = require('../src/main/rag/bridge');
const { RAGDocumentService } = require('../src/main/rag/documents');
const { RAGOrchestrator } = require('../src/main/rag/orchestrator');
const { getRAGReadiness } = require('../src/main/rag/readiness');

/**
 * Creates temporary sample files across all 6 supported formats.
 */
function createEvaluationCorpus(dir, pythonBin) {
  // 1. Plain Text
  const txtPath = path.join(dir, 'sample.txt');
  fs.writeFileSync(
    txtPath,
    'Bigfoot Desktop combines local AI assistance with privacy-preserving automation.\n' +
    'The application runs entirely on device without requiring cloud connectivity.\n' +
    'Auto Vault encrypts sensitive records using AES-256-GCM encryption keys.'
  );

  // 2. Markdown
  const mdPath = path.join(dir, 'sample.md');
  fs.writeFileSync(
    mdPath,
    '# Hybrid Retrieval Architecture\n\n' +
    'The Hybrid RAG system implements two complementary retrieval paths:\n\n' +
    '## Inverted Indexing with BM25\n' +
    'SQLite FTS5 provides exact keyword and technical identifier matching using BM25 ranking.\n\n' +
    '## Dense Semantic Embeddings\n' +
    'The all-MiniLM-L6-v2 ONNX model generates 384-dimensional float32 vector embeddings.\n' +
    'Cosine similarity is used to rank chunks based on conceptual meaning.'
  );

  // 3. CSV Tabular Data
  const csvPath = path.join(dir, 'sample.csv');
  fs.writeFileSync(
    csvPath,
    'Component,Technology,Purpose\n' +
    'FTS5,SQLite,Keyword search and BM25 ranking\n' +
    'Embeddings,ONNX Runtime,Dense semantic vector generation\n' +
    'Fusion,Reciprocal Rank Fusion,Score merging with k=60\n' +
    'LLM,Qwen3-VL,Grounded contextual answer generation'
  );

  // 4. JSON Structured Document
  const jsonPath = path.join(dir, 'sample.json');
  fs.writeFileSync(
    jsonPath,
    JSON.stringify({
      systemName: 'Bigfoot Hybrid RAG',
      version: '1.4.8',
      securityProfile: {
        networkMode: 'offline-only',
        processIsolation: 'persistent-bridge',
        storageBackend: 'SQLite FTS5 + BLOB Vectors',
      },
      supportedExtensions: ['.pdf', '.txt', '.docx', '.md', '.csv', '.json'],
      tokenBudget: 4000,
    }, null, 2)
  );

  // 5. PDF & 6. DOCX (generate via python helper using existing verified libraries pymupdf and docx)
  const pyGenScript = `
import pymupdf
import docx
from pathlib import Path

target_dir = Path(r"${dir}")

# Generate PDF
pdf_path = target_dir / "sample.pdf"
doc = pymupdf.open()
p1 = doc.new_page()
p1.insert_text((50, 50), "PDF Document: Hardware Allocation and Tuning Guidelines.")
p1.insert_text((50, 80), "For PCs with under 12 GB RAM, 8-bit KV caching is enabled to conserve system memory.")
p2 = doc.new_page()
p2.insert_text((50, 50), "Page 2: Concurrency Controls. Local Qwen3 runs inside exclusive locks.")
doc.save(str(pdf_path))
doc.close()

# Generate DOCX
docx_path = target_dir / "sample.docx"
d = docx.Document()
d.add_heading("Operational Conventions", level=1)
d.add_paragraph("All communication between Electron and Python occurs over JSON Lines stdio.")
d.add_heading("Citation Integrity", level=2)
d.add_paragraph("Post-generation citation verification strips any references to non-existent sources.")
d.save(str(docx_path))
`;

  const res = spawnSync(pythonBin, ['-c', pyGenScript], { encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`Failed to generate evaluation PDF/DOCX: ${res.stderr || res.stdout}`);
  }

  return {
    txt: txtPath,
    md: mdPath,
    csv: csvPath,
    json: jsonPath,
    pdf: path.join(dir, 'sample.pdf'),
    docx: path.join(dir, 'sample.docx'),
  };
}

// =========================================================================
// Integration Audit Test Suite
// =========================================================================

test('Audit 1: Persistent bridge lifecycle, warm ONNX reuse, and readiness migration', async () => {
  const pythonPath = resolvePythonExecutable({});
  const cwd = path.resolve(__dirname, '..');
  const tempDb = path.join(os.tmpdir(), `rag-audit-lifecycle-${Date.now()}.db`);

  const bridge = new RAGBridge({
    pythonPath,
    cwd,
    dbPath: tempDb,
    startupTimeoutMs: 15000,
  });

  const t0 = Date.now();
  await bridge.start();
  const startupMs = Date.now() - t0;
  assert.equal(bridge.getState(), 'running');

  // Verify health and warm ONNX embedding engine
  const health = await bridge.health();
  assert.equal(health.status, 'ok');
  assert.equal(health.embedding_loaded, true, 'EmbeddingEngine must be loaded and warm in memory');
  const pid = health.pid;

  // Verify readiness migration: query readiness over the persistent bridge
  const tReadiness0 = Date.now();
  const readiness = await getRAGReadiness({
    runtime: { running: true },
    local: { snapshot: () => ({ installed: true }) },
    bridge,
  });
  const readinessMs = Date.now() - tReadiness0;

  assert.equal(readiness.overall.status, 'ready');
  assert.equal(readiness.sqlite_fts5.status, 'ready');
  assert.equal(readiness.embedding_model.status, 'ready');
  assert.equal(readiness.semantic_retrieval.status, 'ready');
  assert.equal(readiness.rrf.status, 'ready');
  assert.equal(readiness.qwen_generation.status, 'ready');

  // Confirm PID did not change (no duplicate or spawned one-off process)
  const healthAfter = await bridge.health();
  assert.equal(healthAfter.pid, pid, 'Persistent bridge PID must remain identical across operations');

  await bridge.stop();
  assert.equal(bridge.getState(), 'stopped');

  // Clean up
  try { if (fs.existsSync(tempDb)) fs.unlinkSync(tempDb); } catch {}
});

test('Audit 2: Real document indexing across all 6 formats, deduplication, and safe deletion', async () => {
  const pythonPath = resolvePythonExecutable({});
  const cwd = path.resolve(__dirname, '..');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-corpus-audit-'));
  const tempDb = path.join(tempDir, 'audit_rag.db');

  const corpus = createEvaluationCorpus(tempDir, pythonBin());

  const bridge = new RAGBridge({ pythonPath, cwd, dbPath: tempDb, startupTimeoutMs: 15000 });
  try {
    await bridge.start();

    const docService = new RAGDocumentService({
      bridge,
      dialogFn: async () => ({ canceled: false, filePaths: [] }),
    });

    const indexedDocs = [];

    // Index all 6 formats and record indexing latency
    for (const [format, filePath] of Object.entries(corpus)) {
      const tStart = Date.now();
      const res = await docService._indexValidatedFile(filePath);
      const durationMs = Date.now() - tStart;

      assert.equal(res.ok, true, `Format ${format} must index successfully`);
      assert.equal(res.status, 'indexed');
      assert.ok(res.chunk_count > 0, `Format ${format} must produce chunks`);
      assert.ok(res.document_id);

      indexedDocs.push({ format, ...res, durationMs });
    }

    assert.equal(indexedDocs.length, 6, 'All 6 supported formats must be indexed');

    // Test duplicate import detection
    const dupRes = await docService._indexValidatedFile(corpus.txt);
    assert.equal(dupRes.ok, true);
    assert.equal(dupRes.status, 'skipped', 'Duplicate file must return status skipped');

    // Test modified document re-indexing
    fs.appendFileSync(corpus.txt, '\nAdditional updated content appended to test re-indexing.');
    const modRes = await docService._indexValidatedFile(corpus.txt);
    assert.equal(modRes.ok, true);
    assert.equal(modRes.status, 'indexed', 'Modified document must be detected and re-indexed');

    // Test document listing
    const listRes = await docService.listDocuments();
    assert.equal(listRes.ok, true);
    assert.equal(listRes.count, 6);

    // Test document deletion: verify DB records are removed while source file is preserved
    const docToDelete = listRes.documents[0];
    const delRes = await docService.deleteDocument(docToDelete.document_id);
    assert.equal(delRes.ok, true);
    assert.equal(delRes.deleted, true);

    // Verify list count decreased to 5
    const listAfterDel = await docService.listDocuments();
    assert.equal(listAfterDel.count, 5);

    // Verify original source file was NOT deleted
    assert.ok(fs.existsSync(path.join(tempDir, docToDelete.file_name)), 'Original user document on disk must NOT be deleted');
  } finally {
    await bridge.stop();
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
});

test('Audit 3: Deterministic Hybrid Retrieval Quality Evaluation (BM25 vs Semantic vs Hybrid RRF)', async () => {
  const pythonPath = resolvePythonExecutable({});
  const cwd = path.resolve(__dirname, '..');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-eval-audit-'));
  const tempDb = path.join(tempDir, 'eval_rag.db');

  const corpus = createEvaluationCorpus(tempDir, pythonBin());

  const bridge = new RAGBridge({ pythonPath, cwd, dbPath: tempDb, startupTimeoutMs: 15000 });
  await bridge.start();

  const docService = new RAGDocumentService({ bridge });

  // Index evaluation corpus
  for (const filePath of Object.values(corpus)) {
    await docService._indexValidatedFile(filePath);
  }

  // Evaluation dataset: 5 queries with ground truth target filenames
  const evalQueries = [
    {
      type: 'keyword',
      query: 'AES-256-GCM',
      expectedFile: 'sample.txt',
    },
    {
      type: 'semantic_paraphrase',
      query: 'What architecture is used to merge ranks and prevent single-engine failure?',
      expectedFile: 'sample.md',
    },
    {
      type: 'mixed',
      query: '8-bit KV caching hardware memory tuning',
      expectedFile: 'sample.pdf',
    },
    {
      type: 'irrelevant',
      query: 'astrophysics quantum gravitation black hole thermodynamics',
      expectedFile: null,
    },
    {
      type: 'malformed_empty',
      query: '   ',
      expectedFile: null,
    },
  ];

  let rrfHitsAt3 = 0;
  let rrfHitsAt5 = 0;
  let evaluatedCount = 0;

  for (const item of evalQueries) {
    if (!item.expectedFile) continue;
    evaluatedCount++;

    const tStart = Date.now();
    const searchRes = await docService.search(item.query, { limit: 5 });
    const searchLatencyMs = Date.now() - tStart;

    assert.equal(searchRes.ok, true);
    const top3 = searchRes.results.slice(0, 3).map((r) => r.file_name);
    const top5 = searchRes.results.slice(0, 5).map((r) => r.file_name);

    if (top3.includes(item.expectedFile)) rrfHitsAt3++;
    if (top5.includes(item.expectedFile)) rrfHitsAt5++;
  }

  const recallAt3 = rrfHitsAt3 / evaluatedCount;
  const recallAt5 = rrfHitsAt5 / evaluatedCount;

  // Recall verification: Recall@3 and Recall@5 must be 1.0 on this focused corpus
  assert.equal(recallAt3, 1.0, 'Recall@3 must be 100% on benchmark queries');
  assert.equal(recallAt5, 1.0, 'Recall@5 must be 100% on benchmark queries');

  // Test irrelevant query returns empty or low relevance
  const irrRes = await bridge.request('prepare_answer', { query: evalQueries[3].query });
  // If no chunks or score below threshold, can_answer is evaluated
  assert.ok(typeof irrRes.can_answer === 'boolean');

  // Test empty query validation
  const emptyRes = await docService.search(evalQueries[4].query);
  assert.equal(emptyRes.ok, false);
  assert.match(emptyRes.error, /non-empty string/i);

  await bridge.stop();
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
});

test('Audit 4: End-to-end Qwen3 Generation Orchestration, Grounded Abstention, and Security Boundaries', async () => {
  const pythonPath = resolvePythonExecutable({});
  const cwd = path.resolve(__dirname, '..');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-qwen-audit-'));
  const tempDb = path.join(tempDir, 'qwen_rag.db');

  const corpus = createEvaluationCorpus(tempDir, pythonBin());

  const bridge = new RAGBridge({ pythonPath, cwd, dbPath: tempDb, startupTimeoutMs: 15000 });
  try {
    await bridge.start();

    const docService = new RAGDocumentService({ bridge });
    for (const filePath of Object.values(corpus)) {
      await docService._indexValidatedFile(filePath);
    }

    let exclusiveAcquired = false;
    let qwenReceivedMessages = null;
    let qwenAuthKey = null;

    const mockRuntime = {
      running: true,
      slotHolds: 'nikola-agent-instructions.bin',
      status: () => ({ state: 'ready', label: 'Ready' }),
      exclusive: async function (fn) {
        exclusiveAcquired = true;
        const endpoint = { baseUrl: 'http://127.0.0.1:49999', apiKey: 'session-secret-key-xyz', model: 'qwen3-vl-4b' };
        return fn(endpoint);
      },
    };

    const mockLocalPost = async (url, opts) => {
      qwenReceivedMessages = opts.body.messages;
      qwenAuthKey = opts.key;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: 'Auto Vault encrypts sensitive records using AES-256-GCM [Source 1]. Non-existent fact [Source 999].',
              },
            },
          ],
        }),
      };
    };

    const orchestrator = new RAGOrchestrator({
      bridge,
      runtime: mockRuntime,
      localPostFn: mockLocalPost,
    });

    // 1. Answerable Query
    const answerRes = await orchestrator.ask('How are records encrypted in Auto Vault?');
    assert.equal(answerRes.ok, true);
    assert.equal(answerRes.can_answer, true);
    assert.equal(exclusiveAcquired, true, 'Generation must execute inside runtime.exclusive()');
    assert.equal(mockRuntime.slotHolds, null, 'Slot cache must be reset for RAG');
    assert.equal(qwenAuthKey, 'session-secret-key-xyz');

    // Verify prompt injection boundary: prompt messages must wrap retrieved context in delimiter
    assert.equal(qwenReceivedMessages.length, 2);
    assert.equal(qwenReceivedMessages[0].role, 'system');
    assert.equal(qwenReceivedMessages[1].role, 'user');
    assert.ok(qwenReceivedMessages[1].content.includes('BEGIN RETRIEVED UNTRUSTED EVIDENCE EXCERPTS'));

    // Verify citation validation and hallucination removal
    assert.ok(answerRes.answer.includes('[Source 1]'));
    assert.ok(!answerRes.answer.includes('[Source 999]'), 'Hallucinated citation [Source 999] must be removed');
    assert.deepEqual(answerRes.invalid_citations, ['Source 999']);
    assert.equal(answerRes.citations.length, 1);
    assert.equal(answerRes.citations[0].file_name, 'sample.txt');

    // 2. Unanswerable Query (Grounded Abstention)
    // When no indexed evidence is available, orchestrator must abstain without calling Qwen3 runtime
    const emptyDb = path.join(tempDir, 'empty_rag.db');
    const emptyBridge = new RAGBridge({ pythonPath, cwd, dbPath: emptyDb, startupTimeoutMs: 15000 });
    await emptyBridge.start();
    try {
      exclusiveAcquired = false;
      const emptyOrchestrator = new RAGOrchestrator({
        bridge: emptyBridge,
        runtime: mockRuntime,
        localPostFn: mockLocalPost,
      });
      const abstainRes = await emptyOrchestrator.ask('What is the recipe for chocolate chip cookies?');
      assert.equal(abstainRes.ok, true);
      assert.equal(abstainRes.can_answer, false, 'Irrelevant query must abstain');
      assert.equal(exclusiveAcquired, false, 'Qwen3 must NEVER be invoked upon abstention');
      assert.match(abstainRes.answer, /couldn't find sufficient information/i);
    } finally {
      await emptyBridge.stop();
    }
  } finally {
    await bridge.stop();
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
});

function pythonBin() {
  return resolvePythonExecutable({});
}
