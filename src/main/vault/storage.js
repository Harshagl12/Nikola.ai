'use strict';
// Local persistence for Auto Vault: records, categories, and file attachments.
// Uses atomic file writes and controlled application-managed storage.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');

const DEFAULT_CATEGORIES = [
  { id: 'personal', name: 'Personal', icon: 'user', builtIn: true },
  { id: 'education', name: 'Education', icon: 'school', builtIn: true },
  { id: 'career', name: 'Career / Job Applications', icon: 'briefcase', builtIn: true },
  { id: 'family', name: 'Family / Emergency', icon: 'heart', builtIn: true },
  { id: 'travel', name: 'Travel', icon: 'plane', builtIn: true },
  { id: 'credentials', name: 'Passwords / Credentials', icon: 'key', builtIn: true },
  { id: 'documents', name: 'Documents', icon: 'file-text', builtIn: true },
  { id: 'custom', name: 'Custom', icon: 'folder', builtIn: true },
];

const BLOCKED_ATTACHMENT_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.ps1', '.msi', '.vbs', '.js', '.scr',
  '.com', '.jar', '.reg', '.appref-ms', '.hta', '.cpl', '.pif',
]);

const MAX_ATTACHMENT_SIZE = 50 * 1024 * 1024; // 50 MB

class VaultStorage {
  /**
   * @param {object} [options]
   * @param {string} [options.dir] Custom directory for testing
   * @param {string} [options.userDataPath] Optional base userData path
   * @param {object} [options.encryption] VaultEncryption instance
   */
  constructor({ dir = null, userDataPath = null, encryption = null } = {}) {
    if (userDataPath && !dir) {
      dir = path.join(userDataPath, 'vault');
    }
    this.dir = dir || path.join(app.getPath('userData'), 'vault');
    this.attachmentsDir = path.join(this.dir, 'attachments');
    this.dataFile = path.join(this.dir, 'vault.json');
    this.encryption = encryption;

    this.data = {
      version: 1,
      categories: [...DEFAULT_CATEGORIES],
      records: [],
    };

    this.ensureDirs();
    this.load();
  }

  async init() {
    this.ensureDirs();
    this.load();
    return this;
  }

