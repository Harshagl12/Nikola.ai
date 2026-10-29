'use strict';
// Command parser and router for Telegram Remote Access.
// Only implements and advertises approved commands.

const path = require('path');
const { formatSystemReport, formatStorageReport } = require('./system');

const IMPLEMENTED_COMMANDS = [
  { command: '/start', description: 'Explain setup, authorization status, and safety.' },
  { command: '/help', description: 'Display usage instructions and guidance.' },
  { command: '/commands', description: 'List every currently implemented command with syntax.' },
  { command: '/status', description: 'Report Bigfoot desktop app, Telegram, and local AI readiness.' },
  { command: '/system', description: 'Return Windows operating system, CPU, RAM, and uptime metrics.' },
  { command: '/storage', description: 'Display available drives, capacities, free space, and usage.' },
  { command: '/screenshot', description: 'Capture the desktop on demand and send the image.' },
  { command: '/folders', description: 'List the exact allowed search folders and their availability.' },
  { command: '/find "name"', description: 'Find files containing the text in configured folders.' },
  { command: '/find "name" --starts-with', description: 'Find files beginning with the text in configured folders.' },
  { command: '/get <number>', description: 'Retrieve a file by search result number (e.g. /get 1).' },
  { command: '/get "C:\\path\\file.ext"', description: 'Retrieve a file by full path from allowed folders.' },
  { command: '/ls "path"', description: 'List entries within an allowed directory.' },
  { command: '/recent', description: 'List recently modified files from configured allowed folders.' },
  { command: '/cancel', description: 'Cancel an active search or transfer operation.' },
];

/**
 * Parses a raw command string into command name, raw arguments, and tokens.
 * Handles double and single quotes.
 */
function parseCommand(text) {
  if (!text || typeof text !== 'string' || !text.trim().startsWith('/')) {
    return null;
  }

  const trimmed = text.trim();
  const spaceIdx = trimmed.search(/\s/);
  const rawCmd = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();

  // Strip bot mention e.g. /cmd@botname
  const command = rawCmd.split('@')[0];
  const argsString = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx).trim();

  // Parse arguments handling quotes
  const tokens = [];
  const regex = /[^\s"']+|"([^"]*)"|'([^']*)'/g;
  let match;
  while ((match = regex.exec(argsString)) !== null) {
    if (match[1] !== undefined) tokens.push(match[1]);
    else if (match[2] !== undefined) tokens.push(match[2]);
    else tokens.push(match[0]);
  }

  return { command, argsString, tokens };
}

class CommandRouter {
  /**
   * @param {object} deps
   * @param {object} deps.transport TelegramTransport
   * @param {object} deps.auth TelegramAuth
   * @param {object} deps.fileService FileService
   * @param {object} deps.screenshotService ScreenshotService
   * @param {object} [deps.runtime] LocalRuntime
   * @param {object} [deps.settings] Settings
   * @param {object} [deps.logger] Logger
   * @param {string} [deps.appVersion]
   */
  constructor({
    transport,
    auth,
    fileService,
    screenshotService,
    runtime = null,
    settings = null,
    logger = null,
    appVersion = '1.4.8',
  }) {
    this.transport = transport;
    this.auth = auth;
    this.fileService = fileService;
    this.screenshotService = screenshotService;
    this.runtime = runtime;
    this.settings = settings;
    this.logger = logger;
    this.appVersion = appVersion;
  }

  /**
   * Handles an authorized command update.
   */
  async handleCommand(chatId, fromId, messageText) {
    const parsed = parseCommand(messageText);
    if (!parsed) {
      await this.transport.sendMessage(
        chatId,
        '❓ Unknown command. Send /commands to see available commands or /help for guidance.'
      );
      return;
    }

    const { command, argsString, tokens } = parsed;

    switch (command) {
      case '/start':
        return this._cmdStart(chatId, fromId);
      case '/help':
        return this._cmdHelp(chatId);
      case '/commands':
        return this._cmdCommands(chatId);
      case '/status':
        return this._cmdStatus(chatId);
      case '/system':
        return this._cmdSystem(chatId);
      case '/storage':
        return this._cmdStorage(chatId);
      case '/screenshot':
        return this._cmdScreenshot(chatId, fromId);
      case '/folders':
        return this._cmdFolders(chatId);
      case '/find':
        return this._cmdFind(chatId, fromId, tokens, argsString);
      case '/get':
        return this._cmdGet(chatId, fromId, tokens, argsString);
      case '/ls':
        return this._cmdLs(chatId, tokens, argsString);
      case '/recent':
        return this._cmdRecent(chatId);
      case '/cancel':
        return this._cmdCancel(chatId, fromId);
      default:
        await this.transport.sendMessage(
          chatId,
          `❓ Unrecognized command: \`${command}\`\nSend /commands to see every currently implemented command.`
        );
    }
  }

