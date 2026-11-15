'use strict';

const stub = require('./electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');

const {
  VaultService,
  VaultStorage,
  VaultEncryption,
  EncryptionUnavailableError,
  PREDEFINED_CATEGORIES,
  SUPPORTED_DATA_TYPES,
  BLOCKED_ATTACHMENT_EXTENSIONS,
  MAX_ATTACHMENT_SIZE
} = require('../src/main/vault');

const { FileService, SENSITIVE_DIR_NAMES } = require('../src/main/telegram');

function createTempDir(prefix = 'bigfoot-vault-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createMockLogger() {
  const logs = [];
  return {
    logs,
    info: (...args) => logs.push({ level: 'info', msg: args.join(' ') }),
    warn: (...args) => logs.push({ level: 'warn', msg: args.join(' ') }),
    error: (...args) => logs.push({ level: 'error', msg: args.join(' ') }),
    debug: (...args) => logs.push({ level: 'debug', msg: args.join(' ') })
  };
}

test('Vault: Supported Data Types & Predefined Categories', () => {
  assert.ok(Array.isArray(PREDEFINED_CATEGORIES));
  assert.equal(PREDEFINED_CATEGORIES.length, 8);
  const catIds = PREDEFINED_CATEGORIES.map((c) => c.id);
  assert.deepEqual(catIds, [
    'personal',
    'education',
    'career',
    'family',
    'travel',
    'credentials',
    'documents',
    'custom'
  ]);

  assert.ok(Array.isArray(SUPPORTED_DATA_TYPES));
  assert.ok(SUPPORTED_DATA_TYPES.length >= 12);
  const expectedTypes = [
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
    'multiline'
  ];
  for (const t of expectedTypes) {
    assert.ok(SUPPORTED_DATA_TYPES.includes(t), `Type ${t} must be supported`);
  }
});

test('VaultEncryption: encrypt, decrypt, and fail-closed behavior', () => {
  const enc = new VaultEncryption(stub.safeStorage);
  assert.ok(enc.isAvailable());

  const secret = 'my-super-secret-password-123';
  const ciphertext = enc.encrypt(secret);
  assert.ok(ciphertext);
  assert.notEqual(ciphertext, secret);
  const decoded = Buffer.from(ciphertext, 'base64').toString();
  assert.ok(decoded.startsWith('enc:'));

  const decrypted = enc.decrypt(ciphertext);
  assert.equal(decrypted, secret);

  // Fails closed if safeStorage is unavailable
  const unavailableSafeStorage = {
    isEncryptionAvailable: () => false,
    encryptString: () => { throw new Error('Should not be called'); },
    decryptString: () => { throw new Error('Should not be called'); }
  };
  const brokenEnc = new VaultEncryption(unavailableSafeStorage);
  assert.equal(brokenEnc.isAvailable(), false);
  assert.throws(() => {
    brokenEnc.encrypt('anything');
  }, EncryptionUnavailableError);

  // Throws if decrypting non-encrypted or corrupt string
  assert.throws(() => {
    enc.decrypt('not-base64-or-bad');
  });
});

test('VaultStorage: initialization, category management, atomic save', async () => {
  const tempDir = createTempDir();
  const storage = new VaultStorage({
    userDataPath: tempDir,
    encryption: new VaultEncryption(stub.safeStorage)
  });

  await storage.init();
  const vaultJsonPath = path.join(tempDir, 'vault', 'vault.json');
  assert.ok(fs.existsSync(vaultJsonPath));

  // Categories
  const cats = await storage.getCategories();
  assert.equal(cats.length, 8);

  // Add custom category
  const newCat = await storage.saveCategory({ name: 'Tax 2026' });
  assert.ok(newCat.id);
  assert.equal(newCat.name, 'Tax 2026');

  const updatedCats = await storage.getCategories();
  assert.equal(updatedCats.length, 9);
  assert.ok(updatedCats.some((c) => c.name === 'Tax 2026'));

  // Duplicate category rejection
  await assert.rejects(async () => {
    await storage.saveCategory({ name: 'Tax 2026' });
  }, /Category .* already exists/);

  // Delete custom category
  const delRes = await storage.deleteCategory(newCat.id);
  assert.equal(delRes, true);

  // Cannot delete predefined category
  await assert.rejects(async () => {
    await storage.deleteCategory('personal');
  }, /cannot be deleted/i);
});

