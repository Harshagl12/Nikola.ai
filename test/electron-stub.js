'use strict';
// Lets main-process modules load under plain Node for unit tests.

const Module = require('module');
const path = require('path');
const os = require('os');

const stub = {
  app: { getPath: () => path.join(os.tmpdir(), 'buddy-tests'), getVersion: () => '0.0.0-test' },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(`enc:${s}`),
    decryptString: (b) => {
      const s = b.toString();
      if (!s.startsWith('enc:')) throw new Error('Decryption failed: bad buffer');
      return s.replace(/^enc:/, '');
    },
  },
  shell: { openPath: async () => 'not found', openExternal: async () => {}, trashItem: async () => {} },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  screen: {
    dipToScreenPoint: (p) => p,
    screenToDipPoint: (p) => p,
    getCursorScreenPoint: () => ({ x: 200, y: 200 }),
    getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
  },
  desktopCapturer: { getSources: async () => [] },
  ipcMain: { on() {}, handle() {}, removeHandler() {} },
  BrowserWindow: class BrowserWindowStub {
    constructor(opts = {}) {
      this.opts = opts;
      this._maximized = false;
      this._minimized = false;
      this._bounds = { x: 100, y: 100, width: 900, height: 600 };
      this.webContents = {
        send: () => {},
        startDrag: (dragOpts) => { this._lastDrag = dragOpts; },
      };
    }
    maximize() { this._maximized = true; }
    unmaximize() { this._maximized = false; }
    isMaximized() { return this._maximized; }
    minimize() { this._minimized = true; }
    restore() { this._minimized = false; }
    isMinimized() { return this._minimized; }
    getBounds() { return this._bounds; }
    setBounds(b) { this._bounds = b; }
    on() {}
    hide() {}
    show() {}
    close() {}
    isDestroyed() { return false; }
    static fromWebContents() { return new BrowserWindowStub(); }
  },
  clipboard: {
    _text: '',
    writeText(t) { this._text = String(t); },
    readText() { return this._text; },
    clear() { this._text = ''; },
  },
};

const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === 'electron') return 'electron-stub';
  return resolve.call(this, request, ...rest);
};
require.cache['electron-stub'] = { id: 'electron-stub', filename: 'electron-stub', loaded: true, exports: stub };

module.exports = stub;