  ensureDirs() {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.mkdirSync(this.attachmentsDir, { recursive: true });
    } catch { /* ignore */ }
  }

  load() {
    try {
      if (!fs.existsSync(this.dataFile)) {
        this.save();
        return;
      }
      const raw = JSON.parse(fs.readFileSync(this.dataFile, 'utf8'));
      if (raw && typeof raw === 'object') {
        const loadedCategories = Array.isArray(raw.categories) ? raw.categories : [];
        // Ensure default categories exist
        const categoryMap = new Map();
        for (const cat of DEFAULT_CATEGORIES) {
          categoryMap.set(cat.id, { ...cat });
        }
        for (const cat of loadedCategories) {
          if (cat && cat.id) {
            categoryMap.set(cat.id, { ...cat });
          }
        }
        this.data.categories = Array.from(categoryMap.values());
        this.data.records = Array.isArray(raw.records) ? raw.records : [];
      }
    } catch (err) {
      // If file is corrupt or unreadable, preserve backup and re-initialize safely
      try {
        if (fs.existsSync(this.dataFile)) {
          fs.copyFileSync(this.dataFile, this.dataFile + '.corrupt-' + Date.now());
        }
      } catch { /* ignore */ }
      this.data = {
        version: 1,
        categories: [...DEFAULT_CATEGORIES],
        records: [],
      };
      this.save();
    }
  }

  save() {
    this.ensureDirs();
    const tmp = this.dataFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.dataFile);
  }

  // Categories

  getCategories() {
    return [...this.data.categories];
  }

  getCategory(id) {
    if (!id) return null;
    const lower = String(id).toLowerCase().trim();
    if (lower === 'passwords' || lower === 'credentials') {
      return this.data.categories.find((c) => c.id === 'credentials' || c.id === 'passwords') || null;
    }
    return this.data.categories.find((c) => c.id === lower) || null;
  }

  saveCategory({ id = null, name, icon = 'folder', color = '' }) {
    if (!name || typeof name !== 'string' || !name.trim()) {
      throw new Error('Category name is required.');
    }
    const cleanName = name.trim().slice(0, 50);
    const dup = this.data.categories.find((c) => c.name.toLowerCase() === cleanName.toLowerCase() && c.id !== id);
    if (dup) {
      throw new Error(`Category "${cleanName}" already exists.`);
    }
    let categoryId = id ? String(id).toLowerCase().trim() : null;

    if (!categoryId) {
      // Generate slug-based ID
      categoryId = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || ('cat-' + Date.now());
      let counter = 1;
      const baseId = categoryId;
      while (this.data.categories.some((c) => c.id === categoryId)) {
        categoryId = `${baseId}-${counter++}`;
      }
    }

    const existingIndex = this.data.categories.findIndex((c) => c.id === categoryId);
    if (existingIndex !== -1) {
      this.data.categories[existingIndex] = {
        ...this.data.categories[existingIndex],
        name: cleanName,
        icon: icon || this.data.categories[existingIndex].icon,
        color: color || this.data.categories[existingIndex].color,
      };
      this.save();
      return this.data.categories[existingIndex];
    }

    const newCategory = {
      id: categoryId,
      name: cleanName,
      icon: icon || 'folder',
      color: color || '',
      builtIn: false,
    };
    this.data.categories.push(newCategory);
    this.save();
    return newCategory;
  }

  deleteCategory(id) {
    const cat = this.getCategory(id);
    if (!cat) throw new Error('Category not found.');
    if (cat.builtIn) {
      throw new Error('Built-in categories cannot be deleted.');
    }

    // Reassign existing records in this category to 'custom'
    for (const record of this.data.records) {
      if (record.category === id) {
        record.category = 'custom';
        record.updatedAt = new Date().toISOString();
      }
    }

    this.data.categories = this.data.categories.filter((c) => c.id !== id);
    this.save();
    return true;
  }

  // Records

  getRecords() {
    return this.data.records.map((r) => this._cloneRecord(r));
  }

  getRecord(id) {
    const record = this.data.records.find((r) => r.id === id);
    return record ? this._cloneRecord(record) : null;
  }

  saveRecord(recordInput) {
    if (!recordInput || typeof recordInput !== 'object') {
      throw new Error('Record data must be an object.');
    }
    const title = String(recordInput.title || '').trim();
    if (!title) {
      throw new Error('Record title is required.');
    }
    const categoryId = String(recordInput.category || 'personal').trim().toLowerCase();
    if (!this.getCategory(categoryId)) {
      throw new Error(`Invalid category: "${categoryId}".`);
    }

    const now = new Date().toISOString();
    const isNew = !recordInput.id;
    const recordId = isNew ? `rec_${Date.now()}_${crypto.randomBytes(4).toString('hex')}` : recordInput.id;

    // Process fields
    const rawFields = Array.isArray(recordInput.fields) ? recordInput.fields : [];
    const processedFields = rawFields.map((f, idx) => {
      const fieldId = f.id || `fld_${idx + 1}_${Date.now()}`;
      const name = String(f.name || f.label || 'Field').trim().slice(0, 100);
      const label = String(f.label || f.name || 'Field').trim().slice(0, 100);
      const type = String(f.type || 'text').toLowerCase();
      const sensitive = Boolean(f.sensitive || type === 'password' || type === 'ssn');
      let value = f.value !== undefined && f.value !== null ? String(f.value) : '';

      // Encrypt sensitive value before writing to storage
      if (sensitive && value) {
        if (!this.encryption) {
          throw new Error('Encryption service unavailable. Cannot store sensitive field.');
        }
        // Encrypt value
        const encrypted = this.encryption.encrypt(value);
        return {
          id: fieldId,
          name,
          label,
          type,
          sensitive,
          encrypted: true,
          value: encrypted,
        };
      }

      return {
        id: fieldId,
        name,
        label,
        type,
        sensitive,
        encrypted: false,
        value,
      };
    });

    // Process attachments
    const attachments = Array.isArray(recordInput.attachments) ? recordInput.attachments : [];

    const existingIndex = this.data.records.findIndex((r) => r.id === recordId);
    const existing = existingIndex !== -1 ? this.data.records[existingIndex] : null;

    const record = {
      id: recordId,
      title: title.slice(0, 150),
      category: categoryId,
      description: String(recordInput.description || '').slice(0, 2000),
      pinned: Boolean(recordInput.pinned),
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      lastAccessedAt: existing ? existing.lastAccessedAt : now,
      fields: processedFields,
      attachments,
    };

    if (existingIndex !== -1) {
      this.data.records[existingIndex] = record;
    } else {
      this.data.records.push(record);
    }

    this.save();
    return this._cloneRecord(record);
  }

  deleteRecord(id) {
    const record = this.data.records.find((r) => r.id === id);
    if (!record) return false;

    // Remove any stored attachments
    if (Array.isArray(record.attachments)) {
      for (const att of record.attachments) {
        if (att && att.storedName) {
          try {
            const attPath = path.join(this.attachmentsDir, att.storedName);
            if (fs.existsSync(attPath)) fs.unlinkSync(attPath);
          } catch { /* ignore */ }
        }
      }
    }

    this.data.records = this.data.records.filter((r) => r.id !== id);
    this.save();
    return true;
  }

  updateLastAccessed(id) {
    const record = this.data.records.find((r) => r.id === id);
    if (record) {
      record.lastAccessedAt = new Date().toISOString();
      this.save();
    }
  }

  setPinned(id, pinned) {
    const record = this.data.records.find((r) => r.id === id);
    if (!record) throw new Error('Record not found.');
    record.pinned = Boolean(pinned);
    record.updatedAt = new Date().toISOString();
    this.save();
    return this._cloneRecord(record);
  }

  moveCategory(id, newCategory) {
    const record = this.data.records.find((r) => r.id === id);
    if (!record) throw new Error('Record not found.');
    if (!this.getCategory(newCategory)) {
      throw new Error(`Category "${newCategory}" does not exist.`);
    }
    record.category = newCategory;
    record.updatedAt = new Date().toISOString();
    this.save();
    return this._cloneRecord(record);
  }

  // Attachments

  importAttachment(arg1, arg2) {
    let recordId = null;
    let sourceFilePath = null;
    if (arg2) {
      recordId = arg1;
      sourceFilePath = arg2;
    } else if (typeof arg1 === 'object' && arg1 !== null) {
      recordId = arg1.recordId;
      sourceFilePath = arg1.sourceFilePath || arg1.filePath;
    } else {
      sourceFilePath = arg1;
    }

    if (!sourceFilePath || typeof sourceFilePath !== 'string') {
      throw new Error('Valid file path is required.');
    }

    // Resolve realpath
    let real;
    try {
      real = fs.realpathSync(sourceFilePath);
    } catch {
      throw new Error('File does not exist or is inaccessible.');
    }

    const st = fs.statSync(real);
    if (st.isDirectory()) {
      throw new Error('Directories cannot be attached. Please select a file.');
    }
    if (!st.isFile()) {
      throw new Error('Selected path is not a regular file.');
    }

    // Check file size
    if (st.size > MAX_ATTACHMENT_SIZE) {
      throw new Error(`Attachment exceeds maximum allowed size of ${(MAX_ATTACHMENT_SIZE / 1024 / 1024).toFixed(0)} MB.`);
    }

    // Check extension
    const ext = path.extname(real).toLowerCase();
    if (BLOCKED_ATTACHMENT_EXTENSIONS.has(ext)) {
      throw new Error(`Executable and script attachments are not allowed for security (${ext}).`);
    }

    const originalName = path.basename(real);
    const safeOriginal = originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const attachmentId = `att_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const storedName = `${attachmentId}_${safeOriginal}`;
    const destPath = path.join(this.attachmentsDir, storedName);

    this.ensureDirs();
    fs.copyFileSync(real, destPath);

    const attObj = {
      id: attachmentId,
      name: originalName,
      originalName,
      storedName,
      storagePath: destPath,
      size: st.size,
      ext: ext.replace(/^\./, ''),
      createdAt: new Date().toISOString(),
    };

    if (recordId) {
      const record = this.data.records.find((r) => r.id === recordId);
      if (record) {
        if (!Array.isArray(record.attachments)) record.attachments = [];
        record.attachments.push(attObj);
        record.updatedAt = new Date().toISOString();
        this.save();
      }
    }

    return attObj;
  }

  deleteAttachment(arg1, arg2) {
    let recordId = null;
    let target = null;
    if (arg2) {
      recordId = arg1;
      target = arg2;
    } else if (typeof arg1 === 'object' && arg1 !== null) {
      recordId = arg1.recordId;
      target = arg1.storedName || arg1.attachmentId || arg1.id;
    } else {
      target = arg1;
    }

    if (!target) return false;

    let storedName = target;
    if (recordId) {
      const record = this.data.records.find((r) => r.id === recordId);
      if (record && Array.isArray(record.attachments)) {
        const idx = record.attachments.findIndex((a) => a.id === target || a.storedName === target);
        if (idx !== -1) {
          storedName = record.attachments[idx].storedName;
          record.attachments.splice(idx, 1);
          record.updatedAt = new Date().toISOString();
          this.save();
        }
      }
    }

    // Prevent path traversal
    const safeName = path.basename(storedName);
    const filePath = path.join(this.attachmentsDir, safeName);
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        return true;
      }
    } catch { /* ignore */ }
    return false;
  }

  getAttachmentPath(storedName) {
    if (!storedName || typeof storedName !== 'string') return null;
    const safeName = path.basename(storedName);
    const filePath = path.join(this.attachmentsDir, safeName);
    return fs.existsSync(filePath) ? filePath : null;
  }

  _cloneRecord(record) {
    return JSON.parse(JSON.stringify(record));
  }
}

module.exports = {
  VaultStorage,
  DEFAULT_CATEGORIES,
  BLOCKED_ATTACHMENT_EXTENSIONS,
  MAX_ATTACHMENT_SIZE,
};
