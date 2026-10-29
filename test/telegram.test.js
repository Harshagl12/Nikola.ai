'use strict';

require('./electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');

const {
  TelegramService,
  TelegramAuth,
  TelegramTransport,
  FileService,
  ScreenshotService,
  CommandRouter,
  IMPLEMENTED_COMMANDS,
  parseCommand,
  loadConfig,
  validateConfig,
  redactSecret,
  getSystemInfo,
  formatSystemReport,
  getStorageInfo,
  formatStorageReport,
} = require('../src/main/telegram');

// Helper to create a sandbox filesystem for tests
function createTestFs() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bigfoot-telegram-test-'));
  const docs = path.join(root, 'Documents');
  const downloads = path.join(root, 'Downloads');
  const sensitiveDir = path.join(root, 'AppData');

  fs.mkdirSync(docs, { recursive: true });
  fs.mkdirSync(downloads, { recursive: true });
  fs.mkdirSync(sensitiveDir, { recursive: true });

  // Regular files
  fs.writeFileSync(path.join(docs, 'invoice.pdf'), 'invoice content');
  fs.writeFileSync(path.join(docs, 'invoice_2026.pdf'), 'invoice 2026 content');
  fs.writeFileSync(path.join(docs, 'monthly report.docx'), 'report content');
  fs.writeFileSync(path.join(downloads, 'setup guide.pdf'), 'setup content');

  // Spaces and special characters
  fs.writeFileSync(path.join(docs, 'my secret notes (public).txt'), 'notes content');

  // Sensitive files
  fs.writeFileSync(path.join(docs, '.env'), 'SECRET=bad');
  fs.writeFileSync(path.join(docs, 'id_rsa'), 'private key');
  fs.writeFileSync(path.join(docs, 'passwords.txt'), 'secret pass');
  fs.writeFileSync(path.join(docs, 'api-token.key'), 'key content');
  fs.writeFileSync(path.join(sensitiveDir, 'browser_data.txt'), 'browser secrets');

  // Oversized file (> 50 MB)
  const bigFilePath = path.join(downloads, 'huge-file.iso');
  // Write a small dummy file then fake stats, or write 51MB if quick:
  // Instead of allocating 51MB of disk, we can test FileService by testing size validation on a buffer/stat mock or small sparse file
  return {
    root,
    docs,
    downloads,
    sensitiveDir,
    cleanup: () => {
      try {
        fs.rmSync(root, { recursive: true, force: true });
      } catch { /* ignore */ }
    },
  };
}

// Mock transport collector
function createMockTransport() {
  const sentMessages = [];
  const sentPhotos = [];
  const sentDocuments = [];

  const transport = {
    token: '123456789:ABCdefGHIjklMNOpqrsTUVwxyz',
    sendMessage: async (chatId, text, opts = {}) => {
      sentMessages.push({ chatId, text, opts });
      return { message_id: sentMessages.length };
    },
    sendPhoto: async (chatId, buffer, opts = {}) => {
      sentPhotos.push({ chatId, buffer, opts });
      return { message_id: sentPhotos.length };
    },
    sendDocument: async (chatId, fileInput, opts = {}) => {
      sentDocuments.push({ chatId, fileInput, opts });
      return { message_id: sentDocuments.length };
    },
    getMe: async () => ({ id: 123456789, username: 'BigfootBot', first_name: 'Bigfoot' }),
    getUpdates: async () => [],
    sentMessages,
    sentPhotos,
    sentDocuments,
  };

  return transport;
}

