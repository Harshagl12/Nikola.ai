'use strict';

require('./electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// =========================================================================
// 1. Static Markup & Navigation Architecture Tests
// =========================================================================

test('UI architecture: app.html contains Knowledge Base navigation and stylesheet link', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '../src/renderer/app.html'), 'utf8');

  // Stylesheet
  assert.ok(html.includes('<link rel="stylesheet" href="rag.css">'), 'rag.css must be linked in head');

  // Sidebar navigation button
  assert.ok(html.includes('data-section="rag"'), 'data-section="rag" button must exist in sidebar');
  assert.ok(html.includes('Knowledge Base'), 'Knowledge Base label must exist');

  // Pane container
  assert.ok(html.includes('data-pane="rag"'), 'data-pane="rag" section must exist in content pane');

  // Tabs
  assert.ok(html.includes('id="rag-tab-ask"'), 'Ask tab must exist');
  assert.ok(html.includes('id="rag-tab-docs"'), 'Documents tab must exist');
  assert.ok(html.includes('id="rag-tab-search"'), 'Search tab must exist');
  assert.ok(html.includes('id="rag-tab-readiness"'), 'Readiness tab must exist');

  // Core containers
  assert.ok(html.includes('id="rag-doc-list"'), 'Document list container must exist');
  assert.ok(html.includes('id="rag-btn-import"'), 'Import document button must exist');
  assert.ok(html.includes('id="rag-search-input"'), 'Search input must exist');
  assert.ok(html.includes('id="rag-ask-textarea"'), 'Ask textarea must exist');
  assert.ok(html.includes('id="rag-inspector-modal"'), 'Source inspector modal must exist');

  // Script include
  assert.ok(html.includes('<script src="rag.js"></script>'), 'rag.js must be loaded at end of body');
});

test('UI architecture: app.js registers rag title and lifecycle hook', () => {
  const appJs = fs.readFileSync(path.resolve(__dirname, '../src/renderer/app.js'), 'utf8');

  assert.ok(appJs.includes("rag: 'Knowledge Base'"), "app.js TITLES must map 'rag' to 'Knowledge Base'");
  assert.ok(appJs.includes("section === 'rag'"), "app.js fill class toggle must include 'rag'");
  assert.ok(appJs.includes('window.RAGUI.init()'), "app.js must call window.RAGUI.init() when rag section shown");
});

test('UI architecture: rag.css adheres to design system tokens', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../src/renderer/rag.css'), 'utf8');

  assert.ok(css.includes('.rag-pane'), '.rag-pane class must be defined');
  assert.ok(css.includes('#0891b2') || css.includes('#38bdf8'), 'Cyan accent must be used for buttons/highlights');
  assert.ok(!css.includes('#a855f7'), 'Neon purple must not be introduced');
  assert.ok(css.includes('--surface-1'), 'CSS variables from Bigfoot theme must be referenced');
});

// =========================================================================
// 2. DOM & Functional Tests for rag.js
// =========================================================================

/**
 * Creates a lightweight DOM environment for rag.js testing.
 */
