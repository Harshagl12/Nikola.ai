'use strict';

require('./electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  RAGBridge,
  RAGBridgeError,
  ALLOWED_OPERATIONS,
  resolvePythonExecutable,
  resolveDatabasePath,
} = require('../src/main/rag/bridge');

/**
 * Creates a controllable mock child process for testing.
 */
function createMockChildProcess(options = {}) {
  const proc = new EventEmitter();
  proc.pid = options.pid || 99999;
  proc.killed = false;
  proc.stdin = new PassThrough();
  proc.stdout = new PassThrough();
  proc.stderr = new PassThrough();

  proc.kill = (sig) => {
    proc.killed = true;
    proc.emit('exit', options.exitCode !== undefined ? options.exitCode : 0, sig || 'SIGTERM');
  };

  // Auto-respond to health check during startup if requested
  if (options.autoHealth !== false) {
    proc.stdin.on('data', (chunk) => {
      const text = chunk.toString();
      const lines = text.split('\n');
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const req = JSON.parse(line);
          if (req.op === 'health') {
            const resp = {
              id: req.id,
              ok: true,
              result: { status: 'ok', pid: proc.pid, uptime_seconds: 1.0, embedding_loaded: true },
            };
            proc.stdout.write(JSON.stringify(resp) + '\n');
          } else if (req.op === 'shutdown') {
            const resp = {
              id: req.id,
              ok: true,
              result: { shutdown: true },
            };
            proc.stdout.write(JSON.stringify(resp) + '\n');
            setTimeout(() => {
              proc.kill('SIGTERM');
            }, 10);
          }
        } catch {}
      }
    });
  }

  return proc;
}

// =========================================================================
// 1. Configuration & Security Tests
// =========================================================================

test('resolvePythonExecutable resolves custom or environment path', () => {
  const custom = resolvePythonExecutable({ customPath: 'custom_python' });
  assert.equal(custom, 'custom_python');

  const oldEnv = process.env.PYTHON_PATH;
  try {
    process.env.PYTHON_PATH = 'env_python';
    const fromEnv = resolvePythonExecutable({});
    assert.equal(fromEnv, 'env_python');
  } finally {
    if (oldEnv === undefined) {
      delete process.env.PYTHON_PATH;
    } else {
      process.env.PYTHON_PATH = oldEnv;
    }
  }
});

test('resolvePythonExecutable resolves valid system or virtualenv path', () => {
  const resolved = resolvePythonExecutable({});
  assert.ok(typeof resolved === 'string' && resolved.length > 0);
});

test('resolveDatabasePath places database under userData/rag directory', () => {
  const fakeUserData = path.join(os.tmpdir(), `rag-test-userdata-${Date.now()}`);
  const dbPath = resolveDatabasePath({ appPathFn: () => fakeUserData });

  assert.ok(dbPath.includes('rag'));
  assert.ok(dbPath.endsWith('hybrid_rag.db'));
  assert.ok(fs.existsSync(path.dirname(dbPath)));

  // Clean up
  try { fs.rmSync(fakeUserData, { recursive: true, force: true }); } catch {}
});

test('resolveDatabasePath supports paths with spaces and existing databases', () => {
  const fakeDirWithSpaces = path.join(os.tmpdir(), `rag test folder with spaces ${Date.now()}`);
  const customDb = path.join(fakeDirWithSpaces, 'custom.db');

  const dbPath = resolveDatabasePath({ customDbPath: customDb });
  assert.equal(dbPath, path.resolve(customDb));
  assert.ok(fs.existsSync(fakeDirWithSpaces));

  // Write a marker file to verify preservation
  fs.writeFileSync(dbPath, 'existing-data');
  const dbPath2 = resolveDatabasePath({ customDbPath: customDb });
  assert.equal(fs.readFileSync(dbPath2, 'utf8'), 'existing-data');

  // Clean up
  try { fs.rmSync(fakeDirWithSpaces, { recursive: true, force: true }); } catch {}
});

test('security: disallowed operations are rejected before process communication', async () => {
  const bridge = new RAGBridge({ spawnFn: () => createMockChildProcess() });
  await assert.rejects(
    async () => bridge.request('arbitrary_exec', {}),
    (err) => err instanceof RAGBridgeError && err.code === 'FORBIDDEN_OPERATION'
  );
  await assert.rejects(
    async () => bridge.request('__import__', {}),
    (err) => err instanceof RAGBridgeError && err.code === 'FORBIDDEN_OPERATION'
  );
});

