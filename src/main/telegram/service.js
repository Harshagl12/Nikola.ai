'use strict';
// Main lifecycle orchestrator for Telegram Remote Access.
// Coordinates configuration, authorization, transport, command routing, and long-polling.

const { loadConfig, validateConfig, redactSecret } = require('./config');
const { TelegramAuth } = require('./auth');
const { TelegramTransport } = require('./transport');
const { FileService } = require('./files');
const { ScreenshotService } = require('./screenshot');
const { CommandRouter } = require('./router');

class TelegramService {
  /**
   * @param {object} deps
   * @param {object} [deps.settings] Settings instance
   * @param {object} [deps.runtime] LocalRuntime instance
   * @param {object} [deps.logger] Logger instance
   * @param {function} [deps.fetchFn] Custom fetch function (for testing)
   * @param {function} [deps.captureFn] Custom screen capture function (for testing)
   * @param {string} [deps.envPath] Path to custom .env file
   */
  constructor({
    config = null,
    settings = null,
    runtime = null,
    logger = null,
    fetchFn = globalThis.fetch,
    captureFn = null,
    envPath = null,
  } = {}) {
    this.settings = settings;
    this.runtime = runtime;
    this.logger = logger;
    this.fetchFn = fetchFn;
    this.captureFn = captureFn;
    this.envPath = envPath;
    this.customConfig = config;

    this.state = 'idle'; // idle | starting | polling | stopped | error
    this.error = null;
    this.botInfo = null;
    this.abortController = null;
    this.pollingPromise = null;
    this.updateOffset = 0;

    // Load configuration
    this.config = this.customConfig || loadConfig({ settings: this.settings, envPath: this.envPath });

    // Build subservices
    this.auth = new TelegramAuth(this.config, { logger: this.logger });
    this.transport = new TelegramTransport(this.config.botToken, {
      fetchFn: this.fetchFn,
      logger: this.logger,
    });
    this.fileService = new FileService(
      { allowedRoots: this.config.allowedRoots },
      { logger: this.logger }
    );
    this.screenshotService = new ScreenshotService({
      captureFn: this.captureFn,
      logger: this.logger,
    });
    this.router = new CommandRouter({
      transport: this.transport,
      auth: this.auth,
      fileService: this.fileService,
      screenshotService: this.screenshotService,
      runtime: this.runtime,
      settings: this.settings,
      logger: this.logger,
    });
  }

  /**
   * Returns current service readiness and status.
   */
  status() {
    return {
      state: this.state,
      configured: Boolean(this.config.botToken && this.config.allowedUserId && this.config.allowedChatId),
      botUsername: this.botInfo ? this.botInfo.username : null,
      allowedUserId: this.config.allowedUserId || null,
      allowedChatId: this.config.allowedChatId || null,
      allowedRootsCount: this.fileService.allowedRoots.length,
      error: this.error,
    };
  }

  /**
   * Reloads configuration and updates subservices.
   */
  reloadConfig() {
    this.config = this.customConfig || loadConfig({ settings: this.settings, envPath: this.envPath });
    this.auth.updateConfig(this.config);
    this.transport.setToken(this.config.botToken);
    this.fileService.setAllowedRoots(this.config.allowedRoots);
  }

  /**
   * Starts Telegram remote access service and polling.
   */
  async start() {
    if (this.state === 'polling' || this.state === 'starting') {
      return;
    }

    this.state = 'starting';
    this.error = null;
    this.reloadConfig();

    const validation = validateConfig(this.config);
    if (!validation.valid) {
      this.state = 'idle';
      this.error = validation.errors.join('; ');
      if (this.logger) {
        this.logger.info(`Telegram service not started: ${this.error}`);
      }
      return;
    }

    this.abortController = new AbortController();

    try {
      if (this.logger) {
        this.logger.info(`Connecting Telegram bot token ${redactSecret(this.config.botToken)}...`);
      }
      this.botInfo = await this.transport.getMe(this.abortController.signal);
      if (this.logger) {
        this.logger.info(`Telegram bot connected: @${this.botInfo.username} (id: ${this.botInfo.id})`);
      }
    } catch (err) {
      this.state = 'error';
      this.error = `Connection failed: ${err.message}`;
      if (this.logger) {
        this.logger.error('Telegram bot startup failed:', err.message);
      }
      return;
    }

    this.state = 'polling';
    this.pollingPromise = this._pollLoop(this.abortController.signal).catch((err) => {
      if (this.state !== 'stopped') {
        this.state = 'error';
        this.error = err.message;
      }
    });
  }

  /**
   * Internal polling loop.
   */
  async _pollLoop(signal) {
    let consecutiveErrors = 0;

    while (!signal.aborted && this.state === 'polling') {
      try {
        const updates = await this.transport.getUpdates(
          {
            offset: this.updateOffset,
            limit: 25,
            timeout: 20,
          },
          signal
        );

        consecutiveErrors = 0;

        if (Array.isArray(updates)) {
          for (const update of updates) {
            if (signal.aborted) break;
            if (update.update_id >= this.updateOffset) {
              this.updateOffset = update.update_id + 1;
            }
            await this._processUpdate(update);
          }
        }
      } catch (err) {
        if (signal.aborted) break;

        consecutiveErrors++;
        const backoffMs = Math.min(1000 * Math.pow(2, consecutiveErrors - 1), 30000);
        if (this.logger) {
          this.logger.error(`Telegram polling error (retry in ${backoffMs}ms):`, err.message);
        }

        await new Promise((resolve) => {
          const timer = setTimeout(resolve, backoffMs);
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            resolve();
          }, { once: true });
        });
      }
    }
  }

  /**
   * Processes a single update through the authorization layer and router.
   */
  async _processUpdate(update) {
    const authResult = this.auth.authorizeUpdate(update);
    if (!authResult.authorized) {
      // If unauthorized attempt came with a chat ID, send a closed refusal message without details
      if (authResult.chatId) {
        try {
          await this.transport.sendMessage(
            authResult.chatId,
            '⛔ Unauthorized. This Bigfoot instance only responds to its configured owner.'
          );
        } catch { /* ignore */ }
      }
      return;
    }

    const { fromId, chatId, message } = authResult;
    const text = message && message.text;

    if (text && typeof text === 'string') {
      try {
        await this.router.handleCommand(chatId, fromId, text);
      } catch (err) {
        if (this.logger) {
          this.logger.error('Error handling Telegram command:', err.message);
        }
        try {
          await this.transport.sendMessage(chatId, `⚠️ Error: ${err.message}`);
        } catch { /* ignore */ }
      }
    }
  }

  /**
   * Stops polling and cancels any active operations.
   */
  async stop() {
    this.state = 'stopped';
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.pollingPromise) {
      await this.pollingPromise.catch(() => {});
      this.pollingPromise = null;
    }
  }
}

module.exports = { TelegramService };