function createDOMEnvironment(mockApi) {
  const elements = new Map();
  const listeners = new Map();

  function makeElement(tag, id = '') {
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: '',
      classList: {
        _classes: new Set(),
        add(c) { el.classList._classes.add(c); },
        remove(c) { el.classList._classes.delete(c); },
        toggle(c, force) {
          if (force !== undefined) {
            if (force) el.classList._classes.add(c);
            else el.classList._classes.delete(c);
          } else {
            if (el.classList._classes.has(c)) el.classList._classes.delete(c);
            else el.classList._classes.add(c);
          }
        },
        contains(c) { return el.classList._classes.has(c); },
      },
      dataset: {},
      style: {},
      hidden: false,
      disabled: false,
      value: '',
      innerHTML: '',
      textContent: '',
      children: [],
      appendChild(child) { el.children.push(child); return child; },
      remove() {},
      querySelectorAll(selector) {
        // Simple class/attribute matchers for test purposes
        const results = [];
        if (selector.startsWith('.')) {
          const cls = selector.slice(1);
          for (const item of elements.values()) {
            if (item.classList.contains(cls)) results.push(item);
          }
        }
        return results;
      },
      querySelector(selector) {
        return el.querySelectorAll(selector)[0] || null;
      },
      addEventListener(event, fn) {
        if (!listeners.has(el)) listeners.set(el, new Map());
        if (!listeners.get(el).has(event)) listeners.get(el).set(event, []);
        listeners.get(el).get(event).push(fn);
      },
      removeEventListener(event, fn) {
        if (listeners.has(el) && listeners.get(el).has(event)) {
          const list = listeners.get(el).get(event).filter((f) => f !== fn);
          listeners.get(el).set(event, list);
        }
      },
      trigger(event, eventObj = {}) {
        if (listeners.has(el) && listeners.get(el).has(event)) {
          for (const fn of listeners.get(el).get(event)) {
            fn(eventObj);
          }
        }
      },
    };
    if (id) elements.set(id, el);
    return el;
  }

  // Prepopulate standard RAG elements
  const ids = [
    'rag-header-status-pill', 'rag-doc-list', 'rag-doc-count', 'rag-btn-import',
    'rag-indexing-banner', 'rag-search-input', 'rag-search-limit', 'rag-btn-search',
    'rag-btn-search-clear', 'rag-search-results', 'rag-ask-textarea', 'rag-btn-ask',
    'rag-ask-loading', 'rag-ask-result', 'rag-inspector-modal', 'rag-modal-cite-id',
    'rag-modal-file-name', 'rag-modal-page', 'rag-modal-section', 'rag-modal-excerpt',
    'rag-modal-close', 'rag-btn-diag-refresh', 'rag-diag-fts5', 'rag-diag-fts5-hint',
    'rag-diag-emb', 'rag-diag-emb-hint', 'rag-diag-sem', 'rag-diag-sem-hint',
    'rag-diag-rrf', 'rag-diag-rrf-hint', 'rag-diag-qwen', 'rag-diag-qwen-hint',
    'rag-diag-overall', 'rag-diag-overall-hint',
  ];

  for (const id of ids) {
    makeElement('div', id);
  }

  const documentMock = {
    getElementById(id) {
      if (!elements.has(id)) makeElement('div', id);
      return elements.get(id);
    },
    querySelectorAll(selector) {
      const results = [];
      if (selector === '.rag-tab-btn' || selector === '.rag-tab-panel') {
        return results;
      }
      return results;
    },
    querySelector() { return null; },
    createElement(tag) { return makeElement(tag); },
    body: makeElement('body'),
  };

  const windowMock = {
    buddy: mockApi,
    document: documentMock,
    confirm: () => true,
    setTimeout,
    clearTimeout,
  };

  const context = vm.createContext({
    window: windowMock,
    document: documentMock,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    parseInt,
    parseFloat,
    Array,
    Set,
    Map,
    String,
    Number,
    Boolean,
    JSON,
  });

  const ragJsSrc = fs.readFileSync(path.resolve(__dirname, '../src/renderer/rag.js'), 'utf8');
  vm.runInContext(ragJsSrc, context);

  return {
    window: windowMock,
    elements,
    RAGUI: windowMock.RAGUI,
  };
}

test('functional: RAGUI initializes cleanly and handles document listing', async () => {
  const mockApi = {
    invoke: async (channel) => {
      if (channel === 'rag:readiness') {
        return {
          overall: { status: 'ready', label: 'Ready' },
          sqlite_fts5: { status: 'ready', label: 'Ready' },
          embedding_model: { status: 'ready', label: 'Ready' },
          semantic_retrieval: { status: 'ready', label: 'Ready' },
          rrf: { status: 'ready', label: 'Ready' },
          qwen_generation: { status: 'ready', label: 'Ready' },
        };
      }
      if (channel === 'rag:document-list') {
        return {
          ok: true,
          documents: [
            {
              document_id: 'doc-123',
              file_name: 'test-doc.pdf',
              file_type: '.pdf',
              file_size: 2048,
              chunk_count: 8,
              indexed_at: '2026-10-31T12:00:00Z',
            },
          ],
          count: 1,
        };
      }
      return null;
    },
  };

  const { RAGUI, elements } = createDOMEnvironment(mockApi);
  assert.ok(RAGUI, 'RAGUI must be exposed on window');

  RAGUI.init();
  await RAGUI.loadDocuments();

  const state = RAGUI.getState();
  assert.equal(state.documents.length, 1);
  assert.equal(state.documents[0].file_name, 'test-doc.pdf');

  const listEl = elements.get('rag-doc-list');
  assert.ok(listEl.innerHTML.includes('test-doc.pdf'));
  assert.ok(listEl.innerHTML.includes('8 chunks'));
});

test('functional: document import triggers dialog, updates state, and refreshes list', async () => {
  let importCalled = false;
  let listCalled = 0;

  const mockApi = {
    invoke: async (channel) => {
      if (channel === 'rag:document-import') {
        importCalled = true;
        return { ok: true, file_name: 'imported.docx', chunk_count: 12 };
      }
      if (channel === 'rag:document-list') {
        listCalled++;
        return { ok: true, documents: [{ document_id: 'doc-new', file_name: 'imported.docx', file_size: 1000, chunk_count: 12 }] };
      }
      if (channel === 'rag:readiness') return { overall: { status: 'ready' } };
    },
  };

  const { RAGUI } = createDOMEnvironment(mockApi);
  RAGUI.init();

  await RAGUI.importDocument();

  assert.equal(importCalled, true, 'rag:document-import must be invoked');
  assert.ok(listCalled >= 1, 'Document list must be refreshed after import');
  assert.equal(RAGUI.getState().documents.length, 1);
  assert.equal(RAGUI.getState().documents[0].file_name, 'imported.docx');
});

