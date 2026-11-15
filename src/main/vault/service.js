'use strict';
// VaultService: High-level Auto Vault operations for record management,
// categories, explicit clipboard actions, and drag-and-drop attachments.

const { clipboard, shell } = require('electron');
const { VaultStorage } = require('./storage');
const { VaultEncryption } = require('./encryption');

const SUPPORTED_FIELD_TYPES = new Set([
  'text',
  'password',
  'email',
  'phone',
  'url',
  'address',
  'date',
  'number',
  'ssn',
  'id_number',
  'note',
  'multiline',
  'longtext',
  'document',
  'image',
  'custom',
]);

const MASKED_PLACEHOLDER = '••••••••';

class VaultService {
  /**
   * @param {object} [options]
   * @param {VaultStorage} [options.storage]
   * @param {VaultEncryption} [options.encryption]
   * @param {string} [options.userDataPath]
   * @param {object} [options.safeStorage]
   * @param {object} [options.clipboard]
   * @param {object} [options.logger]
   */
  constructor({ storage = null, encryption = null, userDataPath = null, safeStorage = null, clipboard = null, logger = null } = {}) {
    this.encryption = encryption || new VaultEncryption(safeStorage);
    this.storage = storage || new VaultStorage({ userDataPath, encryption: this.encryption });
    this.clipboard = clipboard;
    this.logger = logger;
  }

  async init() {
    if (this.storage && typeof this.storage.init === 'function') {
      await this.storage.init();
    }
    return this;
  }

  // Categories

  listCategories() {
    return this.storage.getCategories();
  }

  saveCategory(data) {
    return this.storage.saveCategory(data);
  }

  deleteCategory(id) {
    return this.storage.deleteCategory(id);
  }

  // Records

  /**
   * Lists records with optional filtering by category, search term, or pinned status.
   * Sensitive field values are always masked in listing queries.
   */
  listRecords({ category = null, search = '', query = '', pinnedOnly = false, recentlyAccessed = false } = {}) {
    let records = this.storage.getRecords();

    // Filter by category
    if (category && category !== 'all') {
      const cat = String(category).toLowerCase().trim();
      records = records.filter((r) => r.category === cat);
    }

    // Filter by pinned
    if (pinnedOnly) {
      records = records.filter((r) => r.pinned);
    }

    // Search by title, category, description, and non-sensitive fields
    const searchQuery = (query || search || '').trim();
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      records = records.filter((r) => {
        if (r.title && r.title.toLowerCase().includes(q)) return true;
        if (r.category && r.category.toLowerCase().includes(q)) return true;
        if (r.description && r.description.toLowerCase().includes(q)) return true;
        // Search only non-sensitive fields to prevent leaking sensitive data into search
        if (Array.isArray(r.fields)) {
          for (const f of r.fields) {
            if (!this.encryption.isSensitiveField(f) && f.value) {
              if (String(f.value).toLowerCase().includes(q)) return true;
            }
          }
        }
        return false;
      });
    }

    // Sort by recently accessed if requested
    if (recentlyAccessed) {
      records = [...records].sort((a, b) => {
        const tA = new Date(a.lastAccessedAt || a.updatedAt || a.createdAt || 0).getTime();
        const tB = new Date(b.lastAccessedAt || b.updatedAt || b.createdAt || 0).getTime();
        return tB - tA;
      });
    }

