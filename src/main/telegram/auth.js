'use strict';
// Main-process authorization service for Telegram Remote Access.
// Denies access by default. Validates sender ID, chat ID, chat type, and rate limits.

class TelegramAuth {
  /**
   * @param {object} config
   * @param {string} config.allowedUserId
   * @param {string} config.allowedChatId
   * @param {object} [deps]
   * @param {object} [deps.logger]
   */
  constructor(config, { logger = null } = {}) {
    this.allowedUserId = String(config.allowedUserId || '').trim();
    this.allowedChatId = String(config.allowedChatId || '').trim();
    this.logger = logger;
    this.activeOperations = new Map(); // key: `${userId}:${chatId}` -> { type, abortController, startedAt }
    this.rateLimits = new Map(); // key: userId -> [timestamp, timestamp, ...]
  }

  updateConfig(config) {
    if (config.allowedUserId !== undefined) this.allowedUserId = String(config.allowedUserId).trim();
    if (config.allowedChatId !== undefined) this.allowedChatId = String(config.allowedChatId).trim();
  }

  /**
   * Authorizes an inbound Telegram update.
   * Returns { authorized: boolean, reason?: string, fromId?: string, chatId?: string, message?: object }
   */
  authorizeUpdate(update) {
    if (!update || typeof update !== 'object') {
      return { authorized: false, reason: 'Invalid update payload' };
    }

    const message = update.message || update.edited_message || (update.callback_query && update.callback_query.message);
    if (!message) {
      return { authorized: false, reason: 'No message in update' };
    }

    const from = (update.callback_query && update.callback_query.from) || message.from;
    const chat = message.chat;

    if (!from || !from.id || !chat || !chat.id) {
      return { authorized: false, reason: 'Missing sender or chat identification' };
    }

    const fromId = String(from.id).trim();
    const chatId = String(chat.id).trim();

    // Check configured allowlist
    if (!this.allowedUserId || !this.allowedChatId) {
      this._audit('denied_unconfigured', { fromId, chatId });
      return { authorized: false, reason: 'Telegram remote access is not configured on this host', fromId, chatId };
    }

    if (fromId !== this.allowedUserId) {
      this._audit('denied_user_mismatch', { fromId, chatId });
      return { authorized: false, reason: 'Access denied: unauthorized user', fromId, chatId };
    }

    if (chatId !== this.allowedChatId) {
      this._audit('denied_chat_mismatch', { fromId, chatId });
      return { authorized: false, reason: 'Access denied: unauthorized chat', fromId, chatId };
    }

    // Rate limiting: max 30 commands per minute
    const now = Date.now();
    const timestamps = (this.rateLimits.get(fromId) || []).filter((t) => now - t < 60000);
    if (timestamps.length >= 30) {
      this._audit('rate_limited', { fromId, chatId });
      return { authorized: false, reason: 'Rate limit exceeded. Please wait a moment before sending more commands.', fromId, chatId };
    }
    timestamps.push(now);
    this.rateLimits.set(fromId, timestamps);

    return {
      authorized: true,
      fromId,
      chatId,
      message,
    };
  }

  /**
   * Tracks an active operation for a user and chat.
   * Prevents overlapping heavy operations (such as multiple file searches).
   */
  beginOperation(fromId, chatId, type, abortController) {
    const key = `${fromId}:${chatId}`;
    if (this.activeOperations.has(key)) {
      const active = this.activeOperations.get(key);
      return { ok: false, conflict: active.type };
    }
    this.activeOperations.set(key, { type, abortController, startedAt: Date.now() });
    return { ok: true };
  }

  /**
   * Marks an active operation completed.
   */
  endOperation(fromId, chatId) {
    const key = `${fromId}:${chatId}`;
    this.activeOperations.delete(key);
  }

  /**
   * Cancels any active operation for the user and chat.
   */
  cancelOperation(fromId, chatId) {
    const key = `${fromId}:${chatId}`;
    const active = this.activeOperations.get(key);
    if (!active) return false;
    if (active.abortController) {
      try {
        active.abortController.abort();
      } catch { /* ignore */ }
    }
    this.activeOperations.delete(key);
    return true;
  }

  _audit(event, details) {
    if (this.logger && typeof this.logger.audit === 'function') {
      this.logger.audit('telegram_auth', { event, ...details });
    }
  }
}

module.exports = { TelegramAuth };
