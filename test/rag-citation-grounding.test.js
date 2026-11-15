'use strict';

require('./electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const os = require('os');
const fs = require('fs');

const { RAGBridge, resolvePythonExecutable } = require('../src/main/rag/bridge');
const { RAGOrchestrator } = require('../src/main/rag/orchestrator');

// =========================================================================
// Phase 7C — Citation and Grounding Validation Test Suite
// =========================================================================

test('Phase 7C: Comprehensive Citation & Grounding Validation (9 Scenarios)', async () => {
  const pythonPath = resolvePythonExecutable({});
  const cwd = path.resolve(__dirname, '..');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-citation-audit-'));
  const tempDb = path.join(tempDir, 'citation_audit.db');

  const bridge = new RAGBridge({ pythonPath, cwd, dbPath: tempDb, startupTimeoutMs: 15000 });
  await bridge.start();

  try {
    // -----------------------------------------------------------------------
    // Scenario 1: Correct Answer with Correct Citation
    // -----------------------------------------------------------------------
    const sources1 = [
      {
        citation_id: 'Source 1',
        chunk_id: 'chk-001',
        document_id: 'doc-001',
        file_name: 'security_policy.txt',
        file_path: '/path/security_policy.txt',
        page_number: 1,
        section_title: 'Encryption',
      },
    ];
    const res1 = await bridge.request('finalize_answer', {
      raw_answer: 'Customer data at rest is encrypted using AES-256-GCM [Source 1].',
      sources: sources1,
    });
    assert.equal(res1.valid_citations.length, 1);
    assert.equal(res1.valid_citations[0].citation_id, 'Source 1');
    assert.equal(res1.valid_citations[0].file_name, 'security_policy.txt');
    assert.deepEqual(res1.invalid_citations, []);
    assert.ok(res1.answer.includes('[Source 1]'));

    // -----------------------------------------------------------------------
    // Scenario 2: Correct Answer with Missing Citation
    // -----------------------------------------------------------------------
    const res2 = await bridge.request('finalize_answer', {
      raw_answer: 'Customer data at rest is encrypted using AES-256-GCM without an inline citation tag.',
      sources: sources1,
    });
    assert.equal(res2.valid_citations.length, 0);
    assert.deepEqual(res2.invalid_citations, []);
    assert.equal(res2.answer, 'Customer data at rest is encrypted using AES-256-GCM without an inline citation tag.');

    // -----------------------------------------------------------------------
    // Scenario 3: Incorrect Citation Identifier ([Source 99])
    // -----------------------------------------------------------------------
    const res3 = await bridge.request('finalize_answer', {
      raw_answer: 'Data is protected using hardware tokens [Source 99].',
      sources: sources1,
    });
    assert.equal(res3.valid_citations.length, 0);
    assert.deepEqual(res3.invalid_citations, ['Source 99']);
    assert.ok(!res3.answer.includes('[Source 99]'), 'Invalid citation identifier must be cleaned');

    // -----------------------------------------------------------------------
    // Scenario 4: Fabricated Source Reference ([Source 999])
    // -----------------------------------------------------------------------
    const res4 = await bridge.request('finalize_answer', {
      raw_answer: 'Keys are stored in vaults [Source 1] and rotated daily [Source 999].',
      sources: sources1,
    });
    assert.equal(res4.valid_citations.length, 1);
    assert.equal(res4.valid_citations[0].citation_id, 'Source 1');
    assert.deepEqual(res4.invalid_citations, ['Source 999']);
    assert.ok(res4.answer.includes('[Source 1]'));
    assert.ok(!res4.answer.includes('[Source 999]'), 'Fabricated source 999 must be stripped');

    // -----------------------------------------------------------------------
    // Scenario 5: Answer Containing Unsupported Claims (Semantic vs Citation)
    // Note: Citation verification confirms identifier provenance, but cannot
    // semantically disprove an LLM hallucination if the LLM wrongly tags it with [Source 1].
    // -----------------------------------------------------------------------
    const res5 = await bridge.request('finalize_answer', {
      raw_answer: 'The system uses quantum entanglement communication [Source 1].',
      sources: sources1,
    });
    // Reference check passes because Source 1 exists in context, but semantic claim is unsupported.
    assert.equal(res5.valid_citations.length, 1);
    assert.equal(res5.valid_citations[0].citation_id, 'Source 1');

    // -----------------------------------------------------------------------
    // Scenario 6: Multiple Sources Supporting One Answer ([Source 1] and [Source 2])
    // -----------------------------------------------------------------------
    const sources6 = [
      ...sources1,
      {
        citation_id: 'Source 2',
        chunk_id: 'chk-002',
        document_id: 'doc-002',
        file_name: 'backup_policy.txt',
        file_path: '/path/backup_policy.txt',
        page_number: 2,
        section_title: 'Disaster Recovery',
      },
    ];
    const res6 = await bridge.request('finalize_answer', {
      raw_answer: 'Data is encrypted at rest [Source 1] and replicated across multi-region backups [Source 2].',
      sources: sources6,
    });
    assert.equal(res6.valid_citations.length, 2);
    assert.equal(res6.valid_citations[0].citation_id, 'Source 1');
    assert.equal(res6.valid_citations[1].citation_id, 'Source 2');
    assert.deepEqual(res6.invalid_citations, []);

    // -----------------------------------------------------------------------
    // Scenario 7: Contradictory Information Across Documents
    // -----------------------------------------------------------------------
    const sources7 = [
      {
        citation_id: 'Source 1',
        chunk_id: 'chk-001',
        document_id: 'doc-001',
        file_name: 'policy_2023.txt',
        chunk_text: 'Key rotation is required every 90 days.',
      },
      {
        citation_id: 'Source 2',
        chunk_id: 'chk-002',
        document_id: 'doc-002',
        file_name: 'policy_2026.txt',
        chunk_text: 'Key rotation is required every 30 days.',
      },
    ];
    const res7 = await bridge.request('finalize_answer', {
      raw_answer: 'Policy 2023 specifies 90 days [Source 1], while Policy 2026 specifies 30 days [Source 2].',
      sources: sources7,
    });
    assert.equal(res7.valid_citations.length, 2);
    assert.ok(res7.answer.includes('[Source 1]'));
    assert.ok(res7.answer.includes('[Source 2]'));

    // -----------------------------------------------------------------------
    // Scenario 8: Insufficient Evidence (Grounded Abstention)
    // -----------------------------------------------------------------------
    const prepAbstain = await bridge.request('prepare_answer', {
      query: 'What is the corporate recipe for chocolate chip cookies?',
    });
    assert.equal(prepAbstain.can_answer, false);
    assert.match(prepAbstain.abstention_reason, /couldn't find sufficient information/i);

    // -----------------------------------------------------------------------
    // Scenario 9: Information in Document but Absent from Retrieved Chunks
    // In Hybrid RAG, if a piece of information is truncated or unretrieved,
    // prepare_answer only contains the top-k retrieved chunks, enforcing grounding.
    // -----------------------------------------------------------------------
    const prepBounded = await bridge.request('prepare_answer', {
      query: 'What are the exact temperature settings for server room 4?',
    });
    assert.equal(prepBounded.can_answer, false);

  } finally {
    await bridge.stop();
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
});

