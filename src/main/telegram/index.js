'use strict';

const { TelegramService } = require('./service');
const { loadConfig, validateConfig, redactSecret } = require('./config');
const { TelegramAuth } = require('./auth');
const { TelegramTransport } = require('./transport');
const { FileService, SENSITIVE_DIR_NAMES } = require('./files');
const { ScreenshotService } = require('./screenshot');
const { CommandRouter, IMPLEMENTED_COMMANDS, parseCommand } = require('./router');
const { getSystemInfo, formatSystemReport, getStorageInfo, formatStorageReport } = require('./system');

module.exports = {
  TelegramService,
  TelegramAuth,
  TelegramTransport,
  FileService,
  SENSITIVE_DIR_NAMES,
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
};
