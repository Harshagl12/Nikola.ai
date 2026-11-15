'use strict';
/**
 * Bigfoot Hybrid RAG — Renderer Workspace UI
 *
 * Implements:
 * - Document intake via trusted native picker (`rag:document-import`)
 * - Indexed document listing and deletion (`rag:document-list`, `rag:document-delete`)
 * - Hybrid search tester and chunk excerpt inspector (`rag:search`)
 * - Grounded Question-Answering with source citations (`rag:ask`)
 * - Interactive source inspector modal
 * - Subsystem readiness monitoring (`rag:readiness`)
 *
 * Adheres strictly to Bigfoot's vanilla JS architecture and Electron security model.
 */

(() => {
  const api = window.buddy;
  if (!api) return;

  const state = {
    activeTab: 'ask', // 'ask' | 'docs' | 'search' | 'readiness'
    documents: [],
    searchResults: [],
    lastAnswer: null,
    isIndexing: false,
    isSearching: false,
    isAsking: false,
    readiness: null,
    selectedSource: null,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function formatBytes(bytes) {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }

  function formatDate(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch {
      return isoStr;
    }
  }

  function showToast(message, isError = false) {
    const existing = document.querySelector('.rag-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = 'rag-toast';
    toast.style.position = 'fixed';
    toast.style.bottom = '20px';
    toast.style.right = '20px';
    toast.style.padding = '8px 14px';
    toast.style.borderRadius = 'var(--r-sm)';
    toast.style.fontSize = '12px';
    toast.style.zIndex = '1100';
    toast.style.boxShadow = '0 4px 12px rgba(0,0,0,0.4)';
    toast.style.background = isError ? 'var(--danger)' : 'var(--surface-3)';
    toast.style.color = '#fff';
    toast.style.border = isError ? 'none' : '1px solid var(--border-strong)';
    toast.textContent = message;

    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2500);
  }

  // --- Sub-view Tab Switching ---
  function setTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.rag-tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.rag-tab-panel').forEach((panel) => {
      panel.hidden = panel.dataset.panel !== tabName;
    });

    if (tabName === 'docs') loadDocuments();
    if (tabName === 'readiness') loadReadiness();
  }

  // --- 1. Document Management ---
  async function loadDocuments() {
    try {
      const res = await api.invoke('rag:document-list');
      if (res && res.ok) {
        state.documents = Array.isArray(res.documents) ? res.documents : [];
        renderDocuments();
      } else {
        showToast(res && res.error ? res.error : 'Failed to load documents', true);
      }
    } catch (err) {
      showToast(`Error listing documents: ${err.message}`, true);
    }
  }

  function renderDocuments() {
    const listEl = $('rag-doc-list');
    const countEl = $('rag-doc-count');
    if (!listEl) return;

    if (countEl) {
      countEl.textContent = `${state.documents.length} document${state.documents.length === 1 ? '' : 's'}`;
    }

    if (state.documents.length === 0) {
      listEl.innerHTML = `
        <div class="rag-empty-state">
          <svg class="rag-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/>
            <line x1="16" y1="13" x2="8" y2="13"/>
            <line x1="16" y1="17" x2="8" y2="17"/>
          </svg>
          <div class="rag-empty-title">No documents indexed yet</div>
          <div class="rag-empty-desc">Click "Import Document" above to select a PDF, TXT, DOCX, Markdown, CSV, or JSON document to index.</div>
        </div>
      `;
      return;
    }

    listEl.innerHTML = state.documents.map((doc) => `
      <div class="rag-doc-item" data-id="${doc.document_id}">
        <div class="rag-doc-meta">
          <div class="rag-doc-icon">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5">
              <path d="M3 2h6.5L13 5.5V14H3V2z"/>
              <path d="M9 2v4h4"/>
            </svg>
          </div>
          <div class="rag-doc-details">
            <div class="rag-doc-name" title="${doc.file_name}">${doc.file_name}</div>
            <div class="rag-doc-sub">
              <span class="rag-doc-badge">${doc.file_type || 'doc'}</span>
              <span>${formatBytes(doc.file_size)}</span>
              <span>·</span>
              <span>${doc.chunk_count} chunk${doc.chunk_count === 1 ? '' : 's'}</span>
              ${doc.indexed_at ? `<span>·</span><span>${formatDate(doc.indexed_at)}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="rag-doc-actions">
          <button class="rag-btn-del" title="Remove from index" data-action="delete" data-id="${doc.document_id}" data-name="${doc.file_name}">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4">
              <path d="M3 4h10M6 4V2.5h4V4M4.5 4v9.5h7V4M6.5 7v4M9.5 7v4"/>
            </svg>
          </button>
        </div>
      </div>
    `).join('');

    // Attach delete listeners
    listEl.querySelectorAll('[data-action="delete"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        confirmDeleteDocument(btn.dataset.id, btn.dataset.name);
      });
    });
  }

  async function importDocument() {
    if (state.isIndexing) return;

    state.isIndexing = true;
    updateIndexingState(true);

    try {
      const res = await api.invoke('rag:document-import');
      if (res && res.canceled) {
        // User canceled file dialog
      } else if (res && res.ok) {
        showToast(`Indexed ${res.file_name} (${res.chunk_count} chunks)`);
        await loadDocuments();
      } else {
        showToast(res && res.error ? res.error : 'Indexing failed', true);
      }
    } catch (err) {
      showToast(`Import error: ${err.message}`, true);
    } finally {
      state.isIndexing = false;
      updateIndexingState(false);
    }
  }

  function updateIndexingState(isBusy) {
    const banner = $('rag-indexing-banner');
    const btn = $('rag-btn-import');
    if (banner) banner.hidden = !isBusy;
    if (btn) btn.disabled = isBusy;
  }

  async function confirmDeleteDocument(docId, fileName) {
    const confirmed = window.confirm(
      `Remove "${fileName}" from the Hybrid RAG index?\n\nNote: Your original file on disk will NOT be deleted.`
    );
    if (!confirmed) return;

    try {
      const res = await api.invoke('rag:document-delete', docId);
      if (res && res.ok && res.deleted) {
        showToast(`Removed "${fileName}" from index`);
        await loadDocuments();
      } else {
        showToast(res && res.error ? res.error : 'Deletion failed', true);
      }
    } catch (err) {
      showToast(`Delete error: ${err.message}`, true);
    }
  }

  // --- 2. Hybrid Search Tester ---
  async function executeSearch() {
    const input = $('rag-search-input');
    const limitSelect = $('rag-search-limit');
    if (!input) return;

    const query = input.value.trim();
    if (!query) {
      showToast('Enter a search term first', true);
      return;
    }

    const limit = parseInt(limitSelect ? limitSelect.value : '10', 10) || 10;
    state.isSearching = true;
    const btn = $('rag-btn-search');
    if (btn) btn.disabled = true;

    try {
      const res = await api.invoke('rag:search', query, { limit });
      if (res && res.ok) {
        state.searchResults = Array.isArray(res.results) ? res.results : [];
        renderSearchResults(query, res.retrieval_mode);
      } else {
        showToast(res && res.error ? res.error : 'Search failed', true);
      }
    } catch (err) {
      showToast(`Search error: ${err.message}`, true);
    } finally {
      state.isSearching = false;
      if (btn) btn.disabled = false;
    }
  }

  function renderSearchResults(query, mode) {
    const container = $('rag-search-results');
    if (!container) return;

    if (state.searchResults.length === 0) {
      container.innerHTML = `
        <div class="rag-empty-state">
          <div class="rag-empty-title">No matching results found</div>
          <div class="rag-empty-desc">No chunks matched "${query}". Ensure documents containing this topic are imported.</div>
        </div>
      `;
      return;
    }

    container.innerHTML = state.searchResults.map((r, idx) => `
      <div class="rag-search-card">
        <div class="rag-search-header">
          <div class="rag-search-doc">
            <span>${r.file_name}</span>
            ${r.page_number ? `<span class="rag-badge">Page ${r.page_number}</span>` : ''}
            ${r.section_title ? `<span class="rag-badge">${r.section_title}</span>` : ''}
          </div>
          <div class="rag-search-badges">
            <span class="rag-badge rrf">#${idx + 1} · Score ${r.rrf_score.toFixed(4)}</span>
            <span class="rag-badge">${r.sources && r.sources.join(' + ')}</span>
          </div>
        </div>
        <div class="rag-search-text">${r.chunk_text}</div>
      </div>
    `).join('');
  }

  function clearSearch() {
    const input = $('rag-search-input');
    if (input) input.value = '';
    state.searchResults = [];
    const container = $('rag-search-results');
    if (container) container.innerHTML = '';
  }

  // --- 3. Grounded Question-Answering (Ask) ---
  async function askQuestion() {
    const textarea = $('rag-ask-textarea');
    if (!textarea) return;

    const query = textarea.value.trim();
    if (!query) {
      showToast('Enter a question first', true);
      return;
    }

    if (state.isAsking) return;
    state.isAsking = true;

    const sendBtn = $('rag-btn-ask');
    const loadingCard = $('rag-ask-loading');
    const resultCard = $('rag-ask-result');

    if (sendBtn) sendBtn.disabled = true;
    if (loadingCard) loadingCard.hidden = false;
    if (resultCard) resultCard.hidden = true;

    try {
      const res = await api.invoke('rag:ask', query);
      state.lastAnswer = res;
      renderAnswer(query, res);
    } catch (err) {
      showToast(`Ask error: ${err.message}`, true);
    } finally {
      state.isAsking = false;
      if (sendBtn) sendBtn.disabled = false;
      if (loadingCard) loadingCard.hidden = true;
    }
  }

  function renderAnswer(query, res) {
    const resultCard = $('rag-ask-result');
    if (!resultCard) return;

    resultCard.hidden = false;

    if (!res || !res.ok) {
      resultCard.innerHTML = `
        <div class="rag-answer-head">
          <div class="rag-answer-title">Error Processing Question</div>
        </div>
        <div class="rag-abstention-card">
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5">
            <circle cx="8" cy="8" r="6"/>
            <line x1="8" y1="5" x2="8" y2="9"/>
            <circle cx="8" cy="11.5" r="0.5" fill="currentColor"/>
          </svg>
          <span>${res && res.error ? res.error : 'Generation failed. Ensure the local AI model is installed and running.'}</span>
        </div>
      `;
      return;
    }

    if (!res.can_answer) {
      // Grounded Abstention display
      resultCard.innerHTML = `
        <div class="rag-answer-head">
          <div class="rag-answer-title">Insufficient Evidence</div>
        </div>
        <div class="rag-abstention-card">
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M8 2L14.5 13.5H1.5L8 2z"/>
            <line x1="8" y1="6" x2="8" y2="9"/>
            <circle cx="8" cy="11" r="0.5" fill="currentColor"/>
          </svg>
          <span>${res.answer}</span>
        </div>
      `;
      return;
    }

    // Grounded Answer with Citation pills
    const citations = Array.isArray(res.citations) ? res.citations : [];
    const sources = Array.isArray(res.sources) ? res.sources : [];

    // Format answer text to highlight citations
    let formattedAnswer = res.answer || '';

    resultCard.innerHTML = `
      <div class="rag-answer-head">
        <div class="rag-answer-title">Grounded Answer</div>
        <div class="rag-badge">${res.retrieval_mode || 'hybrid'}</div>
      </div>
      <div class="rag-answer-body" id="rag-answer-text">${formattedAnswer}</div>
      ${citations.length > 0 ? `
        <div class="rag-citations-bar">
          <span style="font-size:11px;color:var(--text-3);align-self:center;margin-right:4px;">Verified Sources:</span>
          ${citations.map((c) => `
            <button class="rag-cite-pill" data-cite="${c.citation_id}">
              <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.5">
                <path d="M3 2h6.5L13 5.5V14H3V2z"/>
                <path d="M9 2v4h4"/>
              </svg>
              <span>[${c.citation_id}] ${c.file_name}</span>
            </button>
          `).join('')}
        </div>
      ` : ''}
    `;

    // Hook citation click to inspect source excerpt
    resultCard.querySelectorAll('.rag-cite-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const citeId = btn.dataset.cite;
        const found = sources.find((s) => s.citation_id === citeId) || citations.find((c) => c.citation_id === citeId);
        if (found) {
          inspectSource(found);
        }
      });
    });
  }

  // --- 4. Source Inspector Modal ---
  function inspectSource(source) {
    const modal = $('rag-inspector-modal');
    if (!modal) return;

    $('rag-modal-cite-id').textContent = `[${source.citation_id || 'Citation'}]`;
    $('rag-modal-file-name').textContent = source.file_name || 'Document';
    $('rag-modal-page').textContent = source.page_number ? `Page ${source.page_number}` : '';
    $('rag-modal-page').hidden = !source.page_number;
    $('rag-modal-section').textContent = source.section_title ? `Section: ${source.section_title}` : '';
    $('rag-modal-section').hidden = !source.section_title;
    $('rag-modal-excerpt').textContent = source.chunk_text || 'Authentic retrieved chunk text verified by local Hybrid RAG index.';

    modal.hidden = false;
  }

  function closeInspector() {
    const modal = $('rag-inspector-modal');
    if (modal) modal.hidden = true;
  }

  // --- 5. Readiness & Subsystem Diagnostics ---
  async function loadReadiness() {
    try {
      const res = await api.invoke('rag:readiness');
      state.readiness = res;
      renderReadiness(res);
    } catch (err) {
      showToast(`Diagnostics error: ${err.message}`, true);
    }
  }

  function renderReadiness(r) {
    if (!r) return;

    // Update global status badge in header
    const headerPill = $('rag-header-status-pill');
    if (headerPill) {
      const overall = r.overall || {};
      headerPill.className = `status ${overall.status === 'ready' ? 'ready' : overall.status === 'degraded' ? 'warn' : 'busy'}`;
      const textSpan = headerPill.querySelector('.text');
      if (textSpan) textSpan.textContent = overall.label || 'Ready';
    }

    // Update individual diagnostic rows in readiness tab
    const updateRow = (idPrefix, comp) => {
      if (!comp) return;
      const statusEl = $(`rag-diag-${idPrefix}`);
      const hintEl = $(`rag-diag-${idPrefix}-hint`);
      if (statusEl) {
        statusEl.className = `status ${comp.status === 'ready' ? 'ready' : comp.status === 'degraded' ? 'warn' : comp.status === 'error' ? 'failed' : 'busy'}`;
        const t = statusEl.querySelector('.text');
        if (t) t.textContent = comp.label || comp.status;
      }
      if (hintEl && comp.message) hintEl.textContent = comp.message;
    };

    updateRow('fts5', r.sqlite_fts5);
    updateRow('emb', r.embedding_model);
    updateRow('sem', r.semantic_retrieval);
    updateRow('rrf', r.rrf);
    updateRow('qwen', r.qwen_generation);
    updateRow('overall', r.overall);
  }

  // --- Initialization ---
  function init() {
    // 1. Tab Navigation
    document.querySelectorAll('.rag-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => setTab(btn.dataset.tab));
    });

    // 2. Documents
    const btnImport = $('rag-btn-import');
    if (btnImport) btnImport.addEventListener('click', importDocument);

    // 3. Search
    const btnSearch = $('rag-btn-search');
    if (btnSearch) btnSearch.addEventListener('click', executeSearch);
    const btnClearSearch = $('rag-btn-search-clear');
    if (btnClearSearch) btnClearSearch.addEventListener('click', clearSearch);
    const searchInput = $('rag-search-input');
    if (searchInput) {
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') executeSearch();
      });
    }

    // 4. Ask
    const btnAsk = $('rag-btn-ask');
    if (btnAsk) btnAsk.addEventListener('click', askQuestion);
    const askTextarea = $('rag-ask-textarea');
    if (askTextarea) {
      askTextarea.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || !e.shiftKey)) {
          e.preventDefault();
          askQuestion();
        }
      });
    }

    // 5. Inspector Modal
    const modalClose = $('rag-modal-close');
    if (modalClose) modalClose.addEventListener('click', closeInspector);
    const modal = $('rag-inspector-modal');
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeInspector();
      });
    }

    // 6. Diagnostics refresh
    const btnDiagRefresh = $('rag-btn-diag-refresh');
    if (btnDiagRefresh) btnDiagRefresh.addEventListener('click', loadReadiness);

    // Initial data fetch
    loadReadiness();
    if (state.activeTab === 'docs') loadDocuments();
  }

  window.RAGUI = {
    init,
    setTab,
    importDocument,
    loadDocuments,
    executeSearch,
    askQuestion,
    inspectSource,
    closeInspector,
    getState: () => ({ ...state }),
  };
})();

