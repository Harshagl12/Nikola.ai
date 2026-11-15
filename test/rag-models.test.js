'use strict';

require('./electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const catalog = require('../src/main/local/catalog');
const llm = require('../src/main/llm');
const { getRAGReadiness, inspectEmbeddingAssets, VENDOR_EMBEDDING_DIR } = require('../src/main/rag/readiness');

test('catalog contains only generation models and excludes embedding models', () => {
  const modelIds = catalog.MODELS.map((m) => m.id);
  assert.deepEqual(modelIds, ['qwen3-vl-4b', 'qwen3-vl-8b', 'qwen3-vl-30b']);

  // Verify embedding model cannot be in local generation catalog
  assert.equal(catalog.modelById('all-MiniLM-L6-v2'), null);
  assert.equal(catalog.modelById('all-minilm-l6-v2'), null);
});

test('cloud and local chat provider selection preserves generation roles', () => {
  assert.ok(llm.PROVIDERS.local, 'local provider must exist');
  assert.ok(llm.PROVIDERS.anthropic, 'anthropic provider must exist');
  assert.ok(llm.PROVIDERS.openai, 'openai provider must exist');

  // Verify embedding model cannot be selected as a request/chat provider
  assert.equal(llm.PROVIDERS['all-MiniLM-L6-v2'], undefined);
  assert.equal(llm.PROVIDERS['embedding'], undefined);

  // Existing resolution preserves providers
  const fakeSettings = (provider, keys = {}, localModel = 'qwen3-vl-4b') => ({
    get: (k) => ({ provider, localModel })[k],
    secret: (k) => keys[k] || '',
  });

  assert.equal(llm.resolveProvider(fakeSettings('local'), { online: true }), 'local');
  assert.equal(llm.resolveProvider(fakeSettings('anthropic', { anthropicKey: 'sk-ant-test' }), { online: true }), 'anthropic');
});

test('inspectEmbeddingAssets correctly validates vendor assets', () => {
  const res = inspectEmbeddingAssets(VENDOR_EMBEDDING_DIR);
  assert.equal(res.status, 'ready');
  assert.equal(res.label, 'Ready');
  assert.match(res.message, /384d/);
});

test('inspectEmbeddingAssets detects missing directory', () => {
  const fakeDir = path.join(os.tmpdir(), `nonexistent-emb-${Date.now()}`);
  const res = inspectEmbeddingAssets(fakeDir);
  assert.equal(res.status, 'not_installed');
  assert.match(res.message, /not found/i);
});

test('inspectEmbeddingAssets detects missing model.onnx and tokenizer.json', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-emb-test-'));
  try {
    // Missing both
    let res = inspectEmbeddingAssets(tmpDir);
    assert.equal(res.status, 'missing');
    assert.match(res.message, /model\.onnx/);

    // Only model exists
    fs.writeFileSync(path.join(tmpDir, 'model.onnx'), Buffer.alloc(2048));
    res = inspectEmbeddingAssets(tmpDir);
    assert.equal(res.status, 'missing');
    assert.match(res.message, /tokenizer\.json/);

    // Corrupted model.onnx (< 1000 bytes)
    fs.writeFileSync(path.join(tmpDir, 'model.onnx'), Buffer.alloc(100));
    fs.writeFileSync(path.join(tmpDir, 'tokenizer.json'), Buffer.from('{}'));
    res = inspectEmbeddingAssets(tmpDir);
    assert.equal(res.status, 'invalid');
    assert.match(res.message, /corrupt or empty/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('getRAGReadiness correctly distinguishes retrieval readiness from generation readiness', async () => {
  // Case A: Qwen stopped -> Overall status must be degraded (retrieval ready, generation offline)
  const stoppedRuntime = { running: false };
  const stoppedLocal = { snapshot: () => ({ installed: 'qwen3-vl-4b' }) };
  const resStopped = await getRAGReadiness({ runtime: stoppedRuntime, local: stoppedLocal });

  assert.equal(resStopped.sqlite_fts5.status, 'ready');
  assert.equal(resStopped.embedding_model.status, 'ready');
  assert.equal(resStopped.embedding_model.dimensions, 384);
  assert.equal(resStopped.semantic_retrieval.status, 'ready');
  assert.equal(resStopped.rrf.status, 'ready');
  assert.equal(resStopped.qwen_generation.status, 'stopped');
  assert.equal(resStopped.retrieval_ready, true);
  assert.equal(resStopped.generation_ready, false);
  assert.equal(resStopped.overall.status, 'degraded');
  assert.match(resStopped.overall.message, /Qwen3 generation offline/i);

  // Case B: Qwen running -> Overall status must be ready
  const activeRuntime = { running: true };
  const activeLocal = { snapshot: () => ({ installed: 'qwen3-vl-4b' }) };
  const resActive = await getRAGReadiness({ runtime: activeRuntime, local: activeLocal });

  assert.equal(resActive.retrieval_ready, true);
  assert.equal(resActive.generation_ready, true);
  assert.equal(resActive.overall.status, 'ready');
  assert.match(resActive.overall.message, /fully operational/i);
});