  async _cmdStart(chatId, fromId) {
    const roots = this.fileService.allowedRoots.map((r) => `  • \`${r}\``).join('\n');
    const text = [
      `👋 *Bigfoot Remote Access*`,
      `You are connected to your Windows Bigfoot desktop installation.`,
      ``,
      `*Authorization:* ✅ Authorized User (\`${fromId}\`)`,
      `*Allowed folders for file retrieval:*`,
      roots || '  • (Default user folders)',
      ``,
      `🔒 *Security Notice:*`,
      `Commands execute securely in the main process. Shell execution, file deletion, and credentials access are strictly prohibited. Files and screenshots sent to Telegram travel over the network to your authorized chat.`,
      ``,
      `Send /commands for syntax and descriptions, or /help for usage guidance.`,
    ].join('\n');
    await this.transport.sendMessage(chatId, text, { parseMode: 'Markdown' });
  }

  async _cmdHelp(chatId) {
    const text = [
      `📖 *Bigfoot Remote Access Help*`,
      ``,
      `*File Retrieval Workflow (Highest Priority):*`,
      `1. Search for a file: \`/find "invoice"\` or \`/find "report" --starts-with\``,
      `2. Results are returned with numbers, sizes, and paths.`,
      `3. Download the file: \`/get 1\` or by full path: \`/get "C:\\path\\file.pdf"\``,
      ``,
      `*System & Screen Commands:*`,
      `• \`/status\` — App and AI model readiness`,
      `• \`/system\` — Windows OS, CPU, RAM and uptime metrics`,
      `• \`/storage\` — Drives and free space`,
      `• \`/screenshot\` — Capture desktop on demand`,
      `• \`/folders\` — Allowed search folders and their availability`,
      `• \`/recent\` — Recently modified files in allowed folders`,
      `• \`/ls "folder"\` — Browse an allowed folder`,
      `• \`/cancel\` — Cancel an active search or transfer`,
      ``,
      `Send /commands to view the complete list of supported commands.`,
    ].join('\n');
    await this.transport.sendMessage(chatId, text, { parseMode: 'Markdown' });
  }

  async _cmdCommands(chatId) {
    const lines = [`📋 *Implemented Telegram Commands*`, ``];
    for (const c of IMPLEMENTED_COMMANDS) {
      lines.push(`• \`${c.command}\`\n  ${c.description}`);
    }
    await this.transport.sendMessage(chatId, lines.join('\n'), { parseMode: 'Markdown' });
  }

  async _cmdStatus(chatId) {
    let aiStatusText = 'Not initialized';
    let providerName = 'local';
    if (this.settings && typeof this.settings.get === 'function') {
      providerName = this.settings.get('provider') || 'local';
    }

    if (this.runtime && typeof this.runtime.status === 'function') {
      const s = this.runtime.status();
      aiStatusText = `${s.label || s.state} (${s.state})`;
    } else {
      aiStatusText = `Configured (${providerName})`;
    }

    const text = [
      `⚡ *Bigfoot Status*`,
      `• *App Version:* Bigfoot v${this.appVersion}`,
      `• *Platform:* Windows (x64)`,
      `• *Telegram Bot:* Active & Connected`,
      `• *AI Provider:* ${providerName}`,
      `• *Local AI Status:* ${aiStatusText}`,
      `• *Allowed Roots:* ${this.fileService.allowedRoots.length} configured`,
    ].join('\n');
    await this.transport.sendMessage(chatId, text, { parseMode: 'Markdown' });
  }

