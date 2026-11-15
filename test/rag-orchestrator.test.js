'use strict';

require('./electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { RAGOrchestrator } = require('../src/main/rag/orchestrator');
const { RAGBridge } = require('../src/main/rag/bridge');

/**
 * Creates a controllable mock bridge.
 */
function createMockBridge(customHandlers = {}) {
  return {
    requests: [],
    request: async (op, params) => {
      const call = { op, params };
      // clone params so we don't hold external mutations
      if (customHandlers[op]) {
        return customHandlers[op](params, call);
      }
      if (op === 'prepare_answer') {
        return {
          can_answer: true,
          abstention_reason: null,
          system_prompt: 'System prompt instructions',
          user_prompt: `Context [Source 1] text\n\nUser Question: ${params.query}`,
          bounded_context: 'Context [Source 1] text',
          sources: [
            {
              citation_id: 'Source 1',
              chunk_id: 'chk-1',
              document_id: 'doc-1',
              file_name: 'test.txt',
              file_path: '/path/test.txt',
              page_number: 1,
              section_title: 'Intro',
            },
          ],
          retrieval_mode: 'hybrid',
          truncated: false,
        };
      }
      if (op === 'finalize_answer') {
        return {
          answer: params.raw_answer.replace('[Source 99]', '').trim(),
          raw_answer: params.raw_answer,
          valid_citations: [
            {
              citation_id: 'Source 1',
              chunk_id: 'chk-1',
              document_id: 'doc-1',
              file_name: 'test.txt',
              file_path: '/path/test.txt',
              page_number: 1,
              section_title: 'Intro',
            },
          ],
          invalid_citations: params.raw_answer.includes('[Source 99]') ? ['Source 99'] : [],
          citation_count: 1,
        };
      }
      throw new Error(`Unexpected mock bridge op: ${op}`);
    },
  };
}

/**
 * Creates a controllable mock LocalRuntime.
 */
function createMockRuntime(options = {}) {
  return {
    exclusiveCalled: 0,
    slotHolds: 'previous_instruction_slot.bin',
    status: () => options.status || { state: 'ready', label: 'Ready' },
    ensure: async () => options.endpoint || { baseUrl: 'http://127.0.0.1:49999', apiKey: 'secret-qwen-key', model: 'qwen3-vl-4b' },
    exclusive: function (fn) {
      this.exclusiveCalled++;
      const endpoint = options.endpoint || { baseUrl: 'http://127.0.0.1:49999', apiKey: 'secret-qwen-key', model: 'qwen3-vl-4b' };
      return fn(endpoint);
    },
  };
}

// =========================================================================
// 1. Input Validation Tests
// =========================================================================

test('input validation: rejects empty, whitespace, or non-string queries', async () => {
  const orchestrator = new RAGOrchestrator({ bridge: createMockBridge(), runtime: createMockRuntime() });

  const res1 = await orchestrator.ask('');
  assert.equal(res1.ok, false);
  assert.match(res1.error, /non-empty string/i);
  assert.equal(res1.can_answer, false);

  const res2 = await orchestrator.ask('    ');
  assert.equal(res2.ok, false);

  const res3 = await orchestrator.ask(null);
  assert.equal(res3.ok, false);

  const res4 = await orchestrator.ask(12345);
  assert.equal(res4.ok, false);
});

test('input validation: long queries are bounded within MAX_QUERY_LENGTH', async () => {
  let capturedQuery = null;
  const bridge = createMockBridge({
    prepare_answer: (params) => {
      capturedQuery = params.query;
      return { can_answer: false, abstention_reason: 'Abstain', sources: [] };
    },
  });

  const orchestrator = new RAGOrchestrator({ bridge, runtime: createMockRuntime() });
  const hugeQuery = 'A'.repeat(5000);
  await orchestrator.ask(hugeQuery);

  assert.equal(capturedQuery.length, 2000);
});

// =========================================================================
// 2. Grounded Abstention & Evidence Sufficiency Tests
// =========================================================================

test('abstention: when bridge returns can_answer=false, Qwen3 is never invoked', async () => {
  const bridge = createMockBridge({
    prepare_answer: () => ({
      can_answer: false,
      abstention_reason: 'I could not find sufficient information in the indexed documents.',
      sources: [],
      retrieval_mode: 'none',
      truncated: false,
    }),
  });

  const runtime = createMockRuntime();
  let postCalled = false;
  const mockPost = async () => {
    postCalled = true;
    return { ok: true, json: async () => ({}) };
  };

  const orchestrator = new RAGOrchestrator({ bridge, runtime, localPostFn: mockPost });
  const result = await orchestrator.ask('What is the secret formula?');

  assert.equal(result.ok, true);
  assert.equal(result.can_answer, false);
  assert.match(result.answer, /could not find sufficient information/i);
  assert.equal(result.raw_answer, null);
  assert.deepEqual(result.citations, []);

  // Guarantee Qwen3 was NEVER called
  assert.equal(runtime.exclusiveCalled, 0, 'exclusive() must not be called upon abstention');
  assert.equal(postCalled, false, 'HTTP post must not be called upon abstention');
});

// =========================================================================
// 3. Successful Generation & Concurrency Orchestration Tests
// =========================================================================

test('orchestration: successful generation preserves runtime exclusivity and validates citations', async () => {
  const bridge = createMockBridge();
  const runtime = createMockRuntime();

  let postedUrl = null;
  let postedKey = null;
  let postedBody = null;

  const mockPost = async (url, opts) => {
    postedUrl = url;
    postedKey = opts.key;
    postedBody = opts.body;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: 'According to Bigfoot docs [Source 1], Hybrid RAG is fast. Hallucinated [Source 99].',
            },
          },
        ],
      }),
    };
  };

  const orchestrator = new RAGOrchestrator({ bridge, runtime, localPostFn: mockPost });
  const result = await orchestrator.ask('Tell me about Hybrid RAG');

  assert.equal(result.ok, true);
  assert.equal(result.can_answer, true);
  assert.equal(runtime.exclusiveCalled, 1, 'Generation must run under runtime.exclusive()');
  assert.equal(runtime.slotHolds, null, 'Slot cache must be cleared for custom RAG generation');

  // Verify chat completion request shape
  assert.equal(postedUrl, 'http://127.0.0.1:49999/v1/chat/completions');
  assert.equal(postedKey, 'secret-qwen-key');
  assert.equal(postedBody.model, 'qwen3-vl-4b');
  assert.equal(postedBody.temperature, 0.0);
  assert.equal(postedBody.messages.length, 2);
  assert.equal(postedBody.messages[0].role, 'system');
  assert.equal(postedBody.messages[1].role, 'user');
  assert.equal(postedBody.tools, undefined, 'RAG generation must NOT contain tools or computer function');

  // Verify citation finalization
  assert.equal(result.citations.length, 1);
  assert.equal(result.citations[0].citation_id, 'Source 1');
  assert.deepEqual(result.invalid_citations, ['Source 99']);
  assert.ok(!result.answer.includes('[Source 99]'), 'Hallucinated citation must be removed from final answer');
  assert.ok(result.answer.includes('[Source 1]'), 'Authentic citation must be preserved');
});

