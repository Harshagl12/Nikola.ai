'use strict';
// Every request a renderer can make. The preload allowlist mirrors these channel names.

const { app, ipcMain, shell, systemPreferences, screen, BrowserWindow, net, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const llm = require('./llm');
const { VOICES } = require('./kokoro');
const hardware = require('./local/hardware');
const catalog = require('./local/catalog');
const ragReadiness = require('./rag/readiness');

const LINKS = {
  anthropic: 'https://platform.claude.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
  qwen: 'https://huggingface.co/Qwen',
  micSettings: 'ms-settings:privacy-microphone',
  speechSettings: 'ms-settings:speech',
};

function microphoneStatus() {
  try {
    return systemPreferences.getMediaAccessStatus('microphone');
  } catch {
    return 'unknown';
  }
}

function registerIpc({ controller, windows, settings, agent, audio, activity, plugins, pluginManager, logger, costs, local, runtime, terminals, vault, ragBridge, ragOrchestrator, ragDocumentService }) {
  const handle = (channel, fn) => ipcMain.handle(channel, (event, ...args) => fn(...args, event));

  // settings
  handle('settings:get', () => settings.publicView());
  handle('settings:update', (patch) => settings.update(patch));
  // Validates a candidate key (or the saved one) for a model provider.
  handle('provider:test', async (id, candidate) => {
    const p = llm.PROVIDERS[id];
    if (!p || !p.cloud) return { ok: false, message: 'Unknown provider.' };
    const key = typeof candidate === 'string' && candidate.trim() ? candidate.trim() : settings.secret(p.keyName);
    if (!key) return { ok: false, message: 'Paste a key first.' };
    if (id === 'anthropic' && !/^sk-ant-/.test(key)) return { ok: false, message: 'Anthropic keys start with sk-ant-.' };
    try {
      await llm.testKey(id, key, settings.get(p.modelSetting));
      return { ok: true, message: 'Connected' };
    } catch (err) {
      return { ok: false, message: err.message };
    }
  });
  handle('models:list', async (id) => {
    const p = llm.PROVIDERS[id];
    const key = p && p.cloud && settings.secret(p.keyName);
    if (!key) return { ok: false, models: [], message: `Add a ${p ? p.label : ''} key to see its models.` };
    try {
      return { ok: true, models: await llm.listModels(id, key) };
    } catch (err) {
      return { ok: false, models: [], message: err.message };
    }
  });
  handle('provider:active', () => {
    const online = net.isOnline();
    const id = llm.resolveProvider(settings, { online });
    return { id, label: llm.describe(settings, id), online };
  });

  // local AI
  handle('local:hardware', async () => {
    const hw = await hardware.detect(app.getPath('userData'));
    return { hardware: hw, ...catalog.recommend(hw) };
  });
  handle('local:status', () => ({ ...local.snapshot(), runtime: runtime.running ? 'ready' : 'stopped', online: net.isOnline() }));
  handle('local:start', (id) => local.start(id));
  handle('local:pause', () => local.pause());
  handle('local:resume', () => local.resume());
  handle('local:cancel', () => local.cancel());

  // hybrid RAG operations
  handle('rag:readiness', () => ragReadiness.getRAGReadiness({ runtime, local, bridge: ragBridge }));
  handle('rag:ask', async (query, options) => {
    if (!ragOrchestrator) {
      return { ok: false, error: 'RAG orchestrator is unavailable.', can_answer: false, answer: null, citations: [], sources: [] };
    }
    return ragOrchestrator.ask(query, options);
  });
  handle('rag:document-import', async (params, event) => {
    if (!ragDocumentService) {
      return { ok: false, error: 'RAG document service is unavailable.' };
    }
    return ragDocumentService.importDocument({ ...(params || {}), sender: event && event.sender });
  });
  handle('rag:document-index', async (params, event) => {
    if (!ragDocumentService) {
      return { ok: false, error: 'RAG document service is unavailable.' };
    }
    return ragDocumentService.importDocument({ ...(params || {}), sender: event && event.sender });
  });
  handle('rag:document-list', async () => {
    if (!ragDocumentService) {
      return { ok: false, error: 'RAG document service is unavailable.', documents: [], count: 0 };
    }
    return ragDocumentService.listDocuments();
  });
  handle('rag:documents-list', async () => {
    if (!ragDocumentService) {
      return { ok: false, error: 'RAG document service is unavailable.', documents: [], count: 0 };
    }
    return ragDocumentService.listDocuments();
  });
  handle('rag:document-delete', async (documentId) => {
    if (!ragDocumentService) {
      return { ok: false, error: 'RAG document service is unavailable.', deleted: false };
    }
    const id = typeof documentId === 'object' && documentId ? documentId.documentId || documentId.id : documentId;
    return ragDocumentService.deleteDocument(id);
  });
  handle('rag:search', async (query, options) => {
    if (!ragDocumentService) {
      return { ok: false, error: 'RAG document service is unavailable.', results: [], count: 0 };
    }
    return ragDocumentService.search(query, options);
  });

  // tool tray and math
  handle('toolbar:pick', (tool) => { controller.pickTool(tool); return true; });
  handle('math:read', (png) => controller.readMath(png));
  handle('math:ink', (strokes, image) => controller.readMathInk(strokes, image));
  handle('math:system', (expressions) => controller.solveMathSystem(expressions));
  handle('math:calc', (text, angle) => controller.calculate(text, angle === 'rad' ? 'rad' : 'deg'));
  handle('math:share', (text) => {
    if (typeof text !== 'string' || !text.trim()) return { ok: false };
    require('electron').clipboard.writeText(text.slice(0, 20000));
    return { ok: true };
  });
  handle('ink:stop', () => { controller.stopInk(); return true; });
  handle('tool:exit', () => { controller.exitTool(); return true; });
  handle('ink:share', (kind, event) => controller.shareDrawing(windows.displayIdOf(event.sender), ['copy', 'png', 'svg'].includes(kind) ? kind : 'copy'));
  handle('ink:reveal', (file) => { controller.revealFile(file); return true; });
  ipcMain.on('ink:reply', (_e, msg) => controller.onInkReply(msg || {}));
  ipcMain.on('ink:state', (event, state) => controller.onInkState(windows.displayIdOf(event.sender), state || {}));
  ipcMain.on('ink:passthrough', (event, on) => controller.setInkPassthrough(windows.displayIdOf(event.sender), Boolean(on)));

  // voice
  // Nikola.ai's own voices (./kokoro): the choice in setup and on the Voice page.
  handle('voices:list', () => ({ ok: true, voices: VOICES }));
  handle('voice:stop', () => { audio.stopSpeaking(); return true; });
  handle('voice:preview', async (voiceId) => {
    const used = await controller.previewVoice(typeof voiceId === 'string' ? voiceId : null);
    return { ok: true, used };
  });
  handle('mic:status', () => microphoneStatus());
  handle('mic:test', async (on) => {
    try {
      await audio.monitor(Boolean(on));
      return { ok: true, status: microphoneStatus() };
    } catch (err) {
      return { ok: false, status: microphoneStatus(), message: err.message };
    }
  });
  handle('wake:status', async () => ({ enabled: settings.get('wakeWord'), active: await controller.refreshWakeWord() }));

  // tasks
  handle('task:run', (text) => controller.runTask(text, 'typed'));
  handle('task:stop', () => { controller.stopTask(); return true; });
  handle('conversation:reset', () => agent.reset());
  handle('select:start', () => controller.startPanelSelection());
  handle('region:clear', () => { controller.clearRegion(); return true; });

  // windows & app
  handle('app:open-settings', (section) => { windows.openSettings(section); return true; });
  handle('app:open-onboarding', () => { windows.openOnboarding(); return true; });
  handle('app:quit', () => app.quit());
  handle('app:open-logs', () => shell.openPath(logger.dir));
  handle('app:open-plugins', () => { pluginManager.ensureFolder(); return shell.openPath(plugins.userDir); });

  // plugins
  handle('plugins:list', () => pluginManager.list());
  handle('plugins:pick', async (event) => {
    const template = pluginManager.ensureFolder();
    const res = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Add a plugin', buttonLabel: 'Check Plugin', properties: ['openFile'],
      defaultPath: template, // opens beside the template, ready to copy and edit
      filters: [{ name: 'Nikola.ai plugin', extensions: ['js'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return pluginManager.review(res.filePaths[0]);
  });
  handle('plugins:install', async (file) => {
    if (typeof file !== 'string' || !path.isAbsolute(file)) return { ok: false, report: { errors: ['Choose the plugin again.'] } };
    return pluginManager.install(file);
  });
  handle('plugins:remove', async (file) => {
    await pluginManager.remove(String(file), (p) => shell.trashItem(p));
    return pluginManager.list();
  });
  handle('app:open-link', (which) => { if (LINKS[which]) shell.openExternal(LINKS[which]); });
  handle('app:info', () => ({
    version: app.getVersion(), state: controller.state, running: agent.running,
    usage: { task: costs.task, session: costs.session }, plugins: plugins.list(),
  }));
  handle('onboarding:finish', (prefs) => { controller.finishOnboarding(prefs || {}); return true; });
  handle('window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win === windows.main) win.hide(); // Nikola.ai keeps running in the tray
    else if (win) win.close();
  });
  handle('window:minimize', (event) => { const w = BrowserWindow.fromWebContents(event.sender); if (w) w.minimize(); });
  handle('window:maximize', (event) => {
    const w = BrowserWindow.fromWebContents(event.sender);
    if (!w) return false;
    if (w.isMaximized()) {
      w.unmaximize();
    } else {
      w.maximize();
    }
    return w.isMaximized();
  });
  handle('window:is-maximized', (event) => {
    const w = BrowserWindow.fromWebContents(event.sender);
    return w ? w.isMaximized() : false;
  });
  handle('window:snap', (event, side) => {
    const w = BrowserWindow.fromWebContents(event.sender);
    if (!w) return false;
    if (side === 'maximize') {
      if (!w.isMaximized()) w.maximize();
      return true;
    }
    if (side === 'restore') {
      if (w.isMaximized()) w.unmaximize();
      return true;
    }
    if (w.isMaximized()) {
      w.unmaximize();
    }
    const currentBounds = w.getBounds();
    const display = screen.getDisplayMatching(currentBounds);
    const wa = display.workArea;
    if (side === 'left') {
      w.setBounds({
        x: wa.x,
        y: wa.y,
        width: Math.floor(wa.width / 2),
        height: wa.height,
      });
    } else if (side === 'right') {
      const halfWidth = Math.floor(wa.width / 2);
      w.setBounds({
        x: wa.x + (wa.width - halfWidth),
        y: wa.y,
        width: halfWidth,
        height: wa.height,
      });
    }
    return true;
  });
  handle('panel:resize', (height) => windows.resizePanel(height));

  // Nikola.ai Terminal
  handle('terminal:open', () => { windows.openTerminal(); return true; });

  // real terminals (./terminals): the Terminal page's tabs
  handle('term:shells', () => terminals.shells());
  handle('term:list', () => terminals.list());
  handle('term:create', (opts = {}) => terminals.create({ shell: String(opts.shell || 'powershell'), cols: Number(opts.cols) || 100, rows: Number(opts.rows) || 30 }));
  handle('term:replay', (id) => terminals.replay(id));
  handle('term:close', (id) => { terminals.close(id); return true; });
  handle('term:open-url', (url) => {
    if (/^https?:\/\//i.test(String(url))) shell.openExternal(String(url));
    return true;
  });
  ipcMain.on('term:input', (_e, msg) => { if (msg) terminals.write(msg.id, msg.data); });
  ipcMain.on('term:resize', (_e, msg) => { if (msg) terminals.resize(msg.id, msg.cols, msg.rows); });
  const toWindow = (channel) => (payload) => { if (windows.main && !windows.main.isDestroyed()) windows.send(windows.main, channel, payload); };
  terminals.on('data', toWindow('term:data'));
  terminals.on('exit', toWindow('term:exit'));
  terminals.on('list', toWindow('term:list'));
  handle('terminal:get', () => activity.entries);
  handle('terminal:clear', () => { activity.clear(); return true; });
  handle('terminal:reveal', () => shell.showItemInFolder(logger.activityLog));

  // Auto Vault
  handle('vault:records-list', (query = {}) => {
    if (!vault) return [];
    const sanitized = {
      category: typeof query.category === 'string' ? query.category.trim() : null,
      search: typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '',
      pinnedOnly: Boolean(query.pinnedOnly),
    };
    return vault.listRecords(sanitized);
  });
  handle('vault:record-get', (id, opts = {}) => {
    if (!vault || !id) return null;
    return vault.getRecord(String(id), { revealSensitive: Boolean(opts.revealSensitive) });
  });
  handle('vault:record-save', (data) => {
    if (!vault || !data || typeof data !== 'object') throw new Error('Invalid record payload.');
    return vault.saveRecord(data);
  });
  handle('vault:record-delete', (id) => {
    if (!vault || !id) return false;
    return vault.deleteRecord(String(id));
  });
  handle('vault:record-pin', (id, pinned) => {
    if (!vault || !id) return false;
    return vault.setPinned(String(id), Boolean(pinned));
  });
  handle('vault:record-move', (id, category) => {
    if (!vault || !id || !category) return false;
    return vault.moveCategory(String(id), String(category));
  });
  handle('vault:field-reveal', (recordId, fieldId) => {
    if (!vault || !recordId || !fieldId) throw new Error('Record and field identifiers are required.');
    return vault.revealField(String(recordId), String(fieldId));
  });
  handle('vault:categories-list', () => {
    if (!vault) return [];
    return vault.listCategories();
  });
  handle('vault:category-save', (data) => {
    if (!vault || !data || typeof data !== 'object') throw new Error('Invalid category payload.');
    return vault.saveCategory(data);
  });
  handle('vault:category-delete', (id) => {
    if (!vault || !id) return false;
    return vault.deleteCategory(String(id));
  });
  handle('vault:attachment-import', (params = {}) => {
    if (!vault || !params.filePath || typeof params.filePath !== 'string') {
      throw new Error('Valid file path is required.');
    }
    return vault.importAttachment({
      recordId: params.recordId ? String(params.recordId) : null,
      filePath: String(params.filePath),
    });
  });
  handle('vault:attachment-delete', (params = {}) => {
    if (!vault || !params.storedName) return false;
    return vault.deleteAttachment({
      recordId: params.recordId ? String(params.recordId) : null,
      storedName: String(params.storedName),
    });
  });
  handle('vault:attachment-open', async (params = {}) => {
    if (!vault || !params.storedName) return false;
    return vault.openAttachment({ storedName: String(params.storedName) });
  });
  handle('vault:clipboard-copy-field', (recordId, fieldId) => {
    if (!vault || !recordId || !fieldId) return { ok: false };
    return vault.copyField(String(recordId), String(fieldId));
  });
  handle('vault:clipboard-copy-record', (recordId, opts = {}) => {
    if (!vault || !recordId) return { ok: false };
    return vault.copyRecord(String(recordId), { includeSensitive: Boolean(opts.includeSensitive) });
  });
  handle('vault:clipboard-copy-selected', (recordId, fieldIds, opts = {}) => {
    if (!vault || !recordId || !Array.isArray(fieldIds)) return { ok: false };
    return vault.copySelectedFields(String(recordId), fieldIds.map(String), { includeSensitive: Boolean(opts.includeSensitive) });
  });
  handle('vault:attachment-drag-out', (event, recordId, attachmentId) => {
    if (!vault || !recordId || !attachmentId) return false;
    const fullPath = vault.getAttachmentPath(String(recordId), String(attachmentId));
    if (!fullPath || !fs.existsSync(fullPath)) return false;
    const iconPath = path.join(__dirname, '../renderer/assets/icon.png');
    if (typeof event.sender.startDrag === 'function') {
      event.sender.startDrag({
        file: fullPath,
        icon: iconPath,
      });
    }
    return true;
  });

  // fire-and-forget messages from renderers
  ipcMain.on('vault:attachment-drag-out', (event, payload = {}) => {
    if (!vault || !payload) return;
    const { recordId, attachmentId } = payload;
    if (!recordId || !attachmentId) return;
    const fullPath = vault.getAttachmentPath(String(recordId), String(attachmentId));
    if (!fullPath || !fs.existsSync(fullPath)) return;
    const iconPath = path.join(__dirname, '../renderer/assets/icon.png');
    if (typeof event.sender.startDrag === 'function') {
      event.sender.startDrag({
        file: fullPath,
        icon: iconPath,
      });
    }
  });
  ipcMain.on('overlay:region', (event, rect) => controller.onRegionSelected(windows.displayIdOf(event.sender), rect));
  ipcMain.on('overlay:region-ask', (_e, text) => controller.askAboutRegion(typeof text === 'string' ? text.trim().slice(0, 4000) : ''));
  ipcMain.on('overlay:ready', (event) => {
    event.sender.send('state', controller.state);
    event.sender.send('settings', settings.publicView());
    event.sender.send('cursor', screen.getCursorScreenPoint());
  });
  ipcMain.on('panel:ready', () => {
    windows.send(windows.panel, 'state', controller.state);
    controller.sendUsage();
  });
}

module.exports = { registerIpc, LINKS };
