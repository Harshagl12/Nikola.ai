const { spawn } = require('child_process');
const path = require('path');

const electronExe = path.resolve('node_modules/electron/dist/electron.exe');
const script = path.resolve('docs/report-assets/capture_all_16_screenshots.js');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const proc = spawn(electronExe, [script], {
  cwd: process.cwd(),
  env,
  stdio: 'inherit'
});

proc.on('exit', (code) => {
  console.log('Electron screenshot suite finished with code:', code);
});