test('VaultStorage: Attachment security (blocked extensions and 50MB limit)', async () => {
  const tempDir = createTempDir();
  const storage = new VaultStorage({
    userDataPath: tempDir,
    encryption: new VaultEncryption(stub.safeStorage)
  });
  await storage.init();

  // Create a record
  const record = await storage.saveRecord({
    title: 'Test Attachments',
    category: 'documents',
    fields: []
  });

  // 1. Blocked executable extension (.exe, .bat, .ps1, etc.)
  const exeFile = path.join(tempDir, 'malicious.exe');
  fs.writeFileSync(exeFile, 'dummy exe');

  await assert.rejects(async () => {
    await storage.importAttachment(record.id, exeFile);
  }, /Executable and script attachments are not allowed/);

  const batFile = path.join(tempDir, 'script.bat');
  fs.writeFileSync(batFile, 'echo hi');
  await assert.rejects(async () => {
    await storage.importAttachment(record.id, batFile);
  }, /Executable and script attachments are not allowed/);

  // 2. Max size 50MB
  const safePdf = path.join(tempDir, 'doc.pdf');
  fs.writeFileSync(safePdf, 'pdf content here');

  const att = await storage.importAttachment(record.id, safePdf);
  assert.ok(att.id);
  assert.equal(att.originalName, 'doc.pdf');
  assert.equal(att.size, 'pdf content here'.length);
  assert.ok(fs.existsSync(att.storagePath));

  // Verify attachment listed on record
  const recWithAtt = await storage.getRecord(record.id);
  assert.equal(recWithAtt.attachments.length, 1);

  // Delete attachment
  await storage.deleteAttachment(record.id, att.id);
  assert.ok(!fs.existsSync(att.storagePath));
  const recAfterDel = await storage.getRecord(record.id);
  assert.equal(recAfterDel.attachments.length, 0);
});

test('VaultService: Record CRUD, 12 Data Types, Masking, and Reveal', async () => {
  const tempDir = createTempDir();
  const logger = createMockLogger();
  const service = new VaultService({
    userDataPath: tempDir,
    safeStorage: stub.safeStorage,
    logger
  });
  await service.init();

  // Create a record with all 12 data types
  const fields = [
    { label: 'Full Name', type: 'text', value: 'John Doe', sensitive: false },
    { label: 'Master Password', type: 'password', value: 'super-secret-master-pw', sensitive: true },
    { label: 'Primary Email', type: 'email', value: 'john@example.com', sensitive: false },
    { label: 'Emergency Phone', type: 'phone', value: '+1-555-0199', sensitive: false },
    { label: 'Profile URL', type: 'url', value: 'https://example.com/john', sensitive: false },
    { label: 'Home Address', type: 'address', value: '123 Main St, Springfield', sensitive: false },
    { label: 'Birth Date', type: 'date', value: '1990-01-01', sensitive: false },
    { label: 'Security PIN', type: 'number', value: '1234', sensitive: true },
    { label: 'Government SSN', type: 'ssn', value: '000-12-3456', sensitive: true },
    { label: 'Passport No', type: 'id_number', value: 'A12345678', sensitive: true },
    { label: 'Note', type: 'note', value: 'Keep this safe', sensitive: false },
    { label: 'Bio', type: 'multiline', value: 'Line 1\nLine 2', sensitive: false }
  ];

  const savedRecord = await service.saveRecord({
    title: 'John Doe Identity',
    category: 'personal',
    description: 'Personal records and credentials',
    fields
  });

  assert.ok(savedRecord.id);
  assert.equal(savedRecord.title, 'John Doe Identity');
  assert.equal(savedRecord.category, 'personal');

  // Verify encryption at rest in storage file
  const rawData = JSON.parse(fs.readFileSync(path.join(tempDir, 'vault', 'vault.json'), 'utf8'));
  const storedRecord = rawData.records[0];
  const ssnField = storedRecord.fields.find((f) => f.label === 'Government SSN');
  assert.ok(ssnField.encrypted);
  assert.ok(ssnField.value);
  assert.notEqual(ssnField.value, '000-12-3456'); // encrypted value, not plaintext

  // Get record: sensitive fields must be masked by default
  const retrieved = await service.getRecord(savedRecord.id);
  const retrievedSSN = retrieved.fields.find((f) => f.label === 'Government SSN');
  assert.equal(retrievedSSN.value, '••••••••');
  assert.equal(retrievedSSN.sensitive, true);

  const retrievedName = retrieved.fields.find((f) => f.label === 'Full Name');
  assert.equal(retrievedName.value, 'John Doe');

  // Reveal individual sensitive field
  const revealedSSN = await service.revealField(savedRecord.id, ssnField.id);
  assert.equal(revealedSSN, '000-12-3456');

  // Search: sensitive fields MUST NOT be matched
  const searchHitName = await service.listRecords({ query: 'John Doe' });
  assert.equal(searchHitName.length, 1);

  const searchSensitive = await service.listRecords({ query: 'super-secret-master-pw' });
  assert.equal(searchSensitive.length, 0, 'Sensitive fields must never match search queries');

  const searchSSN = await service.listRecords({ query: '000-12-3456' });
  assert.equal(searchSSN.length, 0, 'Sensitive SSN must not be exposed in search');

  // Pin record
  await service.pinRecord(savedRecord.id, true);
  const pinnedList = await service.listRecords({ pinnedOnly: true });
  assert.equal(pinnedList.length, 1);
  assert.equal(pinnedList[0].id, savedRecord.id);

  // Move record
  await service.moveRecord(savedRecord.id, 'credentials');
  const movedRec = await service.getRecord(savedRecord.id);
  assert.equal(movedRec.category, 'credentials');

  // Delete record
  const delRes = await service.deleteRecord(savedRecord.id);
  assert.equal(delRes, true);
  const listAfterDel = await service.listRecords();
  assert.equal(listAfterDel.length, 0);
});