// =========================================================================
// 4. Runtime & Generation Failure Handling Tests
// =========================================================================

test('failure: returns clear error when Qwen3 runtime is missing or not installed', async () => {
  const bridge = createMockBridge();

  // Runtime missing
  const orchNoRuntime = new RAGOrchestrator({ bridge, runtime: null });
  const res1 = await orchNoRuntime.ask('Hello');
  assert.equal(res1.ok, false);
  assert.match(res1.error, /runtime is not available/i);

  // Runtime model not installed (state === 'none')
  const runtimeNotInstalled = createMockRuntime({ status: { state: 'none' } });
  const orchNotInstalled = new RAGOrchestrator({ bridge, runtime: runtimeNotInstalled });
  const res2 = await orchNotInstalled.ask('Hello');
  assert.equal(res2.ok, false);
  assert.match(res2.error, /no local ai model is installed/i);
});

test('failure: handles Qwen3 HTTP error gracefully without crashing', async () => {
  const bridge = createMockBridge();
  const runtime = createMockRuntime();

  const mockPostFail = async () => ({
    ok: false,
    status: 500,
    json: async () => ({ error: { message: 'Out of memory loading context' } }),
  });

  const orchestrator = new RAGOrchestrator({ bridge, runtime, localPostFn: mockPostFail });
  const result = await orchestrator.ask('Test prompt');

  assert.equal(result.ok, false);
  assert.match(result.error, /generation error/i);
  assert.match(result.error, /out of memory/i);
  assert.equal(result.answer, null);
});

test('failure: handles empty response text from local model', async () => {
  const bridge = createMockBridge();
  const runtime = createMockRuntime();

  const mockPostEmpty = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content: '   ' } }] }),
  });

  const orchestrator = new RAGOrchestrator({ bridge, runtime, localPostFn: mockPostEmpty });
  const result = await orchestrator.ask('Test prompt');

  assert.equal(result.ok, false);
  assert.match(result.error, /empty response/i);
});