  async _cmdSystem(chatId) {
    const report = formatSystemReport();
    await this.transport.sendMessage(chatId, report, { parseMode: 'Markdown' });
  }

  async _cmdStorage(chatId) {
    const report = formatStorageReport();
    await this.transport.sendMessage(chatId, report, { parseMode: 'Markdown' });
  }

  async _cmdScreenshot(chatId, fromId) {
    await this.transport.sendMessage(chatId, '📸 Capturing screen...');
    try {
      const pngBuffer = await this.screenshotService.captureDesktop();
      await this.transport.sendPhoto(chatId, pngBuffer, {
        caption: 'Desktop screenshot taken on authorized request.',
        filename: 'desktop-screenshot.png',
      });
    } catch (err) {
      await this.transport.sendMessage(chatId, `⚠️ ${err.message}`);
    }
  }

  async _cmdFolders(chatId) {
    const statuses = this.fileService.getAllowedRootsStatus();
    if (!statuses || statuses.length === 0) {
      await this.transport.sendMessage(
        chatId,
        '⚠️ No valid search folders are currently configured or available.'
      );
      return;
    }

    const lines = ['📁 *Allowed Search Folders*'];
    for (const item of statuses) {
      lines.push(`- \`${item.path}\` — ${item.statusText}`);
    }

    await this.transport.sendMessage(chatId, lines.join('\n'), { parseMode: 'Markdown' });
  }

  async _cmdFind(chatId, fromId, tokens, rawArgs) {
    let term = '';
    let startsWith = false;

    if (tokens.length === 0 && !rawArgs) {
      await this.transport.sendMessage(
        chatId,
        '⚠️ Please specify a search term.\nUsage: `/find "name"` or `/find "name" --starts-with`',
        { parseMode: 'Markdown' }
      );
      return;
    }

    // Check for --starts-with flag
    const filteredTokens = [];
    for (const t of tokens) {
      if (t === '--starts-with' || t === '-s') {
        startsWith = true;
      } else {
        filteredTokens.push(t);
      }
    }
    term = filteredTokens.join(' ');

    if (!term.trim()) {
      await this.transport.sendMessage(
        chatId,
        '⚠️ Search term cannot be empty.\nUsage: `/find "name"` or `/find "name" --starts-with`',
        { parseMode: 'Markdown' }
      );
      return;
    }

    const abortController = new AbortController();
    const op = this.auth.beginOperation(fromId, chatId, 'find', abortController);
    if (!op.ok) {
      await this.transport.sendMessage(
        chatId,
        `⚠️ A ${op.conflict} operation is already running. Send /cancel to stop it before starting another.`
      );
      return;
    }

    await this.transport.sendMessage(
      chatId,
      `🔍 Searching for "${term}"${startsWith ? ' (starts with)' : ''}...`
    );

    try {
      const res = await this.fileService.findFiles(term, {
        startsWith,
        signal: abortController.signal,
      });

      if (res.aborted) {
        await this.transport.sendMessage(chatId, '🛑 Search cancelled.');
        return;
      }

      if (res.results.length === 0) {
        await this.transport.sendMessage(
          chatId,
          `❌ No files found matching "${term}" in configured allowed folders.`
        );
        return;
      }

      const stored = this.fileService.storeSearchResults(fromId, chatId, res.results);
      const lines = [
        `📁 *Found ${stored.length} matching file${stored.length === 1 ? '' : 's'}:*`,
        ``,
      ];

      for (const item of stored) {
        lines.push(`*[${item.index}]* \`${item.name}\``);
        lines.push(`   Path: \`${item.path}\``);
        lines.push(`   Size: ${item.sizeFormatted} | Modified: ${item.mtimeFormatted}`);
      }

      lines.push(``);
      lines.push(`➡️ To download a file, send \`/get <number>\` (e.g. \`/get 1\`).`);
      if (res.limitReached) {
        lines.push(`_(Note: Search reached maximum file inspection limit.)_`);
      }

      await this.transport.sendMessage(chatId, lines.join('\n'), { parseMode: 'Markdown' });
    } catch (err) {
      await this.transport.sendMessage(chatId, `⚠️ Search error: ${err.message}`);
    } finally {
      this.auth.endOperation(fromId, chatId);
    }
  }