    // Mask sensitive fields in all returned records
    return records.map((r) => this._maskRecordFields(r));
  }

  /**
   * Retrieves a single record by ID.
   * Updates lastAccessedAt.
   * @param {string} id
   * @param {boolean} [revealSensitive=false]
   */
  getRecord(id, { revealSensitive = false } = {}) {
    if (!id || typeof id !== 'string') return null;
    const record = this.storage.getRecord(id);
    if (!record) return null;

    this.storage.updateLastAccessed(id);
    record.lastAccessedAt = new Date().toISOString();

    if (revealSensitive) {
      return this._decryptRecordFields(record);
    }

    return this._maskRecordFields(record);
  }

  /**
   * Reveals a single sensitive field value.
   */
  revealField(recordId, fieldId) {
    if (!recordId || !fieldId) throw new Error('Record ID and Field ID are required.');
    const record = this.storage.getRecord(recordId);
    if (!record) throw new Error('Record not found.');

    const field = record.fields.find((f) => f.id === fieldId);
    if (!field) throw new Error('Field not found.');

    if (field.encrypted && field.value) {
      const plaintext = this.encryption.decrypt(field.value);
      return plaintext;
    }

    return field.value || '';
  }

  /**
   * Creates or updates a record.
   * Validates field types and encrypts sensitive fields at rest.
   */
  saveRecord(recordInput) {
    if (!recordInput || typeof recordInput !== 'object') {
      throw new Error('Record data must be an object.');
    }

    const title = String(recordInput.title || '').trim();
    if (!title) {
      throw new Error('Record title is required.');
    }

    // Validate field types
    const rawFields = Array.isArray(recordInput.fields) ? recordInput.fields : [];
    for (const f of rawFields) {
      const type = String(f.type || 'text').toLowerCase();
      if (!SUPPORTED_FIELD_TYPES.has(type)) {
        throw new Error(`Unsupported field type: "${type}".`);
      }
    }

    const saved = this.storage.saveRecord(recordInput);
    return this._maskRecordFields(saved);
  }

  deleteRecord(id) {
    if (!id || typeof id !== 'string') return false;
    return this.storage.deleteRecord(id);
  }

  setPinned(id, pinned) {
    if (!id || typeof id !== 'string') throw new Error('Record ID is required.');
    const updated = this.storage.setPinned(id, pinned);
    return this._maskRecordFields(updated);
  }

  pinRecord(id, pinned) {
    return this.setPinned(id, pinned);
  }

  moveCategory(id, newCategory) {
    if (!id || typeof id !== 'string') throw new Error('Record ID is required.');
    const updated = this.storage.moveCategory(id, newCategory);
    return this._maskRecordFields(updated);
  }

  moveRecord(id, newCategory) {
    return this.moveCategory(id, newCategory);
  }

  // Clipboard operations

  /**
   * Copies an individual field value to the system clipboard.
   * Decrypts sensitive fields if needed.
   * Does NOT log the value.
   */
  copyField(recordId, fieldId) {
    if (!recordId || !fieldId) throw new Error('Record ID and Field ID are required.');
    const record = this.storage.getRecord(recordId);
    if (!record) throw new Error('Record not found.');

    const field = record.fields.find((f) => f.id === fieldId);
    if (!field) throw new Error('Field not found.');

    let textToCopy = field.value || '';
    if (field.encrypted && field.value) {
      textToCopy = this.encryption.decrypt(field.value);
    }

    const clip = this.clipboard || clipboard;
    clip.writeText(String(textToCopy));
    return { ok: true, name: field.label || field.name };
  }

  copyFieldToClipboard(recordId, fieldId) {
    return this.copyField(recordId, fieldId);
  }

  /**
   * Copies a complete record in a structured, readable format.
   * If includeSensitive is false, sensitive fields are masked.
   * Does NOT log the value.
   */
  copyRecord(recordId, { includeSensitive = false } = {}) {
    if (!recordId) throw new Error('Record ID is required.');
    const record = this.storage.getRecord(recordId);
    if (!record) throw new Error('Record not found.');

    const cat = this.storage.getCategory(record.category);
    const catName = cat ? cat.name : record.category;

    const lines = [
      `=== ${record.title} ===`,
      `Category: ${catName}`,
    ];

    if (record.description) {
      lines.push(`Description: ${record.description}`);
    }

    lines.push('------------------------');

    if (Array.isArray(record.fields) && record.fields.length > 0) {
      for (const f of record.fields) {
        let val = f.value || '';
        const isSensitive = this.encryption.isSensitiveField(f);

        if (isSensitive) {
          if (includeSensitive && f.encrypted && f.value) {
            val = this.encryption.decrypt(f.value);
          } else {
            val = MASKED_PLACEHOLDER;
          }
        }
        lines.push(`${f.label || f.name}: ${val}`);
      }
    }

    if (Array.isArray(record.attachments) && record.attachments.length > 0) {
      lines.push('------------------------');
      lines.push('Attachments:');
      for (const a of record.attachments) {
        lines.push(`• ${a.originalName || a.name} (${(a.size / 1024).toFixed(1)} KB)`);
      }
    }

    const output = lines.join('\n');
    const clip = this.clipboard || clipboard;
    clip.writeText(output);
    return { ok: true, title: record.title };
  }

  copyRecordToClipboard(recordId, opts) {
    return this.copyRecord(recordId, opts);
  }

  /**
   * Copies multiple selected fields from a record.
   */
  copySelectedFields(recordId, fieldIds, { includeSensitive = false } = {}) {
    if (!recordId || !Array.isArray(fieldIds)) throw new Error('Record ID and Field IDs are required.');
    const record = this.storage.getRecord(recordId);
    if (!record) throw new Error('Record not found.');

    const selectedSet = new Set(fieldIds);
    const lines = [];

    for (const f of record.fields) {
      if (selectedSet.has(f.id)) {
        let val = f.value || '';
        const isSensitive = this.encryption.isSensitiveField(f);

        if (isSensitive) {
          if (includeSensitive && f.encrypted && f.value) {
            val = this.encryption.decrypt(f.value);
          } else {
            val = MASKED_PLACEHOLDER;
          }
        }
        lines.push(`${f.label || f.name}: ${val}`);
      }
    }

    const output = lines.join('\n');
    const clip = this.clipboard || clipboard;
    clip.writeText(output);
    return { ok: true, count: lines.length };
  }

  copySelectedFieldsToClipboard(recordId, fieldIds, opts) {
    return this.copySelectedFields(recordId, fieldIds, opts);
  }

  // Attachments & Drag-and-Drop

  /**
   * Imports an attachment from local filesystem.
   * Optionally associates with an existing record.
   */
  importAttachment(arg1, arg2) {
    let recordId = null;
    let filePath = null;
    if (arg2) {
      recordId = arg1;
      filePath = arg2;
    } else if (typeof arg1 === 'object' && arg1 !== null) {
      recordId = arg1.recordId;
      filePath = arg1.filePath || arg1.sourceFilePath;
    } else {
      filePath = arg1;
    }

    if (!filePath || typeof filePath !== 'string') {
      throw new Error('File path is required.');
    }

    const attachment = this.storage.importAttachment(recordId, filePath);

    if (recordId) {
      const record = this.storage.getRecord(recordId);
      if (record) {
        if (!Array.isArray(record.attachments)) record.attachments = [];
        record.attachments.push(attachment);
        record.updatedAt = new Date().toISOString();
        this.storage.saveRecord(record);
      }
    }

    return attachment;
  }

  /**
   * Deletes an attachment by storedName or ID.
   */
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

    if (!target) throw new Error('Attachment identifier is required.');
    return this.storage.deleteAttachment(recordId, target);
  }

  /**
   * Opens an attachment with its default system application.
   */
  async openAttachment(arg1, arg2) {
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

    if (!target) throw new Error('Attachment identifier is required.');

    let storedName = target;
    if (recordId) {
      const record = this.storage.getRecord(recordId);
      if (record && Array.isArray(record.attachments)) {
        const match = record.attachments.find((a) => a.id === target || a.storedName === target);
        if (match) storedName = match.storedName;
      }
    }

    const fullPath = this.storage.getAttachmentPath(storedName);
    if (!fullPath) throw new Error('Attachment file not found on disk.');

    await shell.openPath(fullPath);
    return { ok: true, path: fullPath };
  }

  /**
   * Returns path to attachment file (for drag-out or inspection).
   */
  getAttachmentPath(arg1, arg2) {
    let storedName = arg1;
    if (arg2) {
      const recordId = arg1;
      const target = arg2;
      const record = this.storage.getRecord(recordId);
      if (record && Array.isArray(record.attachments)) {
        const match = record.attachments.find((a) => a.id === target || a.storedName === target);
        if (match) storedName = match.storedName;
        else storedName = target;
      } else {
        storedName = target;
      }
    } else if (typeof arg1 === 'object' && arg1 !== null) {
      const recordId = arg1.recordId;
      const target = arg1.attachmentId || arg1.id || arg1.storedName;
      if (recordId) {
        const record = this.storage.getRecord(recordId);
        if (record && Array.isArray(record.attachments)) {
          const match = record.attachments.find((a) => a.id === target || a.storedName === target);
          if (match) storedName = match.storedName;
          else storedName = target;
        } else {
          storedName = target;
        }
      } else {
        storedName = target;
      }
    }
    return this.storage.getAttachmentPath(storedName);
  }

  // Helpers

  _maskRecordFields(record) {
    if (!record || !Array.isArray(record.fields)) return record;
    const cloned = JSON.parse(JSON.stringify(record));
    cloned.fields = cloned.fields.map((f) => {
      const isSensitive = this.encryption.isSensitiveField(f);
      if (isSensitive) {
        return {
          ...f,
          value: f.value ? MASKED_PLACEHOLDER : '',
          isMasked: true,
        };
      }
      return {
        ...f,
        isMasked: false,
      };
    });
    return cloned;
  }

  _decryptRecordFields(record) {
    if (!record || !Array.isArray(record.fields)) return record;
    const cloned = JSON.parse(JSON.stringify(record));
    cloned.fields = cloned.fields.map((f) => {
      const isSensitive = this.encryption.isSensitiveField(f);
      if (isSensitive && f.encrypted && f.value) {
        try {
          return {
            ...f,
            value: this.encryption.decrypt(f.value),
            isMasked: false,
          };
        } catch {
          return {
            ...f,
            value: MASKED_PLACEHOLDER,
            isMasked: true,
            decryptionError: true,
          };
        }
      }
      return {
        ...f,
        isMasked: false,
      };
    });
    return cloned;
  }
}

module.exports = {
  VaultService,
  SUPPORTED_FIELD_TYPES,
  MASKED_PLACEHOLDER,
};