test('security: spawn parameters enforce shell=false and omit credentials', async () => {
  let capturedCmd = null;
  let capturedArgs = null;
  let capturedOpts = null;

  const mockSpawn = (cmd, args, opts) => {
    capturedCmd = cmd;
    capturedArgs = args;
    capturedOpts = opts;
    return createMockChildProcess();
  };

  const bridge = new RAGBridge({ spawnFn: mockSpawn, pythonPath: 'python_secure' });
  await bridge.start();

  assert.equal(capturedCmd, 'python_secure');
  assert.deepEqual(capturedArgs.slice(0, 3), ['-m', 'backend.rag.bridge', '--db-path']);
  assert.equal(capturedOpts.shell, false, 'shell must be false to avoid shell injection');
  assert.ok(capturedOpts.env.BIGFOOT_RAG_DB_PATH, 'BIGFOOT_RAG_DB_PATH should be set');

  // Verify no API keys or credentials leaked into env
  assert.equal(capturedOpts.env.OPENAI_API_KEY, undefined);
  assert.equal(capturedOpts.env.ANTHROPIC_API_KEY, undefined);
  assert.equal(capturedOpts.env.QWEN_API_KEY, undefined);

  await bridge.stop();
});

// =========================================================================
// 2. Lifecycle Management Tests
// =========================================================================

test('lifecycle: start initializes bridge and subsequent starts share promise', async () => {
  let spawnCount = 0;
  const mockSpawn = () => {
    spawnCount++;
    return createMockChildProcess();
  };

  const bridge = new RAGBridge({ spawnFn: mockSpawn });
  assert.equal(bridge.getState(), 'stopped');

  // Trigger concurrent starts
  const [p1, p2] = [bridge.start(), bridge.start()];
  await Promise.all([p1, p2]);

  assert.equal(bridge.getState(), 'running');
  assert.equal(spawnCount, 1, 'Spawn must be invoked exactly once');

  // Subsequent start returns immediately
  await bridge.start();
  assert.equal(spawnCount, 1);

  await bridge.stop();
  assert.equal(bridge.getState(), 'stopped');
});

test('lifecycle: startup timeout failure is handled cleanly', async () => {
  const mockSpawn = () => {
    // Child process that never responds to health
    return createMockChildProcess({ autoHealth: false });
  };

  const bridge = new RAGBridge({ spawnFn: mockSpawn, startupTimeoutMs: 50 });
  await assert.rejects(
    async () => bridge.start(),
    (err) => err instanceof RAGBridgeError && (err.code === 'STARTUP_TIMEOUT' || err.code === 'STARTUP_FAILED')
  );
  assert.equal(bridge.getState(), 'error');
});

test('lifecycle: graceful shutdown sends shutdown and terminates', async () => {
  let shutdownReceived = false;
  const mockProc = createMockChildProcess();
  mockProc.stdin.on('data', (d) => {
    if (d.toString().includes('"op":"shutdown"')) shutdownReceived = true;
  });

  const bridge = new RAGBridge({ spawnFn: () => mockProc });
  await bridge.start();
  assert.equal(bridge.getState(), 'running');

  await bridge.stop();
  assert.equal(shutdownReceived, true);
  assert.equal(bridge.getState(), 'stopped');
});

test('lifecycle: stopping state rejects incoming requests', async () => {
  const mockProc = createMockChildProcess();
  const bridge = new RAGBridge({ spawnFn: () => mockProc });
  await bridge.start();

  bridge.state = 'stopping';
  await assert.rejects(
    async () => bridge.request('health'),
    (err) => err instanceof RAGBridgeError && err.code === 'BRIDGE_STOPPING'
  );
  bridge.state = 'stopped';
});

// =========================================================================
// 3. Protocol & Multiplexing Tests
// =========================================================================