  async _cmdGet(chatId, fromId, tokens, rawArgs) {
    if (tokens.length === 0) {
      await this.transport.sendMessage(
        chatId,
        '⚠️ Please specify a search result number or an authorized full path.\nUsage: `/get 1` or `/get "C:\\path\\file.ext"`',
        { parseMode: 'Markdown' }
      );
      return;
    }

    const firstToken = tokens[0].trim();
    let targetPath = null;

    // Check if argument is a numeric search result index
    if (/^\d+$/.test(firstToken)) {
      const result = this.fileService.getSearchResult(fromId, chatId, firstToken);
      if (!result) {
        await this.transport.sendMessage(
          chatId,
          `⚠️ Result #${firstToken} was not found or has expired. Run /find again to search for files.`
        );
        return;
      }
      targetPath = result.path;
    } else {
      // Reconstruct path from tokens or raw argument
      targetPath = tokens.join(' ').replace(/^["']|["']$/g, '');
    }

    // Validate file for transfer
    const validation = this.fileService.validateFileForTransfer(targetPath);
    if (!validation.ok) {
      await this.transport.sendMessage(chatId, `⚠️ ${validation.error}`);
      return;
    }

    const abortController = new AbortController();
    const op = this.auth.beginOperation(fromId, chatId, 'get', abortController);
    if (!op.ok) {
      await this.transport.sendMessage(
        chatId,
        `⚠️ A ${op.conflict} operation is already running. Send /cancel to stop it before starting another.`
      );
      return;
    }

    await this.transport.sendMessage(
      chatId,
      `📤 Sending \`${path.basename(validation.path)}\` (${validation.stats.size.toLocaleString()} bytes)...`,
      { parseMode: 'Markdown' }
    );

    try {
      await this.transport.sendDocument(
        chatId,
        validation.path,
        {
          caption: `File: ${path.basename(validation.path)}`,
          filename: path.basename(validation.path),
        },
        abortController.signal
      );
    } catch (err) {
      await this.transport.sendMessage(
        chatId,
        `❌ File transfer failed: ${err.message}`
      );
    } finally {
      this.auth.endOperation(fromId, chatId);
    }
  }

  async _cmdLs(chatId, tokens, rawArgs) {
    if (tokens.length === 0) {
      const roots = this.fileService.allowedRoots.map((r) => `• \`${r}\``).join('\n');
      await this.transport.sendMessage(
        chatId,
        `📁 *Configured Allowed Folders:*\n${roots}\n\nTo view contents, run: \`/ls "C:\\path\\folder"\``,
        { parseMode: 'Markdown' }
      );
      return;
    }

    const folderPath = tokens.join(' ');
    const res = this.fileService.listDirectory(folderPath);
    if (!res.ok) {
      await this.transport.sendMessage(chatId, `⚠️ ${res.error}`);
      return;
    }

    await this.transport.sendMessage(
      chatId,
      `📁 *Directory:* \`${res.path}\`\n\n${res.text}`,
      { parseMode: 'Markdown' }
    );
  }

  async _cmdRecent(chatId) {
    const files = this.fileService.getRecentFiles();
    if (files.length === 0) {
      await this.transport.sendMessage(chatId, 'No recent files found in configured allowed folders.');
      return;
    }

    const lines = [`🕒 *Recently Modified Files:*`, ``];
    for (const f of files) {
      lines.push(`• \`${f.name}\` (${f.sizeFormatted})`);
      lines.push(`   Modified: ${f.mtimeFormatted}`);
      lines.push(`   Path: \`${f.path}\``);
    }
    await this.transport.sendMessage(chatId, lines.join('\n'), { parseMode: 'Markdown' });
  }

  async _cmdCancel(chatId, fromId) {
    const cancelled = this.auth.cancelOperation(fromId, chatId);
    if (cancelled) {
      await this.transport.sendMessage(chatId, '🛑 Active operation cancelled.');
    } else {
      await this.transport.sendMessage(chatId, 'ℹ️ No active operations to cancel.');
    }
  }
}

module.exports = {
  CommandRouter,
  IMPLEMENTED_COMMANDS,
  parseCommand,
};
