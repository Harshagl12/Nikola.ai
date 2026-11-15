'use strict';
// Auto Vault UI: Record management, category navigation, clipboard copy, and drag-and-drop.

(() => {
  const api = window.buddy;
  if (!api) return;

  const DATA_TYPES = [
    { id: 'text', label: 'Text' },
    { id: 'password', label: 'Password' },
    { id: 'email', label: 'Email' },
    { id: 'phone', label: 'Phone' },
    { id: 'url', label: 'URL / Link' },
    { id: 'address', label: 'Address' },
    { id: 'date', label: 'Date' },
    { id: 'number', label: 'Number' },
    { id: 'ssn', label: 'SSN' },
    { id: 'id_number', label: 'ID Number' },
    { id: 'note', label: 'Note' },
    { id: 'multiline', label: 'Multi-line Text' }
  ];

  let state = {
    records: [],
    categories: [],
    selectedCategory: '',
    currentTab: 'all', // 'all' | 'pinned' | 'recent'
    searchQuery: '',
    selectedRecordId: null,
    currentRecord: null,
    revealedFields: new Set(), // set of fieldIds currently revealed
    mode: 'empty', // 'empty' | 'view' | 'form'
    editingRecordId: null,
    formFields: [] // temporary fields when in form mode
  };

  function $(id) {
    return document.getElementById(id);
  }

  function showToast(message, isError = false) {
    const existing = document.querySelector('.vault-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = 'vault-toast';
    if (isError) {
      toast.style.background = 'var(--danger)';
      toast.style.color = '#fff';
    }
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 2500);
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
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    } catch {
      return isoStr;
    }
  }

  async function loadCategories() {
    try {
      state.categories = await api.invoke('vault:categories-list');
      renderCategoriesBar();
    } catch (err) {
      console.error('[Vault] Failed to load categories:', err);
    }
  }

  async function loadRecords() {
    try {
      const opts = {
        category: state.selectedCategory || undefined,
        query: state.searchQuery || undefined,
        pinnedOnly: state.currentTab === 'pinned',
        recentlyAccessed: state.currentTab === 'recent'
      };
      state.records = await api.invoke('vault:records-list', opts);
      renderRecordsList();

      // If the currently selected record is in the list, keep it selected. Otherwise select nothing or first.
      if (state.selectedRecordId) {
        const found = state.records.some((r) => r.id === state.selectedRecordId);
        if (!found && state.mode === 'view') {
          state.selectedRecordId = null;
          state.currentRecord = null;
          state.mode = 'empty';
          renderDetails();
        }
      }
    } catch (err) {
      console.error('[Vault] Failed to load records:', err);
    }
  }

  function renderCategoriesBar() {
    const container = $('vault-categories');
    if (!container) return;
    container.innerHTML = '';

    // "All" chip
    const allChip = document.createElement('button');
    allChip.className = `vault-cat-chip ${!state.selectedCategory ? 'active' : ''}`;
    allChip.textContent = 'All Categories';
    allChip.addEventListener('click', () => {
      state.selectedCategory = '';
      renderCategoriesBar();
      loadRecords();
    });
    container.appendChild(allChip);

    // Categories
    for (const cat of state.categories) {
      const chip = document.createElement('button');
      chip.className = `vault-cat-chip ${state.selectedCategory === cat.id ? 'active' : ''}`;
      chip.textContent = cat.name;
      chip.dataset.categoryId = cat.id;

      // Allow dragging records over category chips to reassign category
      chip.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        chip.classList.add('drag-target-over');
      });
      chip.addEventListener('dragleave', () => {
        chip.classList.remove('drag-target-over');
      });
      chip.addEventListener('drop', async (e) => {
        e.preventDefault();
        chip.classList.remove('drag-target-over');
        const recordId = e.dataTransfer.getData('application/x-vault-record');
        if (recordId) {
          try {
            await api.invoke('vault:record-move', recordId, cat.id);
            showToast(`Moved record to ${cat.name}`);
            await loadRecords();
            if (state.selectedRecordId === recordId) {
              await openRecord(recordId);
            }
          } catch (err) {
            showToast(err.message || 'Failed to move record', true);
          }
        }
      });

      chip.addEventListener('click', () => {
        state.selectedCategory = cat.id;
        renderCategoriesBar();
        loadRecords();
      });
      container.appendChild(chip);
    }

    // Add category button
    const addBtn = document.createElement('button');
    addBtn.className = 'vault-cat-add';
    addBtn.id = 'vault-btn-add-cat';
    addBtn.title = 'Add custom category';
    addBtn.textContent = '+ Category';
    addBtn.addEventListener('click', onAddCategory);
    container.appendChild(addBtn);
  }

  async function onAddCategory() {
    const name = window.prompt('Enter new category name:');
    if (!name || !name.trim()) return;
    try {
      const cat = await api.invoke('vault:category-save', { name: name.trim() });
      showToast(`Category "${cat.name}" created`);
      await loadCategories();
      state.selectedCategory = cat.id;
      renderCategoriesBar();
      await loadRecords();
    } catch (err) {
      showToast(err.message || 'Failed to create category', true);
    }
  }

  function renderRecordsList() {
    const list = $('vault-records-list');
    if (!list) return;
    list.innerHTML = '';

    if (state.records.length === 0) {
      const emptyMsg = document.createElement('div');
      emptyMsg.className = 'caption';
      emptyMsg.style.padding = '20px 8px';
      emptyMsg.style.textAlign = 'center';
      emptyMsg.textContent = state.searchQuery ? 'No matching records found' : 'No records yet';
      list.appendChild(emptyMsg);
      return;
    }

    for (const record of state.records) {
      const card = document.createElement('div');
      card.className = `vault-card ${state.selectedRecordId === record.id ? 'active' : ''}`;
      card.draggable = true;
      card.title = 'Click to open. Drag onto a category chip to move, or drag out into external text apps.';

      card.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('application/x-vault-record', record.id);
        let exportText = `${record.title}`;
        if (record.description) exportText += `\n${record.description}`;
        if (Array.isArray(record.fields)) {
          for (const f of record.fields) {
            exportText += `\n${f.label || f.name}: ${f.isMasked ? '••••••••' : (f.value || '')}`;
          }
        }
        e.dataTransfer.setData('text/plain', exportText);
        e.dataTransfer.effectAllowed = 'copyMove';
      });

      const head = document.createElement('div');
      head.className = 'vault-card-head';

      const title = document.createElement('div');
      title.className = 'vault-card-title';
      title.textContent = record.title;

      const pinBtn = document.createElement('button');
      pinBtn.className = `vault-pin-btn ${record.pinned ? 'pinned' : ''}`;
      pinBtn.title = record.pinned ? 'Unpin record' : 'Pin record';
      pinBtn.innerHTML = `<svg viewBox="0 0 16 16" width="13" height="13" fill="${record.pinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.5"><polygon points="8,1.5 10,6 15,6.5 11.5,10 12.5,15 8,12.5 3.5,15 4.5,10 1,6.5 6,6"/></svg>`;
      pinBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          await api.invoke('vault:record-pin', record.id, !record.pinned);
          await loadRecords();
        } catch (err) {
          showToast(err.message || 'Failed to update pin', true);
        }
      });

      head.appendChild(title);
      head.appendChild(pinBtn);
      card.appendChild(head);

      const foot = document.createElement('div');
      foot.className = 'vault-card-foot';

      const catObj = state.categories.find((c) => c.id === record.category);
      const catLabel = document.createElement('span');
      catLabel.className = 'vault-card-category';
      catLabel.textContent = catObj ? catObj.name : record.category;

      const dateSpan = document.createElement('span');
      dateSpan.textContent = formatDate(record.updatedAt || record.createdAt);

      foot.appendChild(catLabel);
      foot.appendChild(dateSpan);
      card.appendChild(foot);

      card.addEventListener('click', () => {
        openRecord(record.id);
      });

      list.appendChild(card);
    }
  }

  async function openRecord(recordId) {
    try {
      state.selectedRecordId = recordId;
      state.revealedFields.clear();
      const rec = await api.invoke('vault:record-get', recordId);
      state.currentRecord = rec;
      state.mode = 'view';
      renderRecordsList();
      renderDetails();
    } catch (err) {
      showToast(err.message || 'Failed to open record', true);
    }
  }

  function renderDetails() {
    const col = $('vault-details-col');
    if (!col) return;
    col.innerHTML = '';

    if (state.mode === 'empty') {
      renderEmptyState(col);
    } else if (state.mode === 'view') {
      renderViewState(col);
    } else if (state.mode === 'form') {
      renderFormState(col);
    }
  }

  function renderEmptyState(container) {
    const wrap = document.createElement('div');
    wrap.className = 'vault-empty';
    wrap.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
        <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
      </svg>
      <div class="vault-empty-title">Select a record to view details</div>
      <div class="vault-empty-subtitle">Choose a record from the list or create a new one to store personal data securely.</div>
    `;

    // Dropzone for creating records via drag and drop
    const dropzone = createDropzone('Drop files here to create a new vault record', async (files) => {
      if (!files || files.length === 0) return;
      await handleFileDropNewRecord(files[0]);
    });
    wrap.appendChild(dropzone);

    container.appendChild(wrap);
  }

  function renderViewState(container) {
    const rec = state.currentRecord;
    if (!rec) return;

    // Header
    const head = document.createElement('div');
    head.className = 'vault-view-head';

    const info = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'vault-view-title';
    title.textContent = rec.title;

    const meta = document.createElement('div');
    meta.className = 'vault-view-meta';
    const catObj = state.categories.find((c) => c.id === rec.category);
    meta.innerHTML = `
      <span class="vault-card-category">${catObj ? catObj.name : rec.category}</span>
      <span>•</span>
      <span>Updated ${formatDate(rec.updatedAt)}</span>
    `;

    info.appendChild(title);
    info.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'vault-view-actions';

    // Copy Record button
    const copyRecBtn = document.createElement('button');
    copyRecBtn.className = 'btn secondary small';
    copyRecBtn.title = 'Copy all non-sensitive fields to clipboard';
    copyRecBtn.innerHTML = `
      <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5" y="5" width="8" height="8" rx="1.5"/><path d="M3 11V3a1 1 0 0 1 1-1h8"/></svg>
      Copy Record
    `;
    copyRecBtn.addEventListener('click', async () => {
      try {
        await api.invoke('vault:clipboard-copy-record', rec.id);
        showToast('Record copied to clipboard!');
      } catch (err) {
        showToast(err.message || 'Failed to copy record', true);
      }
    });
    actions.appendChild(copyRecBtn);

    // Edit button
    const editBtn = document.createElement('button');
    editBtn.className = 'btn plain small';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => {
      openEditForm(rec);
    });
    actions.appendChild(editBtn);

    // Delete button
    const delBtn = document.createElement('button');
    delBtn.className = 'btn plain small';
    delBtn.style.color = 'var(--danger)';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      if (window.confirm(`Are you sure you want to delete "${rec.title}"?`)) {
        try {
          await api.invoke('vault:record-delete', rec.id);
          showToast('Record deleted');
          state.selectedRecordId = null;
          state.currentRecord = null;
          state.mode = 'empty';
          await loadRecords();
          renderDetails();
        } catch (err) {
          showToast(err.message || 'Failed to delete record', true);
        }
      }
    });
    actions.appendChild(delBtn);

    head.appendChild(info);
    head.appendChild(actions);
    container.appendChild(head);

    // Description (if any)
    if (rec.description) {
      const desc = document.createElement('div');
      desc.className = 'vault-view-desc';
      desc.textContent = rec.description;
      container.appendChild(desc);
    }

    // Fields Section
    if (rec.fields && rec.fields.length > 0) {
      const fieldsList = document.createElement('div');
      fieldsList.className = 'vault-fields-list';

      for (const field of rec.fields) {
        const row = document.createElement('div');
        row.className = 'vault-field-row';
        row.draggable = true;
        row.title = `Drag ${field.label || 'value'} into external inputs`;

        // Visual drag handle
        const dragHandle = document.createElement('span');
        dragHandle.className = 'vault-field-drag-handle';
        dragHandle.innerHTML = `<svg viewBox="0 0 16 16" width="10" height="14" fill="currentColor"><circle cx="4" cy="4" r="1.2"/><circle cx="4" cy="8" r="1.2"/><circle cx="4" cy="12" r="1.2"/><circle cx="9" cy="4" r="1.2"/><circle cx="9" cy="8" r="1.2"/><circle cx="9" cy="12" r="1.2"/></svg>`;
        row.appendChild(dragHandle);

        const fieldInfo = document.createElement('div');
        fieldInfo.className = 'vault-field-info';

        const labelLine = document.createElement('div');
        labelLine.className = 'vault-field-label-line';
        labelLine.textContent = field.label;

        const typePill = document.createElement('span');
        typePill.className = 'vault-field-type-pill';
        const typeMatch = DATA_TYPES.find((t) => t.id === field.type);
        typePill.textContent = typeMatch ? typeMatch.label : field.type;
        labelLine.appendChild(typePill);
        fieldInfo.appendChild(labelLine);

        const valEl = document.createElement('div');
        const isRevealed = state.revealedFields.has(field.id);
        const isSensitive = !!field.sensitive;

        valEl.className = `vault-field-value ${isSensitive && !isRevealed ? 'masked' : ''} ${field.type === 'password' || field.type === 'id_number' || field.type === 'ssn' ? 'mono' : ''}`;
        valEl.textContent = isSensitive && !isRevealed ? '••••••••' : field.value || '—';
        fieldInfo.appendChild(valEl);

        row.appendChild(fieldInfo);

        row.addEventListener('dragstart', (e) => {
          const isRev = state.revealedFields.has(field.id);
          const isSens = !!field.sensitive;
          const valToDrag = isSens && !isRev ? '••••••••' : (field.value || '');
          e.dataTransfer.setData('text/plain', valToDrag);
          if (field.type === 'url' && /^https?:\/\//i.test(valToDrag)) {
            e.dataTransfer.setData('text/uri-list', valToDrag);
          }
          e.dataTransfer.effectAllowed = 'copy';
        });

        const fieldActions = document.createElement('div');
        fieldActions.className = 'vault-field-actions';

        // Eye toggle for sensitive fields
        if (isSensitive) {
          const eyeBtn = document.createElement('button');
          eyeBtn.className = 'icon-btn';
          eyeBtn.title = isRevealed ? 'Hide value' : 'Reveal value';
          eyeBtn.innerHTML = isRevealed
            ? `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 2l12 12M6.7 6.7A2 2 0 0 0 9.3 9.3M4 8c.8-2 2.5-3.5 4-3.5 1.5 0 3.2 1.5 4 3.5-.5 1.2-1.3 2.3-2.3 2.9M1.5 8C2.5 5.5 5 3.5 8 3.5c1.1 0 2.1.3 3 .8"/></svg>`
            : `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/></svg>`;

          eyeBtn.addEventListener('click', async () => {
            if (isRevealed) {
              state.revealedFields.delete(field.id);
              renderDetails();
            } else {
              try {
                const plaintext = await api.invoke('vault:field-reveal', rec.id, field.id);
                field.value = plaintext;
                state.revealedFields.add(field.id);
                renderDetails();
              } catch (err) {
                showToast(err.message || 'Failed to reveal field', true);
              }
            }
          });
          fieldActions.appendChild(eyeBtn);
        }

        // Copy button
        const copyBtn = document.createElement('button');
        copyBtn.className = 'btn plain small';
        copyBtn.title = `Copy ${field.label}`;
        copyBtn.innerHTML = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5" y="5" width="8" height="8" rx="1.5"/><path d="M3 11V3a1 1 0 0 1 1-1h8"/></svg>`;
        copyBtn.addEventListener('click', async () => {
          try {
            await api.invoke('vault:clipboard-copy-field', rec.id, field.id);
            showToast(`Copied ${field.label} to clipboard!`);
          } catch (err) {
            showToast(err.message || 'Failed to copy field', true);
          }
        });
        fieldActions.appendChild(copyBtn);

        row.appendChild(fieldActions);
        fieldsList.appendChild(row);
      }

      container.appendChild(fieldsList);
    }

    // Attachments Section
    const attSect = document.createElement('div');
    attSect.className = 'vault-attachments-sect';

    const attTitle = document.createElement('div');
    attTitle.className = 'vault-sect-title';
    attTitle.textContent = `Attachments (${rec.attachments ? rec.attachments.length : 0})`;
    attSect.appendChild(attTitle);

    if (rec.attachments && rec.attachments.length > 0) {
      const attList = document.createElement('div');
      attList.className = 'vault-attachments-list';

      for (const att of rec.attachments) {
        const item = document.createElement('div');
        item.className = 'vault-att-item';
        item.draggable = true;
        item.title = `Drag "${att.originalName}" to File Explorer or other applications`;

        item.addEventListener('dragstart', (e) => {
          if (api.send) {
            try { api.send('vault:attachment-drag-out', { recordId: rec.id, attachmentId: att.id }); } catch { /* ignore */ }
          }
          api.invoke('vault:attachment-drag-out', rec.id, att.id).catch(() => {});
          e.dataTransfer.setData('text/plain', att.originalName);
          e.dataTransfer.effectAllowed = 'copy';
        });

        const nameSpan = document.createElement('div');
        nameSpan.className = 'vault-att-name';
        nameSpan.innerHTML = `
          <span class="vault-att-drag-handle"><svg viewBox="0 0 16 16" width="10" height="14" fill="currentColor"><circle cx="4" cy="4" r="1.2"/><circle cx="4" cy="8" r="1.2"/><circle cx="4" cy="12" r="1.2"/><circle cx="9" cy="4" r="1.2"/><circle cx="9" cy="8" r="1.2"/><circle cx="9" cy="12" r="1.2"/></svg></span>
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5l-4-4z"/><polyline points="9 1 9 5 13 5"/></svg>
          <span>${att.originalName}</span>
          <span class="vault-att-size">${formatBytes(att.size)}</span>
        `;
        item.appendChild(nameSpan);

        const actionsDiv = document.createElement('div');
        actionsDiv.style.display = 'flex';
        actionsDiv.style.gap = '6px';

        const openBtn = document.createElement('button');
        openBtn.className = 'btn plain small';
        openBtn.textContent = 'Open';
        openBtn.addEventListener('click', async () => {
          try {
            await api.invoke('vault:attachment-open', rec.id, att.id);
          } catch (err) {
            showToast(err.message || 'Failed to open attachment', true);
          }
        });
        actionsDiv.appendChild(openBtn);

        const delAttBtn = document.createElement('button');
        delAttBtn.className = 'btn plain small';
        delAttBtn.style.color = 'var(--danger)';
        delAttBtn.textContent = 'Delete';
        delAttBtn.addEventListener('click', async () => {
          if (window.confirm(`Delete attachment "${att.originalName}"?`)) {
            try {
              await api.invoke('vault:attachment-delete', rec.id, att.id);
              showToast('Attachment deleted');
              await openRecord(rec.id);
            } catch (err) {
              showToast(err.message || 'Failed to delete attachment', true);
            }
          }
        });
        actionsDiv.appendChild(delAttBtn);

        item.appendChild(actionsDiv);
        attList.appendChild(item);
      }
      attSect.appendChild(attList);
    }

    // Dropzone for adding attachments to the current record
    const dropzone = createDropzone('Drop files here to attach to this record', async (files) => {
      if (!files || files.length === 0) return;
      for (const file of files) {
        if (!file.path) continue;
        try {
          await api.invoke('vault:attachment-import', rec.id, file.path);
          showToast(`Attached ${file.name}`);
        } catch (err) {
          showToast(err.message || `Failed to attach ${file.name}`, true);
        }
      }
      await openRecord(rec.id);
    });
    attSect.appendChild(dropzone);

    container.appendChild(attSect);
  }

  function createDropzone(text, onDrop) {
    const dz = document.createElement('div');
    dz.className = 'vault-dropzone';
    dz.innerHTML = `
      <svg viewBox="0 0 16 16" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 10V2M4 6l4-4 4 4"/><path d="M2 11v3a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-3"/></svg>
      <div>${text}</div>
    `;

    dz.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      dz.classList.add('drag-active');
    });

    dz.addEventListener('dragleave', () => {
      dz.classList.remove('drag-active');
    });

    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('drag-active');
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        onDrop(e.dataTransfer.files);
      }
    });

    return dz;
  }

  async function handleFileDropNewRecord(file) {
    if (!file.path) {
      showToast('Dropped item cannot be read as a file', true);
      return;
    }
    const cat = state.selectedCategory || 'documents';
    const title = file.name || 'Imported File';
    try {
      const record = await api.invoke('vault:record-save', {
        title,
        category: cat,
        fields: []
      });
      await api.invoke('vault:attachment-import', record.id, file.path);
      showToast(`Created record "${title}" with attachment`);
      await loadRecords();
      await openRecord(record.id);
    } catch (err) {
      showToast(err.message || 'Failed to create record from file', true);
    }
  }

  function openCreateForm() {
    state.editingRecordId = null;
    state.formFields = [
      { id: 'f_1', label: '', type: 'text', value: '', sensitive: false }
    ];
    state.mode = 'form';
    renderDetails();
  }

  function openEditForm(rec) {
    state.editingRecordId = rec.id;
    state.formFields = (rec.fields || []).map((f) => ({ ...f }));
    state.mode = 'form';
    renderDetails();
  }

  function renderFormState(container) {
    const isEdit = !!state.editingRecordId;
    const rec = isEdit ? state.currentRecord : null;

    const form = document.createElement('div');
    form.className = 'vault-form';

    const titleRow = document.createElement('div');
    titleRow.className = 'vault-form-row';
    titleRow.innerHTML = `<label>Record Title</label>`;
    const titleInput = document.createElement('input');
    titleInput.className = 'field';
    titleInput.id = 'vault-form-title';
    titleInput.value = rec ? rec.title : '';
    titleInput.placeholder = 'e.g. Passport, Work VPN, Emergency Contact…';
    titleRow.appendChild(titleInput);
    form.appendChild(titleRow);

    const catRow = document.createElement('div');
    catRow.className = 'vault-form-row';
    catRow.innerHTML = `<label>Category</label>`;
    const catSelect = document.createElement('select');
    catSelect.className = 'field';
    catSelect.id = 'vault-form-cat';

    for (const cat of state.categories) {
      const opt = document.createElement('option');
      opt.value = cat.id;
      opt.textContent = cat.name;
      if (rec && rec.category === cat.id) opt.selected = true;
      else if (!rec && state.selectedCategory === cat.id) opt.selected = true;
      catSelect.appendChild(opt);
    }
    catRow.appendChild(catSelect);
    form.appendChild(catRow);

    const descRow = document.createElement('div');
    descRow.className = 'vault-form-row';
    descRow.innerHTML = `<label>Description / Notes</label>`;
    const descInput = document.createElement('textarea');
    descInput.className = 'field';
    descInput.id = 'vault-form-desc';
    descInput.rows = 2;
    descInput.value = rec ? rec.description || '' : '';
    descInput.placeholder = 'Optional notes or context…';
    descRow.appendChild(descInput);
    form.appendChild(descRow);

    // Dynamic Fields Builder
    const fieldsSect = document.createElement('div');
    fieldsSect.className = 'vault-form-row';
    fieldsSect.innerHTML = `<label>Fields & Attributes</label>`;

    const fieldsContainer = document.createElement('div');
    fieldsContainer.className = 'vault-fields-builder';

    function renderFieldRows() {
      fieldsContainer.innerHTML = '';
      state.formFields.forEach((field, idx) => {
        const row = document.createElement('div');
        row.className = 'vault-build-field-row';

        // Label input
        const lInput = document.createElement('input');
        lInput.className = 'field';
        lInput.placeholder = 'Field Label';
        lInput.value = field.label || '';
        lInput.addEventListener('input', () => { field.label = lInput.value; });
        row.appendChild(lInput);

        // Type select
        const tSelect = document.createElement('select');
        tSelect.className = 'field';
        for (const t of DATA_TYPES) {
          const opt = document.createElement('option');
          opt.value = t.id;
          opt.textContent = t.label;
          if (t.id === field.type) opt.selected = true;
          tSelect.appendChild(opt);
        }
        tSelect.addEventListener('change', () => {
          field.type = tSelect.value;
          if (field.type === 'password' || field.type === 'ssn') {
            field.sensitive = true;
            sensCheckbox.checked = true;
          }
        });
        row.appendChild(tSelect);

        // Value input
        const vInput = document.createElement('input');
        vInput.className = 'field';
        vInput.placeholder = 'Value';
        vInput.value = field.value || '';
        vInput.addEventListener('input', () => { field.value = vInput.value; });
        row.appendChild(vInput);

        // Sensitive checkbox
        const sensWrap = document.createElement('label');
        sensWrap.style.display = 'flex';
        sensWrap.style.alignItems = 'center';
        sensWrap.style.gap = '4px';
        sensWrap.style.fontSize = '11px';
        sensWrap.style.cursor = 'pointer';
        sensWrap.title = 'Encrypt at rest and mask on screen';

        const sensCheckbox = document.createElement('input');
        sensCheckbox.type = 'checkbox';
        sensCheckbox.checked = !!field.sensitive;
        sensCheckbox.addEventListener('change', () => { field.sensitive = sensCheckbox.checked; });
        sensWrap.appendChild(sensCheckbox);
        sensWrap.appendChild(document.createTextNode('Sensitive'));
        row.appendChild(sensWrap);

        // Remove field button
        const rmBtn = document.createElement('button');
        rmBtn.className = 'icon-btn';
        rmBtn.title = 'Remove field';
        rmBtn.innerHTML = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 3l10 10M13 3L3 13"/></svg>`;
        rmBtn.addEventListener('click', () => {
          state.formFields.splice(idx, 1);
          renderFieldRows();
        });
        row.appendChild(rmBtn);

        fieldsContainer.appendChild(row);
      });
    }

    renderFieldRows();
    fieldsSect.appendChild(fieldsContainer);

    const addFieldBtn = document.createElement('button');
    addFieldBtn.className = 'btn secondary small';
    addFieldBtn.style.marginTop = '6px';
    addFieldBtn.textContent = '+ Add Field';
    addFieldBtn.addEventListener('click', () => {
      state.formFields.push({
        id: `f_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: '',
        type: 'text',
        value: '',
        sensitive: false
      });
      renderFieldRows();
    });
    fieldsSect.appendChild(addFieldBtn);

    form.appendChild(fieldsSect);

    // Form actions (Save / Cancel)
    const actions = document.createElement('div');
    actions.className = 'vault-form-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'btn plain small';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => {
      if (isEdit) {
        state.mode = 'view';
      } else {
        state.mode = state.currentRecord ? 'view' : 'empty';
      }
      renderDetails();
    });
    actions.appendChild(cancelBtn);

    const saveBtn = document.createElement('button');
    saveBtn.className = 'btn primary small';
    saveBtn.textContent = isEdit ? 'Save Changes' : 'Create Record';
    saveBtn.addEventListener('click', async () => {
      const titleVal = titleInput.value.trim();
      if (!titleVal) {
        showToast('Please enter a record title', true);
        return;
      }

      // Filter out empty rows
      const validFields = state.formFields.filter((f) => f.label.trim() || f.value.trim());

      const payload = {
        title: titleVal,
        category: catSelect.value,
        description: descInput.value.trim(),
        fields: validFields
      };

      if (isEdit) {
        payload.id = rec.id;
        payload.pinned = rec.pinned;
        payload.attachments = rec.attachments || [];
      }

      try {
        const saved = await api.invoke('vault:record-save', payload);
        showToast(isEdit ? 'Record updated' : 'Record created');
        await loadRecords();
        await openRecord(saved.id);
      } catch (err) {
        showToast(err.message || 'Failed to save record', true);
      }
    });
    actions.appendChild(saveBtn);

    form.appendChild(actions);
    container.appendChild(form);
  }

  function setupEventListeners() {
    // Top "+ New Record" button
    const newBtn = $('vault-btn-new');
    if (newBtn) {
      newBtn.onclick = () => openCreateForm();
    }

    // Search input
    const searchInput = $('vault-search');
    if (searchInput) {
      let debounce = null;
      searchInput.oninput = () => {
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          state.searchQuery = searchInput.value.trim();
          loadRecords();
        }, 200);
      };
    }

    // Filter tabs
    const tabs = ['all', 'pinned', 'recent'];
    tabs.forEach((tab) => {
      const tabEl = $(`vault-tab-${tab}`);
      if (tabEl) {
        tabEl.onclick = () => {
          state.currentTab = tab;
          tabs.forEach((t) => {
            const el = $(`vault-tab-${t}`);
            if (el) el.classList.toggle('active', t === tab);
          });
          loadRecords();
        };
      }
    });

    // Drag-in to Records column -> Creates new record with dropped file
    const recordsCol = document.querySelector('.vault-records-col');
    if (recordsCol) {
      recordsCol.addEventListener('dragover', (e) => {
        if (e.dataTransfer.types && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          recordsCol.classList.add('drag-active');
        }
      });
      recordsCol.addEventListener('dragleave', (e) => {
        if (!recordsCol.contains(e.relatedTarget)) {
          recordsCol.classList.remove('drag-active');
        }
      });
      recordsCol.addEventListener('drop', async (e) => {
        recordsCol.classList.remove('drag-active');
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          for (const file of e.dataTransfer.files) {
            await handleFileDropNewRecord(file);
          }
        }
      });
    }

    // Drag-in to Details column -> Attaches to active record, or creates new record
    const detailsCol = $('vault-details-col');
    if (detailsCol) {
      detailsCol.addEventListener('dragover', (e) => {
        if (e.dataTransfer.types && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          detailsCol.classList.add('drag-active');
        }
      });
      detailsCol.addEventListener('dragleave', (e) => {
        if (!detailsCol.contains(e.relatedTarget)) {
          detailsCol.classList.remove('drag-active');
        }
      });
      detailsCol.addEventListener('drop', async (e) => {
        detailsCol.classList.remove('drag-active');
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          if (state.mode === 'view' && state.currentRecord) {
            for (const file of e.dataTransfer.files) {
              if (!file.path) continue;
              try {
                await api.invoke('vault:attachment-import', state.currentRecord.id, file.path);
                showToast(`Attached ${file.name}`);
              } catch (err) {
                showToast(err.message || `Failed to attach ${file.name}`, true);
              }
            }
            await openRecord(state.currentRecord.id);
          } else {
            for (const file of e.dataTransfer.files) {
              await handleFileDropNewRecord(file);
            }
          }
        }
      });
    }
  }

  let initialized = false;
  async function init() {
    if (!initialized) {
      setupEventListeners();
      initialized = true;
    }
    await loadCategories();
    await loadRecords();
    if (!state.selectedRecordId) {
      state.mode = 'empty';
      renderDetails();
    }
  }

  window.VaultUI = {
    init,
    openCreateForm,
    openRecord,
    showToast
  };
})();