test('protocol: request and response correlation works for multiple concurrent requests', async () => {
  const mockProc = createMockChildProcess();
  mockProc.stdin.on('data', (chunk) => {
    const lines = chunk.toString().split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      const req = JSON.parse(line);
      if (req.op === 'search') {
        const resp = {
          id: req.id,
          ok: true,
          result: { query: req.params.query, count: 1 },
        };
        // Introduce slight delay to simulate out-of-order resolution
        setTimeout(() => {
          mockProc.stdout.write(JSON.stringify(resp) + '\n');
        }, 10);
      }
    }
  });

  const bridge = new RAGBridge({ spawnFn: () => mockProc });
  await bridge.start();

  const [resA, resB, resC] = await Promise.all([
    bridge.request('search', { query: 'Query Alpha' }),
    bridge.request('search', { query: 'Query Beta' }),
    bridge.request('search', { query: 'Query Gamma' }),
  ]);

  assert.equal(resA.query, 'Query Alpha');
  assert.equal(resB.query, 'Query Beta');
  assert.equal(resC.query, 'Query Gamma');

  await bridge.stop();
});

test('protocol: handles partial chunks and multiple JSON lines in single chunk', async () => {
  const mockProc = createMockChildProcess({ autoHealth: false });
  const bridge = new RAGBridge({ spawnFn: () => mockProc, startupTimeoutMs: 1000 });

  // Manually handle startup health check with split chunks
  const startPromise = bridge.start();

  setTimeout(() => {
    // Deliver health check response split into three pieces
    const firstReqId = [...bridge.pendingRequests.keys()][0];
    const fullLine = JSON.stringify({
      id: firstReqId,
      ok: true,
      result: { status: 'ok', pid: 1234 },
    }) + '\n';

    mockProc.stdout.write(fullLine.slice(0, 10));
    setTimeout(() => {
      mockProc.stdout.write(fullLine.slice(10, 25));
      setTimeout(() => {
        mockProc.stdout.write(fullLine.slice(25));
      }, 10);
    }, 10);
  }, 20);

  await startPromise;
  assert.equal(bridge.getState(), 'running');

  // Now test multiple JSON lines in a single chunk
  const p1 = bridge.request('health');
  const p2 = bridge.request('health');

  const reqIds = [...bridge.pendingRequests.keys()];
  const chunkWithTwoLines =
    JSON.stringify({ id: reqIds[0], ok: true, result: { idx: 1 } }) + '\n' +
    JSON.stringify({ id: reqIds[1], ok: true, result: { idx: 2 } }) + '\n';

  mockProc.stdout.write(chunkWithTwoLines);

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.idx, 1);
  assert.equal(r2.idx, 2);

  await bridge.stop();
});

test('protocol: malformed JSON and unknown IDs do not crash the bridge', async () => {
  const mockProc = createMockChildProcess();
  const bridge = new RAGBridge({ spawnFn: () => mockProc });
  await bridge.start();

  // Send malformed text on stdout
  mockProc.stdout.write('{ this is not json\n');
  // Send JSON with untracked ID
  mockProc.stdout.write(JSON.stringify({ id: 'unknown-id-xyz', ok: true, result: {} }) + '\n');

  // Verify bridge is still running and responsive
  const h = await bridge.health();
  assert.equal(h.status, 'ok');

  await bridge.stop();
});

test('protocol: python error response rejects with RAGBridgeError', async () => {
  const mockProc = createMockChildProcess();
  mockProc.stdin.on('data', (chunk) => {
    const lines = chunk.toString().split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      const req = JSON.parse(line);
      if (req.op === 'index_document') {
        mockProc.stdout.write(JSON.stringify({
          id: req.id,
          ok: false,
          error: { code: 'DOCUMENT_VALIDATION_ERROR', message: 'File is empty' },
        }) + '\n');
      }
    }
  });

  const bridge = new RAGBridge({ spawnFn: () => mockProc });
  await bridge.start();

  await assert.rejects(
    async () => bridge.request('index_document', { file_path: 'empty.txt' }),
    (err) => {
      return err instanceof RAGBridgeError &&
        err.code === 'DOCUMENT_VALIDATION_ERROR' &&
        err.message === 'File is empty';
    }
  );

  await bridge.stop();
});