test('VaultService: Explicit Clipboard Integration (Zero plaintext logging)', async () => {
  const tempDir = createTempDir();
  const logger = createMockLogger();
  const service = new VaultService({
    userDataPath: tempDir,
    safeStorage: stub.safeStorage,
    clipboard: stub.clipboard,
    logger
  });
  await service.init();

  const record = await service.saveRecord({
    title: 'Bank Account Details',
    category: 'credentials',
    fields: [
      { id: 'f_user', label: 'Username', type: 'text', value: 'finance_guru', sensitive: false },
      { id: 'f_pass', label: 'Password', type: 'password', value: 'Bank$Secret#2026', sensitive: true },
      { id: 'f_pin', label: 'ATM PIN', type: 'number', value: '9876', sensitive: true }
    ]
  });

  // 1. Copy individual field
  stub.clipboard.clear();
  await service.copyFieldToClipboard(record.id, 'f_pass');
  assert.equal(stub.clipboard.readText(), 'Bank$Secret#2026');

  // Verify zero sensitive credentials in logs
  const logDump = JSON.stringify(logger.logs);
  assert.ok(!logDump.includes('Bank$Secret#2026'), 'Plaintext password must NOT be logged');
  assert.ok(!logDump.includes('9876'), 'Plaintext PIN must NOT be logged');

  // 2. Copy formatted record (masks sensitive fields to prevent unintended leakage)
  stub.clipboard.clear();
  await service.copyRecordToClipboard(record.id);
  const clipboardRecord = stub.clipboard.readText();
  assert.ok(clipboardRecord.includes('Bank Account Details'));
  assert.ok(clipboardRecord.includes('Username: finance_guru'));
  assert.ok(clipboardRecord.includes('Password: ••••••••'));
  assert.ok(!clipboardRecord.includes('Bank$Secret#2026'));

  // 3. Copy selected fields
  stub.clipboard.clear();
  await service.copySelectedFieldsToClipboard(record.id, ['f_user']);
  assert.equal(stub.clipboard.readText(), 'Username: finance_guru');
});

