const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const OUT_DIR = path.resolve('docs/report-assets/screenshots');
fs.mkdirSync(OUT_DIR, { recursive: true });

app.whenReady().then(async () => {
  console.log('Electron app ready for screenshot capture.');
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.resolve('src/main/preload.js')
    }
  });

  const settings = {
    assistantName: 'Nikola',
    model: 'qwen3-vl-4b',
    provider: 'local',
    localModel: 'qwen3-vl-4b',
    has: { anthropicKey: false, openaiKey: false },
    models: [{ id: 'qwen3-vl-4b', name: 'Qwen3-VL 4B (Local)', label: 'Qwen3-VL 4B', note: 'Running locally on this PC (Q4_K_M, 8192 context)' }]
  };

  ipcMain.handle('settings:get', () => settings);
  ipcMain.handle('settings:update', (e, patch) => Object.assign(settings, patch));
  ipcMain.handle('window:is-maximized', () => false);
  ipcMain.handle('models:list', () => ({ models: settings.models }));

  await win.loadFile(path.resolve('src/renderer/app.html'));
  console.log('app.html loaded successfully!');

  await new Promise(r => setTimeout(r, 1000));
  const img = await win.webContents.capturePage();
  const testPng = path.join(OUT_DIR, 'test_capture.png');
  fs.writeFileSync(testPng, img.toPNG());
  console.log(`Saved test capture to ${testPng} (${img.toPNG().length} bytes)`);

  app.quit();
});