test('failure: handles Python bridge crash during retrieval', async () => {
  const bridge = {
    request: async () => {
      throw new Error('Bridge process exited unexpectedly (code: 1)');
    },
  };

  const orchestrator = new RAGOrchestrator({ bridge, runtime: createMockRuntime() });
  const result = await orchestrator.ask('Question during crash');

  assert.equal(result.ok, false);
  assert.match(result.error, /retrieval failed/i);
  assert.match(result.error, /Bridge process exited/i);
});

// =========================================================================
// 5. Security & Isolation Tests
// =========================================================================

test('security: Qwen3 credentials are never sent to Python bridge or returned to caller', async () => {
  let bridgeReceivedParams = [];
  const bridge = {
    request: async (op, params) => {
      bridgeReceivedParams.push(JSON.stringify(params));
      if (op === 'prepare_answer') {
        return {
          can_answer: true,
          system_prompt: 'sys',
          user_prompt: 'user',
          sources: [{ citation_id: 'Source 1', chunk_id: 'c1', document_id: 'd1', file_name: 'f.txt', file_path: 'p' }],
        };
      }
      if (op === 'finalize_answer') {
        return { answer: 'final answer', valid_citations: [], invalid_citations: [] };
      }
    },
  };

  const runtime = createMockRuntime({ endpoint: { baseUrl: 'http://127.0.0.1:9999', apiKey: 'SUPER_SECRET_KEY_123', model: 'qwen' } });
  const mockPost = async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: 'Generated answer' } }] }),
  });

  const orchestrator = new RAGOrchestrator({ bridge, runtime, localPostFn: mockPost });
  const result = await orchestrator.ask('Confidential question');

  assert.equal(result.ok, true);

  // 1. Check Python bridge received data
  for (const p of bridgeReceivedParams) {
    assert.ok(!p.includes('SUPER_SECRET_KEY_123'), 'Secret key must never reach Python bridge');
    assert.ok(!p.includes('127.0.0.1:9999'), 'Endpoint URL must never reach Python bridge');
  }

  // 2. Check result returned to renderer
  const resultStr = JSON.stringify(result);
  assert.ok(!resultStr.includes('SUPER_SECRET_KEY_123'), 'Secret key must never leak to renderer');
  assert.ok(!resultStr.includes('127.0.0.1:9999'), 'Endpoint URL must never leak to renderer');
});

// =========================================================================
// 6. Real Integration with Live Python Bridge and Mocked Qwen3
// =========================================================================

test('integration: orchestrator with real Python bridge and mock Qwen3 executes end-to-end', async () => {
  const { resolvePythonExecutable } = require('../src/main/rag/bridge');
  const pythonPath = resolvePythonExecutable({});
  const cwd = path.resolve(__dirname, '..');
  const tempDb = path.join(os.tmpdir(), `rag-orch-real-test-${Date.now()}.db`);
  const tempDoc = path.join(os.tmpdir(), `rag-orch-sample-${Date.now()}.txt`);

  fs.writeFileSync(tempDoc, 'Bigfoot RAG securely grounds answers in local documents using all-MiniLM-L6-v2 embeddings.');

  const bridge = new RAGBridge({
    pythonPath,
    cwd,
    dbPath: tempDb,
    startupTimeoutMs: 12000,
  });

  try {
    await bridge.start();

    // Index test document
    await bridge.request('index_document', { file_path: tempDoc });

    const runtime = createMockRuntime();
    const mockPost = async (url, opts) => {
      assert.ok(opts.body.messages[1].content.includes('Bigfoot RAG'));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: 'Bigfoot RAG uses all-MiniLM-L6-v2 embeddings [Source 1]. Non-existent source [Source 42].',
              },
            },
          ],
        }),
      };
    };

    const orchestrator = new RAGOrchestrator({ bridge, runtime, localPostFn: mockPost });
    const result = await orchestrator.ask('What embedding model does Bigfoot RAG use?');

    assert.equal(result.ok, true);
    assert.equal(result.can_answer, true);
    assert.ok(result.answer.includes('[Source 1]'));
    assert.ok(!result.answer.includes('[Source 42]'), 'Invalid citation [Source 42] must be stripped');
    assert.deepEqual(result.invalid_citations, ['Source 42']);
    assert.equal(result.citations.length, 1);
    assert.equal(result.citations[0].file_name, path.basename(tempDoc));

    await bridge.stop();
  } finally {
    try { await bridge.stop(); } catch {}
    try { if (fs.existsSync(tempDb)) fs.unlinkSync(tempDb); } catch {}
    try { if (fs.existsSync(tempDoc)) fs.unlinkSync(tempDoc); } catch {}
  }
});