test('functional: hybrid search validates query, executes search, and renders results', async () => {
  let searchPayload = null;

  const mockApi = {
    invoke: async (channel, query, opts) => {
      if (channel === 'rag:search') {
        searchPayload = { query, opts };
        return {
          ok: true,
          results: [
            {
              chunk_id: 'chk-1',
              file_name: 'architecture.pdf',
              page_number: 5,
              section_title: 'Hybrid Pipeline',
              chunk_text: 'The hybrid pipeline fuses BM25 keyword rankings with dense semantic embeddings.',
              rrf_score: 0.033,
              sources: ['keyword', 'semantic'],
            },
          ],
        };
      }
      if (channel === 'rag:readiness') return { overall: { status: 'ready' } };
      if (channel === 'rag:document-list') return { ok: true, documents: [] };
    },
  };

  const { RAGUI, elements } = createDOMEnvironment(mockApi);
  RAGUI.init();

  // Test empty query
  elements.get('rag-search-input').value = '   ';
  await RAGUI.executeSearch();
  assert.equal(searchPayload, null, 'Empty search query must not invoke search');

  // Test populated query
  elements.get('rag-search-input').value = 'hybrid pipeline';
  elements.get('rag-search-limit').value = '5';
  await RAGUI.executeSearch();

  assert.equal(searchPayload.query, 'hybrid pipeline');
  assert.equal(searchPayload.opts.limit, 5);

  const resultsEl = elements.get('rag-search-results');
  assert.ok(resultsEl.innerHTML.includes('architecture.pdf'));
  assert.ok(resultsEl.innerHTML.includes('Page 5'));
  assert.ok(resultsEl.innerHTML.includes('Hybrid Pipeline'));
  assert.ok(resultsEl.innerHTML.includes('dense semantic embeddings'));
});

test('functional: askQuestion handles grounded answer and source inspection', async () => {
  const mockApi = {
    invoke: async (channel, query) => {
      if (channel === 'rag:ask') {
        return {
          ok: true,
          can_answer: true,
          answer: 'Bigfoot RAG utilizes local embeddings [Source 1].',
          citations: [{ citation_id: 'Source 1', file_name: 'manual.pdf' }],
          sources: [
            {
              citation_id: 'Source 1',
              file_name: 'manual.pdf',
              page_number: 14,
              section_title: 'Configuration',
              chunk_text: 'The local embedding engine operates completely offline using ONNX Runtime.',
            },
          ],
        };
      }
      if (channel === 'rag:readiness') return { overall: { status: 'ready' } };
      if (channel === 'rag:document-list') return { ok: true, documents: [] };
    },
  };

  const { RAGUI, elements } = createDOMEnvironment(mockApi);
  RAGUI.init();

  elements.get('rag-ask-textarea').value = 'How does embedding work?';
  await RAGUI.askQuestion();

  const resultEl = elements.get('rag-ask-result');
  assert.equal(resultEl.hidden, false);
  assert.ok(resultEl.innerHTML.includes('Bigfoot RAG utilizes local embeddings'));
  assert.ok(resultEl.innerHTML.includes('[Source 1] manual.pdf'));

  // Test source inspector
  const source = RAGUI.getState().lastAnswer.sources[0];
  RAGUI.inspectSource(source);

  const modalEl = elements.get('rag-inspector-modal');
  assert.equal(modalEl.hidden, false, 'Inspector modal must be visible');
  assert.equal(elements.get('rag-modal-cite-id').textContent, '[Source 1]');
  assert.equal(elements.get('rag-modal-file-name').textContent, 'manual.pdf');
  assert.equal(elements.get('rag-modal-page').textContent, 'Page 14');
  assert.ok(elements.get('rag-modal-excerpt').textContent.includes('completely offline using ONNX Runtime'));

  // Close inspector
  RAGUI.closeInspector();
  assert.equal(modalEl.hidden, true, 'Inspector modal must be hidden after close');
});

test('functional: askQuestion renders abstention banner on insufficient evidence', async () => {
  const mockApi = {
    invoke: async (channel) => {
      if (channel === 'rag:ask') {
        return {
          ok: true,
          can_answer: false,
          answer: 'I could not find sufficient information in the indexed documents to answer this confidently.',
          citations: [],
          sources: [],
        };
      }
      if (channel === 'rag:readiness') return { overall: { status: 'ready' } };
      if (channel === 'rag:document-list') return { ok: true, documents: [] };
    },
  };

  const { RAGUI, elements } = createDOMEnvironment(mockApi);
  RAGUI.init();

  elements.get('rag-ask-textarea').value = 'What is the flight speed of an unladen swallow?';
  await RAGUI.askQuestion();

  const resultEl = elements.get('rag-ask-result');
  assert.ok(resultEl.innerHTML.includes('Insufficient Evidence'));
  assert.ok(resultEl.innerHTML.includes('could not find sufficient information'));
});

test('functional: graceful failure when preload API is unavailable', () => {
  // If window.buddy is missing, rag.js must return safely without crashing
  const context = vm.createContext({
    window: {},
    document: { getElementById: () => null },
  });
  const ragJsSrc = fs.readFileSync(path.resolve(__dirname, '../src/renderer/rag.js'), 'utf8');
  assert.doesNotThrow(() => vm.runInContext(ragJsSrc, context));
});
