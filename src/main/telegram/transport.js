'use strict';
// Transport client for the Telegram Bot API.
// Uses standard Node.js fetch, handles multipart uploads, chunking, and secret redaction.

const fs = require('fs');
const path = require('path');

const TELEGRAM_API_BASE = 'https://api.telegram.org';
const MAX_MESSAGE_LENGTH = 4000; // Telegram limit is 4096, buffer for safety

class TelegramTransport {
  /**
   * @param {string} token
   * @param {object} [deps]
   * @param {function} [deps.fetchFn]
   * @param {object} [deps.logger]
   */
  constructor(token, { fetchFn = globalThis.fetch, logger = null } = {}) {
    this.token = String(token || '').trim();
    this.fetchFn = fetchFn;
    this.logger = logger;
  }

  setToken(token) {
    this.token = String(token || '').trim();
  }

  _endpoint(method) {
    return `${TELEGRAM_API_BASE}/bot${this.token}/${method}`;
  }

  _sanitizeError(err) {
    const raw = String((err && (err.stack || err.message)) || err);
    if (!this.token) return raw;
    return raw.split(this.token).join('[REDACTED_BOT_TOKEN]');
  }

  async _request(method, payload = {}, signal = null) {
    const url = this._endpoint(method);
    const options = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    };
    if (signal) options.signal = signal;

    try {
      const res = await this.fetchFn(url, options);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        const desc = data.description || `HTTP ${res.status}`;
        throw new Error(`Telegram API error (${method}): ${desc}`);
      }
      return data.result;
    } catch (err) {
      const safeMessage = this._sanitizeError(err);
      if (this.logger && typeof this.logger.error === 'function') {
        this.logger.error(`Telegram transport error on ${method}:`, safeMessage);
      }
      throw new Error(safeMessage);
    }
  }

  /**
   * Tests the bot token and returns bot details.
   */
  async getMe(signal = null) {
    return this._request('getMe', {}, signal);
  }

  /**
   * Long-polls for updates.
   */
  async getUpdates({ offset = 0, limit = 50, timeout = 30 } = {}, signal = null) {
    return this._request('getUpdates', { offset, limit, timeout }, signal);
  }

  /**
   * Sends a text message, safely splitting into chunks if text exceeds Telegram's limit.
   */
  async sendMessage(chatId, text, { parseMode = null, replyToMessageId = null } = {}, signal = null) {
    const str = String(text ?? '');
    if (str.length <= MAX_MESSAGE_LENGTH) {
      const body = { chat_id: chatId, text: str };
      if (parseMode) body.parse_mode = parseMode;
      if (replyToMessageId) body.reply_to_message_id = replyToMessageId;
      return this._request('sendMessage', body, signal);
    }

    // Split into chunks along newlines or whitespace
    const chunks = [];
    let remaining = str;
    while (remaining.length > 0) {
      if (remaining.length <= MAX_MESSAGE_LENGTH) {
        chunks.push(remaining);
        break;
      }
      let splitIdx = remaining.lastIndexOf('\n', MAX_MESSAGE_LENGTH);
      if (splitIdx === -1 || splitIdx < MAX_MESSAGE_LENGTH / 2) {
        splitIdx = remaining.lastIndexOf(' ', MAX_MESSAGE_LENGTH);
      }
      if (splitIdx === -1 || splitIdx < MAX_MESSAGE_LENGTH / 4) {
        splitIdx = MAX_MESSAGE_LENGTH;
      }
      chunks.push(remaining.slice(0, splitIdx));
      remaining = remaining.slice(splitIdx).trimStart();
    }

    let lastResult = null;
    for (const chunk of chunks) {
      const body = { chat_id: chatId, text: chunk };
      if (parseMode) body.parse_mode = parseMode;
      lastResult = await this._request('sendMessage', body, signal);
    }
    return lastResult;
  }

  /**
   * Sends a photo buffer to the specified chat using multipart/form-data.
   */
  async sendPhoto(chatId, buffer, { caption = '', filename = 'screenshot.png' } = {}, signal = null) {
    const url = this._endpoint('sendPhoto');
    const formData = new FormData();
    formData.append('chat_id', String(chatId));
    if (caption) formData.append('caption', String(caption).slice(0, 1024));

    const blob = new Blob([buffer], { type: 'image/png' });
    formData.append('photo', blob, filename);

    const options = {
      method: 'POST',
      body: formData,
    };
    if (signal) options.signal = signal;

    try {
      const res = await this.fetchFn(url, options);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(`Telegram sendPhoto failed: ${data.description || res.status}`);
      }
      return data.result;
    } catch (err) {
      throw new Error(this._sanitizeError(err));
    }
  }

  /**
   * Sends a file (by Buffer or local file path) to Telegram as a document.
   */
  async sendDocument(chatId, fileInput, { caption = '', filename = null } = {}, signal = null) {
    let fileBuffer;
    let finalName = filename;

    if (Buffer.isBuffer(fileInput)) {
      fileBuffer = fileInput;
      finalName = finalName || 'file.bin';
    } else if (typeof fileInput === 'string') {
      finalName = finalName || path.basename(fileInput);
      fileBuffer = fs.readFileSync(fileInput);
    } else {
      throw new Error('Invalid file input for sendDocument');
    }

    const url = this._endpoint('sendDocument');
    const formData = new FormData();
    formData.append('chat_id', String(chatId));
    if (caption) formData.append('caption', String(caption).slice(0, 1024));

    const blob = new Blob([fileBuffer], { type: 'application/octet-stream' });
    formData.append('document', blob, finalName);

    const options = {
      method: 'POST',
      body: formData,
    };
    if (signal) options.signal = signal;

    try {
      const res = await this.fetchFn(url, options);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(`Telegram sendDocument failed: ${data.description || res.status}`);
      }
      return data.result;
    } catch (err) {
      throw new Error(this._sanitizeError(err));
    }
  }
}

module.exports = {
  TelegramTransport,
  TELEGRAM_API_BASE,
  MAX_MESSAGE_LENGTH,
};