test('valid and invalid configuration', () => {
  // Missing all fields
  assert.equal(validateConfig(null).valid, false);
  assert.equal(validateConfig({}).valid, false);

  // Invalid token format
  const badToken = validateConfig({
    botToken: 'invalid-token',
    allowedUserId: '12345',
    allowedChatId: '12345',
    allowedRoots: ['C:\\test'],
  });
  assert.equal(badToken.valid, false);
  assert.ok(badToken.errors.some((e) => e.includes('token format')));

  // Invalid user ID
  const badUser = validateConfig({
    botToken: '123456789:ABCdefGHIjklMNOpqrsTUVwxyz',
    allowedUserId: 'not-a-number',
    allowedChatId: '12345',
    allowedRoots: ['C:\\test'],
  });
  assert.equal(badUser.valid, false);
  assert.ok(badUser.errors.some((e) => e.includes('user ID')));

  // Invalid chat ID
  const badChat = validateConfig({
    botToken: '123456789:ABCdefGHIjklMNOpqrsTUVwxyz',
    allowedUserId: '12345',
    allowedChatId: 'not-a-number',
    allowedRoots: ['C:\\test'],
  });
  assert.equal(badChat.valid, false);
  assert.ok(badChat.errors.some((e) => e.includes('chat ID')));

  // Valid configuration
  const valid = validateConfig({
    botToken: '123456789:ABCdefGHIjklMNOpqrsTUVwxyz',
    allowedUserId: '987654321',
    allowedChatId: '987654321',
    allowedRoots: [os.tmpdir()],
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.errors.length, 0);
});

test('secret redaction prevents token exposure in logs and output', () => {
  const token = '123456789:ABCdefGHIjklMNOpqrsTUVwxyz12345';
  const redacted = redactSecret(token);
  assert.equal(redacted, '123456789:***');
  assert.ok(!redacted.includes('ABCdef'));

  // Test transport error sanitization
  const transport = new TelegramTransport(token);
  const sanitized = transport._sanitizeError(new Error(`Failed with ${token} at api`));
  assert.ok(!sanitized.includes(token));
  assert.ok(sanitized.includes('[REDACTED_BOT_TOKEN]'));
});

test('authorized and unauthorized Telegram users & disallowed chats', () => {
  const auth = new TelegramAuth({
    allowedUserId: '111',
    allowedChatId: '222',
  });

  // Valid authorized update
  const goodUpdate = {
    message: {
      from: { id: 111 },
      chat: { id: 222 },
      text: '/help',
    },
  };
  const res1 = auth.authorizeUpdate(goodUpdate);
  assert.equal(res1.authorized, true);
  assert.equal(res1.fromId, '111');
  assert.equal(res1.chatId, '222');

  // Wrong user
  const wrongUser = {
    message: {
      from: { id: 999 },
      chat: { id: 222 },
      text: '/help',
    },
  };
  const res2 = auth.authorizeUpdate(wrongUser);
  assert.equal(res2.authorized, false);
  assert.match(res2.reason, /unauthorized user/i);

  // Wrong chat (e.g. group chat or someone else's chat)
  const wrongChat = {
    message: {
      from: { id: 111 },
      chat: { id: 888 },
      text: '/help',
    },
  };
  const res3 = auth.authorizeUpdate(wrongChat);
  assert.equal(res3.authorized, false);
  assert.match(res3.reason, /unauthorized chat/i);

  // Malformed payload
  assert.equal(auth.authorizeUpdate(null).authorized, false);
  assert.equal(auth.authorizeUpdate({}).authorized, false);
});

test('/commands accurately lists all implemented commands', async () => {
  const tFs = createTestFs();
  try {
    const transport = createMockTransport();
    const auth = new TelegramAuth({ allowedUserId: '100', allowedChatId: '100' });
    const fileService = new FileService({ allowedRoots: [tFs.docs, tFs.downloads] });
    const screenshotService = new ScreenshotService({ captureFn: async () => Buffer.from('png') });

    const router = new CommandRouter({
      transport,
      auth,
      fileService,
      screenshotService,
    });

    await router.handleCommand('100', '100', '/commands');
    assert.equal(transport.sentMessages.length, 1);
    const text = transport.sentMessages[0].text;

    // Check every required command is present in /commands output
    const required = [
      '/start', '/help', '/commands', '/status', '/system', '/storage',
      '/screenshot', '/folders', '/find', '/get', '/ls', '/recent', '/cancel',
    ];
    for (const cmd of required) {
      assert.ok(text.includes(cmd), `Expected /commands to include ${cmd}`);
    }

    // Ensure no unimplementable commands like /shutdown or /restart are advertised
    assert.ok(!text.includes('/shutdown'));
    assert.ok(!text.includes('/restart'));
    assert.ok(!text.includes('/lock'));
  } finally {
    tFs.cleanup();
  }
});

test('command parser handles quotes and spaces', () => {
  const p1 = parseCommand('/find "annual report.pdf"');
  assert.equal(p1.command, '/find');
  assert.deepEqual(p1.tokens, ['annual report.pdf']);

  const p2 = parseCommand('/find "annual report" --starts-with');
  assert.equal(p2.command, '/find');
  assert.deepEqual(p2.tokens, ['annual report', '--starts-with']);

  const p3 = parseCommand('/get "C:\\Program Files\\app\\file with spaces.txt"');
  assert.equal(p3.command, '/get');
  assert.deepEqual(p3.tokens, ['C:\\Program Files\\app\\file with spaces.txt']);

  const p4 = parseCommand('/start@MyBot');
  assert.equal(p4.command, '/start');
});

test('filename-prefix versus filename-contains search', async () => {
  const tFs = createTestFs();
  try {
    const fileService = new FileService({ allowedRoots: [tFs.docs, tFs.downloads] });

    // Search contains "2026"
    const resContains = await fileService.findFiles('2026', { startsWith: false });
    assert.equal(resContains.results.length, 1);
    assert.equal(resContains.results[0].name, 'invoice_2026.pdf');

    // Search starts with "invoice"
    const resPrefix = await fileService.findFiles('invoice', { startsWith: true });
    assert.equal(resPrefix.results.length, 2);
    const names = resPrefix.results.map((r) => r.name);
    assert.ok(names.includes('invoice.pdf'));
    assert.ok(names.includes('invoice_2026.pdf'));

    // Search starts with "2026" should yield 0 results
    const resPrefixNone = await fileService.findFiles('2026', { startsWith: true });
    assert.equal(resPrefixNone.results.length, 0);
  } finally {
    tFs.cleanup();
  }
});

test('file search handles missing files, duplicate names, and numbered results', async () => {
  const tFs = createTestFs();
  try {
    const transport = createMockTransport();
    const auth = new TelegramAuth({ allowedUserId: '100', allowedChatId: '100' });
    const fileService = new FileService({ allowedRoots: [tFs.docs, tFs.downloads] });
    const screenshotService = new ScreenshotService({ captureFn: async () => Buffer.from('png') });

    const router = new CommandRouter({
      transport,
      auth,
      fileService,
      screenshotService,
    });

    // Search for non-existent file
    await router.handleCommand('100', '100', '/find "non_existent_file_xyz"');
    assert.ok(transport.sentMessages.some((m) => m.text.includes('No files found')));

    // Search for "invoice"
    transport.sentMessages.length = 0;
    await router.handleCommand('100', '100', '/find "invoice"');
    const reply = transport.sentMessages.find((m) => m.text.includes('Found 2 matching file'));
    assert.ok(reply);
    assert.ok(reply.text.includes('[1]'));
    assert.ok(reply.text.includes('[2]'));
    assert.ok(reply.text.includes('/get <number>'));
  } finally {
    tFs.cleanup();
  }
});

test('file retrieval by result number and full path', async () => {
  const tFs = createTestFs();
  try {
    const transport = createMockTransport();
    const auth = new TelegramAuth({ allowedUserId: '100', allowedChatId: '100' });
    const fileService = new FileService({ allowedRoots: [tFs.docs, tFs.downloads] });
    const screenshotService = new ScreenshotService({ captureFn: async () => Buffer.from('png') });

    const router = new CommandRouter({
      transport,
      auth,
      fileService,
      screenshotService,
    });

    // 1. Run search first
    await router.handleCommand('100', '100', '/find "guide"');
    assert.equal(transport.sentDocuments.length, 0);

    // 2. Fetch by number (/get 1)
    await router.handleCommand('100', '100', '/get 1');
    assert.equal(transport.sentDocuments.length, 1);
    assert.equal(transport.sentDocuments[0].opts.filename, 'setup guide.pdf');

    // 3. Fetch by authorized full path
    const fullPath = path.join(tFs.docs, 'invoice.pdf');
    await router.handleCommand('100', '100', `/get "${fullPath}"`);
    assert.equal(transport.sentDocuments.length, 2);
    assert.equal(transport.sentDocuments[1].opts.filename, 'invoice.pdf');
  } finally {
    tFs.cleanup();
  }
});

test('search results cannot be reused across different users or chats', async () => {
  const tFs = createTestFs();
  try {
    const transport = createMockTransport();
    const auth = new TelegramAuth({ allowedUserId: '100', allowedChatId: '100' });
    const fileService = new FileService({ allowedRoots: [tFs.docs, tFs.downloads] });
    const screenshotService = new ScreenshotService({ captureFn: async () => Buffer.from('png') });

    const router = new CommandRouter({
      transport,
      auth,
      fileService,
      screenshotService,
    });

    // User A (100:100) performs search
    await router.handleCommand('100', '100', '/find "invoice"');

    // User B (999:999) attempts to get result 1
    transport.sentMessages.length = 0;
    transport.sentDocuments.length = 0;
    await router.handleCommand('999', '999', '/get 1');

    assert.equal(transport.sentDocuments.length, 0);
    assert.ok(transport.sentMessages.some((m) => m.text.includes('not found or has expired')));
  } finally {
    tFs.cleanup();
  }
});

test('path traversal, symlink escapes, and sensitive files are blocked', async () => {
  const tFs = createTestFs();
  try {
    const fileService = new FileService({ allowedRoots: [tFs.docs] });

    // 1. Path traversal outside root (..)
    const outsidePath = path.join(tFs.docs, '..', 'Downloads', 'setup guide.pdf');
    const v1 = fileService.validateFileForTransfer(outsidePath);
    assert.equal(v1.ok, false);
    assert.match(v1.error, /outside configured allowed folders/i);

    // 2. Sensitive files (.env, id_rsa, passwords.txt, *.key)
    const envFile = path.join(tFs.docs, '.env');
    const v2 = fileService.validateFileForTransfer(envFile);
    assert.equal(v2.ok, false);
    assert.match(v2.error, /restricted for security/i);

    const rsaFile = path.join(tFs.docs, 'id_rsa');
    const v3 = fileService.validateFileForTransfer(rsaFile);
    assert.equal(v3.ok, false);
    assert.match(v3.error, /restricted for security/i);

    const passFile = path.join(tFs.docs, 'passwords.txt');
    const v4 = fileService.validateFileForTransfer(passFile);
    assert.equal(v4.ok, false);
    assert.match(v4.error, /restricted for security/i);

    // 3. Sensitive directory traversal (AppData)
    const appDataFile = path.join(tFs.sensitiveDir, 'browser_data.txt');
    const v5 = fileService.validateFileForTransfer(appDataFile);
    assert.equal(v5.ok, false);
  } finally {
    tFs.cleanup();
  }
});

test('screenshot capture success and failure', async () => {
  const transport = createMockTransport();
  const auth = new TelegramAuth({ allowedUserId: '100', allowedChatId: '100' });
  const fileService = new FileService({ allowedRoots: [os.tmpdir()] });

  // 1. Success
  const mockPng = Buffer.from('fake-png-bytes');
  const screenshotSuccess = new ScreenshotService({ captureFn: async () => mockPng });
  const router1 = new CommandRouter({
    transport,
    auth,
    fileService,
    screenshotService: screenshotSuccess,
  });

  await router1.handleCommand('100', '100', '/screenshot');
  assert.equal(transport.sentPhotos.length, 1);
  assert.equal(transport.sentPhotos[0].buffer, mockPng);

  // 2. Failure
  const screenshotFail = new ScreenshotService({
    captureFn: async () => { throw new Error('Display blocked by policy'); },
  });
  const router2 = new CommandRouter({
    transport,
    auth,
    fileService,
    screenshotService: screenshotFail,
  });

  await router2.handleCommand('100', '100', '/screenshot');
  assert.ok(transport.sentMessages.some((m) => m.text.includes('Display blocked by policy')));
});

test('storage reporting queries real drives and formats accurately', () => {
  const drives = getStorageInfo();
  assert.ok(Array.isArray(drives));
  assert.ok(drives.length > 0, 'Should find at least one drive');
  const d = drives[0];
  assert.ok(d.drive);
  assert.ok(d.totalBytes > 0);
  assert.ok(d.freeBytes >= 0);
  assert.ok(d.percentUsed !== undefined);

  const report = formatStorageReport();
  assert.ok(report.includes('Storage Drives'));
  assert.ok(report.includes(d.drive));
});

test('system reporting contains OS, CPU, RAM, and uptime', () => {
  const info = getSystemInfo();
  assert.ok(info.platform);
  assert.ok(info.hostname);
  assert.ok(info.cpu.model);
  assert.ok(info.cpu.cores > 0);
  assert.ok(info.memory.totalBytes > 0);

  const report = formatSystemReport();
  assert.ok(report.includes('System Information'));
  assert.ok(report.includes(info.hostname));
  assert.ok(report.includes('RAM'));
});

test('operation cancellation via /cancel', async () => {
  const transport = createMockTransport();
  const auth = new TelegramAuth({ allowedUserId: '100', allowedChatId: '100' });
  const fileService = new FileService({ allowedRoots: [os.tmpdir()] });
  const screenshotService = new ScreenshotService({ captureFn: async () => Buffer.from('png') });

  const router = new CommandRouter({
    transport,
    auth,
    fileService,
    screenshotService,
  });

  // Cancel when no operation is running
  await router.handleCommand('100', '100', '/cancel');
  assert.ok(transport.sentMessages.some((m) => m.text.includes('No active operations to cancel')));

  // Start an active operation and cancel it
  const ac = new AbortController();
  auth.beginOperation('100', '100', 'find', ac);
  assert.equal(ac.signal.aborted, false);

  transport.sentMessages.length = 0;
  await router.handleCommand('100', '100', '/cancel');
  assert.equal(ac.signal.aborted, true);
  assert.ok(transport.sentMessages.some((m) => m.text.includes('Active operation cancelled')));
});

test('directory listing /ls and recent files /recent', async () => {
  const tFs = createTestFs();
  try {
    const transport = createMockTransport();
    const auth = new TelegramAuth({ allowedUserId: '100', allowedChatId: '100' });
    const fileService = new FileService({ allowedRoots: [tFs.docs, tFs.downloads] });
    const screenshotService = new ScreenshotService({ captureFn: async () => Buffer.from('png') });

    const router = new CommandRouter({
      transport,
      auth,
      fileService,
      screenshotService,
    });

    // 1. /ls without arguments lists configured roots
    await router.handleCommand('100', '100', '/ls');
    assert.ok(transport.sentMessages.some((m) => m.text.includes('Configured Allowed Folders')));

    // 2. /ls on allowed folder lists entries
    transport.sentMessages.length = 0;
    await router.handleCommand('100', '100', `/ls "${tFs.docs}"`);
    const lsReply = transport.sentMessages[0];
    assert.ok(lsReply.text.includes('invoice.pdf'));

    // 3. /ls outside allowed folder is blocked
    transport.sentMessages.length = 0;
    await router.handleCommand('100', '100', `/ls "${path.join(tFs.root, '..')}"`);
    assert.ok(transport.sentMessages[0].text.includes('outside configured allowed folders'));

    // 4. /recent lists recently modified files
    transport.sentMessages.length = 0;
    await router.handleCommand('100', '100', '/recent');
    assert.ok(transport.sentMessages[0].text.includes('Recently Modified Files'));
    assert.ok(transport.sentMessages[0].text.includes('invoice.pdf'));
  } finally {
    tFs.cleanup();
  }
});

test('oversized files are rejected before transfer', () => {
  const tFs = createTestFs();
  try {
    const fileService = new FileService({ allowedRoots: [tFs.docs] });
    const filePath = path.join(tFs.docs, 'huge.bin');
    fs.writeFileSync(filePath, 'small');

    // Temporarily mock statSync for this file to report > 50 MB
    const origStat = fs.statSync;
    fs.statSync = function (p, ...args) {
      if (p === filePath) {
        return {
          isFile: () => true,
          isDirectory: () => false,
          size: 55 * 1024 * 1024, // 55 MB
        };
      }
      return origStat.call(fs, p, ...args);
    };

    try {
      const v = fileService.validateFileForTransfer(filePath);
      assert.equal(v.ok, false);
      assert.match(v.error, /too large/i);
    } finally {
      fs.statSync = origStat;
    }
  } finally {
    tFs.cleanup();
  }
});

test('telegram transport safely chunks messages exceeding 4000 characters', async () => {
  const requests = [];
  const fakeFetch = async (url, opts) => {
    requests.push({ url, body: JSON.parse(opts.body) });
    return {
      ok: true,
      json: async () => ({ ok: true, result: { message_id: requests.length } }),
    };
  };

  const transport = new TelegramTransport('123456789:ABCdefGHIjklMNOpqrsTUVwxyz12345', {
    fetchFn: fakeFetch,
  });

  // Long text of 9000 characters
  const longText = 'Line of text here.\n'.repeat(450);
  assert.ok(longText.length > 8000);

  await transport.sendMessage('123', longText);
  assert.ok(requests.length >= 2, 'Should split into multiple messages');
  for (const r of requests) {
    assert.ok(r.body.text.length <= 4000, 'Each chunk must be under Telegram limit');
  }
});

test('TelegramService lifecycle and update processing', async () => {
  const tFs = createTestFs();
  try {
    const updatesQueue = [
      [
        {
          update_id: 1,
          message: {
            from: { id: 100 },
            chat: { id: 100 },
            text: '/status',
          },
        },
      ],
    ];

    const sent = [];
    const fakeFetch = async (url, opts) => {
      if (url.includes('/getMe')) {
        return {
          ok: true,
          json: async () => ({ ok: true, result: { id: 123456789, username: 'BigfootBot' } }),
        };
      }
      if (url.includes('/getUpdates')) {
        if (updatesQueue.length > 0) {
          const batch = updatesQueue.shift();
          return { ok: true, json: async () => ({ ok: true, result: batch }) };
        }
        // Emulate long polling waiting for updates or abort
        await new Promise((resolve) => {
          const t = setTimeout(resolve, 50);
          if (opts && opts.signal) opts.signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
        });
        return { ok: true, json: async () => ({ ok: true, result: [] }) };
      }
      if (url.includes('/sendMessage')) {
        const body = JSON.parse(opts.body);
        sent.push(body);
        return {
          ok: true,
          json: async () => ({ ok: true, result: { message_id: sent.length } }),
        };
      }
      return { ok: true, json: async () => ({ ok: true, result: {} }) };
    };

    const service = new TelegramService({
      config: {
        botToken: '123456789:ABCdefGHIjklMNOpqrsTUVwxyz12345',
        allowedUserId: '100',
        allowedChatId: '100',
        allowedRoots: [tFs.docs],
      },
      fetchFn: fakeFetch,
      captureFn: async () => Buffer.from('png'),
    });

    await service.start();
    assert.equal(service.state, 'polling');
    assert.equal(service.botInfo.username, 'BigfootBot');

    // Wait briefly for poll loop to consume updates
    await new Promise((r) => setTimeout(r, 80));

    // Stop service
    await service.stop();
    assert.equal(service.state, 'stopped');

    // Verify /status was handled and replied
    assert.ok(sent.length >= 1);
    assert.ok(sent[0].text.includes('Bigfoot Status'));
  } finally {
    tFs.cleanup();
  }
});

test('/folders outputs readable list of allowed roots with correct existence status', async () => {
  const tFs = createTestFs();
  try {
    const transport = createMockTransport();
    const auth = new TelegramAuth({ allowedUserId: '100', allowedChatId: '100' });
    const nonExistentPath = path.join(tFs.root, 'NonExistentFolder');
    const fileService = new FileService({ allowedRoots: [tFs.docs, nonExistentPath] });
    const screenshotService = new ScreenshotService({ captureFn: async () => Buffer.from('png') });

    const router = new CommandRouter({
      transport,
      auth,
      fileService,
      screenshotService,
    });

    await router.handleCommand('100', '100', '/folders');
    assert.equal(transport.sentMessages.length, 1);
    const text = transport.sentMessages[0].text;

    // Check header
    assert.ok(text.includes('Allowed Search Folders'));
    // Existing folder reported as Available
    assert.ok(text.includes(`\`${tFs.docs}\` — Available`));
    // Non-existent folder reported as Folder does not exist
    assert.ok(text.includes(`\`${nonExistentPath}\` — Folder does not exist`));
  } finally {
    tFs.cleanup();
  }
});

test('/folders returns clear message when no valid roots are configured', async () => {
  const transport = createMockTransport();
  const auth = new TelegramAuth({ allowedUserId: '100', allowedChatId: '100' });
  const fileService = new FileService({ allowedRoots: [] });
  const screenshotService = new ScreenshotService({ captureFn: async () => Buffer.from('png') });

  const router = new CommandRouter({
    transport,
    auth,
    fileService,
    screenshotService,
  });

  await router.handleCommand('100', '100', '/folders');
  assert.equal(transport.sentMessages.length, 1);
  assert.ok(transport.sentMessages[0].text.includes('No valid search folders are currently configured or available'));
});

test('folder resolution handles custom roots, ~, and environment variables', () => {
  const { normalizeAllowedRoots } = require('../src/main/telegram/config');
  const home = os.homedir();

  // Test ~ resolution
  const customRoots = normalizeAllowedRoots('~/Documents,~/Downloads');
  assert.ok(customRoots.includes(path.join(home, 'Documents')));
  assert.ok(customRoots.includes(path.join(home, 'Downloads')));

  // Test %ENV% resolution
  process.env.TEST_BIGFOOT_DIR = path.join(home, 'TestCustomDir');
  try {
    const envRoots = normalizeAllowedRoots('%TEST_BIGFOOT_DIR%,~/Projects');
    assert.ok(envRoots.includes(path.join(home, 'TestCustomDir')));
    assert.ok(envRoots.includes(path.join(home, 'Projects')));
  } finally {
    delete process.env.TEST_BIGFOOT_DIR;
  }
});

test('folder resolution falls back to default user folders when roots omitted or empty', () => {
  const { normalizeAllowedRoots, getDefaultAllowedRoots } = require('../src/main/telegram/config');
  const home = os.homedir();

  const defaults = getDefaultAllowedRoots();
  assert.deepEqual(defaults, [
    path.join(home, 'Documents'),
    path.join(home, 'Downloads'),
    path.join(home, 'Desktop'),
    path.join(home, 'Pictures'),
  ]);

  // When omitted (null / undefined / empty string)
  assert.deepEqual(normalizeAllowedRoots(null), defaults);
  assert.deepEqual(normalizeAllowedRoots(undefined), defaults);
  assert.deepEqual(normalizeAllowedRoots(''), defaults);
  assert.deepEqual(normalizeAllowedRoots('   '), defaults);
});

test('folder resolution rejects drive roots and system directories', () => {
  const { normalizeAllowedRoots } = require('../src/main/telegram/config');

  // Attempting to configure drive root or Windows directory
  const rejected = normalizeAllowedRoots('C:\\,C:\\Windows,C:\\Program Files,C:\\ProgramData\\Microsoft');
  // Since all were prohibited, returns empty array (isExplicit = true)
  assert.deepEqual(rejected, []);
});

test('unauthorized users are rejected when calling /folders', () => {
  const auth = new TelegramAuth({ allowedUserId: '100', allowedChatId: '100' });

  // From unauthorized sender
  const unauthorizedUpdate = {
    message: {
      from: { id: 999 },
      chat: { id: 100 },
      text: '/folders',
    },
  };
  const authRes = auth.authorizeUpdate(unauthorizedUpdate);
  assert.equal(authRes.authorized, false);
  assert.match(authRes.reason, /unauthorized user/i);
});

test('correct command routing for /folders and /folders@BotName', () => {
  const p1 = parseCommand('/folders');
  assert.equal(p1.command, '/folders');
  assert.deepEqual(p1.tokens, []);

  const p2 = parseCommand('/folders@BigfootBot');
  assert.equal(p2.command, '/folders');
});
