'use strict';
// System information and storage metrics using native OS APIs.
// No invented, estimated, or mocked data in production calls.

const fs = require('fs');
const os = require('os');

/**
 * Formats bytes into a human-readable string (GB / MB).
 */
function formatBytes(bytes) {
  if (bytes >= 1024 ** 3) {
    return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  }
  if (bytes >= 1024 ** 2) {
    return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/**
 * Formats seconds into a human-readable uptime string.
 */
function formatUptime(seconds) {
  const d = Math.floor(seconds / (3600 * 24));
  const h = Math.floor((seconds % (3600 * 24)) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const parts = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0 || d > 0) parts.push(`${h}h`);
  parts.push(`${m}m`);
  return parts.join(' ');
}

/**
 * Returns Windows system information.
 */
function getSystemInfo() {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const memPct = ((usedMem / totalMem) * 100).toFixed(1);

  const cpus = os.cpus() || [];
  const cpuModel = cpus.length > 0 ? cpus[0].model.trim() : 'Unknown CPU';
  const cpuCores = cpus.length;

  return {
    platform: process.platform === 'win32' ? 'Windows' : os.type(),
    release: os.release(),
    arch: os.arch(),
    hostname: os.hostname(),
    uptime: formatUptime(os.uptime()),
    uptimeSeconds: os.uptime(),
    cpu: {
      model: cpuModel,
      cores: cpuCores,
    },
    memory: {
      totalBytes: totalMem,
      freeBytes: freeMem,
      usedBytes: usedMem,
      totalFormatted: formatBytes(totalMem),
      freeFormatted: formatBytes(freeMem),
      usedFormatted: formatBytes(usedMem),
      percentUsed: memPct,
    },
  };
}

/**
 * Formats system information for Telegram display.
 */
function formatSystemReport() {
  const info = getSystemInfo();
  return [
    `💻 *System Information*`,
    `• *OS:* ${info.platform} (build ${info.release}, ${info.arch})`,
    `• *Host:* \`${info.hostname}\``,
    `• *Uptime:* ${info.uptime}`,
    `• *CPU:* ${info.cpu.model} (${info.cpu.cores} logical cores)`,
    `• *RAM:* ${info.memory.usedFormatted} / ${info.memory.totalFormatted} (${info.memory.percentUsed}% used, ${info.memory.freeFormatted} free)`,
  ].join('\n');
}

/**
 * Queries storage drives using native fs.statfsSync.
 * Scans Windows drives A through Z or root paths.
 */
function getStorageInfo() {
  const drives = [];

  if (process.platform === 'win32') {
    for (let code = 65; code <= 90; code++) {
      const driveLetter = String.fromCharCode(code) + ':\\';
      try {
        const stats = fs.statfsSync(driveLetter);
        if (stats.blocks > 0) {
          const totalBytes = stats.blocks * stats.bsize;
          const freeBytes = stats.bavail * stats.bsize;
          const usedBytes = totalBytes - freeBytes;
          const percentUsed = totalBytes > 0 ? ((usedBytes / totalBytes) * 100).toFixed(1) : '0';
          drives.push({
            drive: driveLetter,
            totalBytes,
            freeBytes,
            usedBytes,
            totalFormatted: formatBytes(totalBytes),
            freeFormatted: formatBytes(freeBytes),
            usedFormatted: formatBytes(usedBytes),
            percentUsed,
          });
        }
      } catch {
        // Drive not mounted or inaccessible
      }
    }
  } else {
    try {
      const stats = fs.statfsSync('/');
      if (stats.blocks > 0) {
        const totalBytes = stats.blocks * stats.bsize;
        const freeBytes = stats.bavail * stats.bsize;
        const usedBytes = totalBytes - freeBytes;
        const percentUsed = ((usedBytes / totalBytes) * 100).toFixed(1);
        drives.push({
          drive: '/',
          totalBytes,
          freeBytes,
          usedBytes,
          totalFormatted: formatBytes(totalBytes),
          freeFormatted: formatBytes(freeBytes),
          usedFormatted: formatBytes(usedBytes),
          percentUsed,
        });
      }
    } catch {
      // Inaccessible
    }
  }

  return drives;
}

/**
 * Formats storage info for Telegram display.
 */
function formatStorageReport() {
  const drives = getStorageInfo();
  if (drives.length === 0) {
    return '⚠️ No accessible storage drives could be queried.';
  }

  const lines = ['💾 *Storage Drives*'];
  for (const d of drives) {
    lines.push(`• *${d.drive}* ${d.freeFormatted} free of ${d.totalFormatted} (${d.percentUsed}% used)`);
  }
  return lines.join('\n');
}

module.exports = {
  getSystemInfo,
  formatSystemReport,
  getStorageInfo,
  formatStorageReport,
  formatBytes,
  formatUptime,
};