// =========================================================================
// 7. Streaming & Stall Watchdog Hardening Tests
// =========================================================================

test('streaming: accumulates SSE tokens and handles prompt progress during prefill', async () => {
  const bridge = createMockBridge();
  const runtime = createMockRuntime();

  let postedBody = null;
  const mockStreamingPost = async (url, opts) => {
    postedBody = opts.body;
    // Simulate SSE stream with prompt_progress events followed by token deltas
    const sseChunks = [
      'data: {"prompt_progress": {"total": 500, "read": 250}}\n\n',
      'data: {"prompt_progress": {"total": 500, "read": 500}}\n\n',
      'data: {"choices": [{"delta": {"content": "Grounded "}}]}\n\n',
      'data: {"choices": [{"delta": {"content": "answer from [Source 1]." }}]}\n\n',
      'data: [DONE]\n\n',
    ];

    const bodyStream = (async function* () {
      for (const text of sseChunks) {
        yield Buffer.from(text, 'utf8');
      }
    })();

    return {
      ok: true,
      status: 200,
      body: bodyStream,
    };
  };

  const logs = [];
  const logger = {
    info: (m) => logs.push(m),
    debug: (m) => logs.push(m),
    warn: (m) => logs.push(m),
    error: (m) => logs.push(m),
  };

  const orchestrator = new RAGOrchestrator({ bridge, runtime, localPostFn: mockStreamingPost, logger });
  const result = await orchestrator.ask('Explain streaming RAG');

  assert.equal(result.ok, true);
  assert.equal(result.can_answer, true);
  assert.ok(result.answer.includes('Grounded answer from [Source 1].'));
  assert.equal(postedBody.stream, true, 'Request body must specify stream: true');
  assert.equal(postedBody.return_progress, true, 'Request body must specify return_progress: true');

  // Verify diagnostic logs were generated
  assert.ok(logs.some((l) => l.includes('[Query] length=')), 'Must log query received');
  assert.ok(logs.some((l) => l.includes('[Retrieval] mode=')), 'Must log retrieval stage');
  assert.ok(logs.some((l) => l.includes('[Context] estimated_tokens=')), 'Must log context tokens');
  assert.ok(logs.some((l) => l.includes('[Runtime] exclusive lock acquired')), 'Must log runtime lock');
  assert.ok(logs.some((l) => l.includes('[Generation] time-to-first-token:')), 'Must log time-to-first-token');
  assert.ok(logs.some((l) => l.includes('[Generation] completed in')), 'Must log total generation duration');
  assert.ok(logs.some((l) => l.includes('[Citations] validated in')), 'Must log citation validation');
});

test('stall watchdog: maps timeout/stall error to informative generation timeout message', async () => {
  const bridge = createMockBridge();
  const runtime = createMockRuntime();

  const mockStalledPost = async () => {
    const err = new Error('The local AI stopped making progress.');
    err.stalled = true;
    throw err;
  };

  const orchestrator = new RAGOrchestrator({ bridge, runtime, localPostFn: mockStalledPost });
  const result = await orchestrator.ask('A query that triggers stall');

  assert.equal(result.ok, false);
  assert.match(result.error, /Generation timeout: The local AI stopped responding during prompt evaluation or generation/i);
});

test('differentiated error: context too large returns specific guidance', async () => {
  const bridge = createMockBridge();
  const runtime = createMockRuntime();

  const mockContextTooLarge = async () => ({
    ok: false,
    status: 400,
    json: async () => ({ error: { message: 'Input prompt exceeds maximum context length of 4096 tokens' } }),
  });

  const orchestrator = new RAGOrchestrator({ bridge, runtime, localPostFn: mockContextTooLarge });
  const result = await orchestrator.ask('A query with gigantic document');

  assert.equal(result.ok, false);
  assert.equal(result.error, 'The document context is too large for the local AI model. Try asking a more specific question.');
});

test('differentiated error: runtime busy returns concurrency guidance', async () => {
  const bridge = createMockBridge();
  const runtime = {
    exclusive: async () => {
      const err = new Error('Exclusive lock acquisition timeout; runtime is currently busy');
      err.code = 'RUNTIME_BUSY';
      throw err;
    },
  };

  const orchestrator = new RAGOrchestrator({ bridge, runtime });
  const result = await orchestrator.ask('A query while agent is busy');

  assert.equal(result.ok, false);
  assert.equal(result.error, 'The local AI is currently busy with another task. Please try again in a moment.');
});