test('protocol: request timeout rejects cleanly without corrupting queue', async () => {
  const mockProc = createMockChildProcess();
  const bridge = new RAGBridge({ spawnFn: () => mockProc, requestTimeoutMs: 50 });
  await bridge.start();

  // Make request that will not receive an answer
  await assert.rejects(
    async () => bridge.request('search', { query: 'slow' }, { timeoutMs: 30 }),
    (err) => err instanceof RAGBridgeError && err.code === 'TIMEOUT'
  );

  // Subsequent request should succeed normally
  const h = await bridge.health();
  assert.equal(h.status, 'ok');

  await bridge.stop();
});

// =========================================================================
// 4. Failure Recovery Tests
// =========================================================================

test('recovery: unexpected process crash rejects pending requests and allows restart', async () => {
  const mockProc = createMockChildProcess();
  const bridge = new RAGBridge({ spawnFn: () => mockProc });
  await bridge.start();

  const reqPromise = bridge.request('search', { query: 'test' });

  // Simulate crash
  mockProc.kill('SIGKILL');

  await assert.rejects(
    reqPromise,
    (err) => err instanceof RAGBridgeError && err.code === 'PROCESS_CRASHED'
  );

  assert.equal(bridge.getState(), 'error');

  // Verify automatic recovery on subsequent request
  let secondProc = createMockChildProcess();
  bridge.spawnFn = () => secondProc;

  const h = await bridge.health();
  assert.equal(h.status, 'ok');
  assert.equal(bridge.getState(), 'running');

  await bridge.stop();
});

test('recovery: crash limit prevention triggers after repeated crashes', async () => {
  const bridge = new RAGBridge({ spawnFn: () => createMockChildProcess() });

  // Manually simulate 3 rapid crashes
  bridge.restarts = [Date.now(), Date.now(), Date.now()];

  await assert.rejects(
    async () => bridge.request('health'),
    (err) => err instanceof RAGBridgeError && err.code === 'CRASH_LIMIT_EXCEEDED'
  );
});

test('lifecycle: shutdown timeout forcibly terminates if child hangs on shutdown', async () => {
  const mockProc = createMockChildProcess({ autoHealth: true });
  // Ignore shutdown op and keep running
  mockProc.stdin.removeAllListeners('data');
  mockProc.stdin.on('data', (d) => {
    const text = d.toString();
    if (text.includes('"op":"health"')) {
      const req = JSON.parse(text);
      mockProc.stdout.write(JSON.stringify({ id: req.id, ok: true, result: { status: 'ok' } }) + '\n');
    }
    // Deliberately do NOT reply to shutdown
  });

  const bridge = new RAGBridge({ spawnFn: () => mockProc, shutdownTimeoutMs: 100 });
  await bridge.start();

  let killedWithSigterm = false;
  const originalKill = mockProc.kill;
  mockProc.kill = (sig) => {
    killedWithSigterm = true;
    originalKill(sig);
  };

  await bridge.stop();
  assert.equal(bridge.getState(), 'stopped');
  assert.equal(killedWithSigterm, true);
});

test('protocol: oversized response line is discarded without memory explosion', async () => {
  const mockProc = createMockChildProcess();
  const bridge = new RAGBridge({ spawnFn: () => mockProc });
  await bridge.start();

  // Send chunk larger than max line guard (e.g. 17MB)
  const hugeChunk = 'x'.repeat(17 * 1024 * 1024);
  mockProc.stdout.write(hugeChunk);

  assert.equal(bridge.stdoutBuffer, '', 'Buffer should be reset after limit exceeded');

  // Verify bridge recovers and can still handle normal requests
  const h = await bridge.health();
  assert.equal(h.status, 'ok');

  await bridge.stop();
});

test('protocol: broken stdin write rejects pending request safely', async () => {
  const mockProc = createMockChildProcess();
  const bridge = new RAGBridge({ spawnFn: () => mockProc });
  await bridge.start();

  // Destroy stdin
  mockProc.stdin.destroy();

  await assert.rejects(
    async () => bridge.request('health'),
    (err) => err instanceof RAGBridgeError && (err.code === 'STDIN_CLOSED' || err.code === 'STDIN_WRITE_ERROR')
  );

  await bridge.stop();
});