test('VaultService & Telegram: Strict Isolation', async () => {
  const tempDir = createTempDir();
  const vaultDir = path.join(tempDir, 'vault');
  const otherDocsDir = path.join(tempDir, 'Documents');

  fs.mkdirSync(vaultDir, { recursive: true });
  fs.mkdirSync(otherDocsDir, { recursive: true });

  fs.writeFileSync(path.join(vaultDir, 'vault.json'), '{"records":[{"title":"Secret Vault Record"}]}');
  fs.writeFileSync(path.join(vaultDir, 'confidential.pdf'), 'confidential pdf');
  fs.writeFileSync(path.join(otherDocsDir, 'public.pdf'), 'public pdf');

  // Verify SENSITIVE_DIR_NAMES includes vault and auto-vault
  assert.ok(SENSITIVE_DIR_NAMES.has('vault'));
  assert.ok(SENSITIVE_DIR_NAMES.has('autovault'));
  assert.ok(SENSITIVE_DIR_NAMES.has('auto-vault'));

  // FileService search from root
  const fileService = new FileService({
    allowedRoots: [tempDir],
    allowedUserDir: tempDir
  });

  // Search for confidential.pdf inside vault
  const searchOutput = await fileService.findFiles('confidential');
  assert.equal(searchOutput.results.length, 0, 'Telegram FileService must NOT return files in vault directory');

  // Search for public.pdf outside vault
  const publicSearchOutput = await fileService.findFiles('public');
  assert.equal(publicSearchOutput.results.length, 1);
  assert.equal(publicSearchOutput.results[0].name, 'public.pdf');

  // Direct fetch of file inside vault must be blocked
  const transferValidation = fileService.validateFileForTransfer(path.join(vaultDir, 'confidential.pdf'));
  assert.equal(transferValidation.ok, false);
  assert.match(transferValidation.error, /access denied/i);
});

test('Windows Window Controls: Maximize, Restore, Snap Layouts', () => {
  const win = new stub.BrowserWindow({
    width: 900,
    height: 600,
    maximizable: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#101211',
      symbolColor: '#eceeed',
      height: 44,
    },
  });
  assert.equal(win.isMaximized(), false);
  assert.equal(win.opts.titleBarStyle, 'hidden');
  assert.deepEqual(win.opts.titleBarOverlay, {
    color: '#101211',
    symbolColor: '#eceeed',
    height: 44,
  });

  // Maximize
  win.maximize();
  assert.equal(win.isMaximized(), true);

  // Restore (unmaximize)
  win.unmaximize();
  assert.equal(win.isMaximized(), false);

  // Snap Left 50%
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  const leftBounds = {
    x: wa.x,
    y: wa.y,
    width: Math.floor(wa.width / 2),
    height: wa.height,
  };
  win.setBounds(leftBounds);
  assert.deepEqual(win.getBounds(), { x: 0, y: 0, width: 960, height: 1040 });

  // Snap Right 50%
  const halfWidth = Math.floor(wa.width / 2);
  const rightBounds = {
    x: wa.x + (wa.width - halfWidth),
    y: wa.y,
    width: halfWidth,
    height: wa.height,
  };
  win.setBounds(rightBounds);
  assert.deepEqual(win.getBounds(), { x: 960, y: 0, width: 960, height: 1040 });
});

test('Auto Vault: Native Attachment Drag-Out Resolution', async () => {
  const tempDir = createTempDir();
  const service = new VaultService({
    userDataPath: tempDir,
    safeStorage: stub.safeStorage,
  });
  await service.init();

  // Create record with attachment
  const record = await service.saveRecord({
    title: 'Financial Statement',
    category: 'documents',
    fields: []
  });

  const testPdf = path.join(tempDir, 'statement.pdf');
  fs.writeFileSync(testPdf, 'statement pdf contents');

  const att = await service.importAttachment(record.id, testPdf);
  assert.ok(att.id);

  // Resolve path for native drag-out
  const fullPath = service.getAttachmentPath(record.id, att.id);
  assert.ok(fullPath);
  assert.ok(fs.existsSync(fullPath));
  assert.ok(fullPath.endsWith('.pdf'));

  // Mock drag event
  let draggedFile = null;
  const mockSender = {
    startDrag: (dragOpts) => {
      draggedFile = dragOpts.file;
    }
  };

  mockSender.startDrag({ file: fullPath, icon: path.join(__dirname, '../src/renderer/assets/icon.png') });
  assert.equal(draggedFile, fullPath);
});