test('config: non-existent python executable fails with SPAWN_ERROR', async () => {
  const bridge = new RAGBridge({
    pythonPath: 'C:\\nonexistent_dir_xyz\\nonexistent_python_binary.exe',
    startupTimeoutMs: 2000,
  });

  await assert.rejects(
    async () => bridge.start(),
    (err) => err instanceof RAGBridgeError && (err.code === 'SPAWN_ERROR' || err.code === 'STARTUP_TIMEOUT')
  );
  assert.equal(bridge.getState(), 'error');
});

// =========================================================================
// 5. Real End-to-End Integration Test with Python Bridge
// =========================================================================

test('integration: launches actual Python bridge process, verifies health, readiness, document lifecycle, and stops', async () => {
  // Use resolved Python on current system
  const pythonPath = resolvePythonExecutable({});
  const cwd = path.resolve(__dirname, '..');
  const tempDb = path.join(os.tmpdir(), `rag-real-bridge-test-${Date.now()}.db`);
  const tempDoc = path.join(os.tmpdir(), `rag-real-sample-${Date.now()}.txt`);
  fs.writeFileSync(tempDoc, 'Bigfoot RAG integrates hybrid keyword and semantic retrieval.\nIt preserves privacy by running local Qwen3.');

  const bridge = new RAGBridge({
    pythonPath,
    cwd,
    dbPath: tempDb,
    startupTimeoutMs: 12000,
  });

  try {
    await bridge.start();
    assert.equal(bridge.getState(), 'running');

    // 1. Health operation
    const healthRes = await bridge.health();
    assert.equal(healthRes.status, 'ok');
    assert.ok(healthRes.pid > 0);
    assert.ok(healthRes.uptime_seconds >= 0);

    // 2. Readiness operation
    const readyRes = await bridge.readiness({ qwen_status: 'ready', qwen_label: 'Qwen3-VL 4B' });
    assert.ok(readyRes.sqlite_fts5, 'sqlite_fts5 must be checked');
    assert.ok(readyRes.embedding_model, 'embedding_model must be checked');
    assert.ok(readyRes.overall, 'overall readiness must be returned');

    // 3. Document indexing lifecycle over bridge
    const indexRes = await bridge.request('index_document', { file_path: tempDoc });
    assert.ok(indexRes.document_id, 'Document ID must be returned');
    assert.equal(indexRes.status, 'indexed');

    // 4. List documents
    const listRes = await bridge.request('list_documents', {});
    assert.equal(listRes.count, 1);
    assert.equal(listRes.documents[0].file_name, path.basename(tempDoc));

    // 5. Hybrid search
    const searchRes = await bridge.request('search', { query: 'hybrid keyword', limit: 5 });
    assert.ok(searchRes.count >= 1);
    assert.match(searchRes.results[0].chunk_text, /Bigfoot RAG/);

    // 6. Prepare answer
    const prepRes = await bridge.request('prepare_answer', { query: 'What does Bigfoot RAG integrate?' });
    assert.equal(prepRes.can_answer, true);
    assert.ok(prepRes.sources.length >= 1);
    assert.ok(prepRes.user_prompt.includes('User Question'));

    // 7. Finalize answer
    const simulatedRawAnswer = `Bigfoot RAG integrates hybrid retrieval [${prepRes.sources[0].citation_id}]. It does not leak data [Source 999].`;
    const finalizeRes = await bridge.request('finalize_answer', {
      raw_answer: simulatedRawAnswer,
      sources: prepRes.sources,
    });
    assert.equal(finalizeRes.citation_count, 1);
    assert.deepEqual(finalizeRes.invalid_citations, ['Source 999']);
    assert.ok(!finalizeRes.answer.includes('[Source 999]'), 'Hallucinated citation must be removed');
    assert.ok(finalizeRes.answer.includes(`[${prepRes.sources[0].citation_id}]`));

    // 8. Delete document
    const delRes = await bridge.request('delete_document', { document_id: indexRes.document_id });
    assert.equal(delRes.deleted, true);

    // 9. Graceful shutdown
    await bridge.stop();
    assert.equal(bridge.getState(), 'stopped');
  } finally {
    try { await bridge.stop(); } catch {}
    try { if (fs.existsSync(tempDb)) fs.unlinkSync(tempDb); } catch {}
    try { if (fs.existsSync(tempDoc)) fs.unlinkSync(tempDoc); } catch {}
  }
});
