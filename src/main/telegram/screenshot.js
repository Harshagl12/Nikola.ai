'use strict';
// Screenshot capture service for Telegram Remote Access.
// Captures desktop on demand only when explicitly requested by an authorized user.

const { desktopCapturer, screen } = require('electron');

class ScreenshotService {
  /**
   * @param {object} [deps]
   * @param {function} [deps.captureFn] Custom capture function (e.g., for testing)
   * @param {object} [deps.logger]
   */
  constructor({ captureFn = null, logger = null } = {}) {
    this.captureFn = captureFn;
    this.logger = logger;
  }

  /**
   * Captures the primary display and returns a PNG Buffer.
   * @returns {Promise<Buffer>}
   */
  async captureDesktop() {
    if (this.captureFn) {
      return this.captureFn();
    }

    try {
      const primaryDisplay = screen.getPrimaryDisplay();
      const scale = primaryDisplay.scaleFactor || 1;
      const width = Math.round(primaryDisplay.bounds.width * scale);
      const height = Math.round(primaryDisplay.bounds.height * scale);

      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width, height },
      });

      const primaryId = String(primaryDisplay.id);
      const source = sources.find((s) => s.display_id === primaryId) || sources[0];

      if (!source || source.thumbnail.isEmpty()) {
        throw new Error('Screen capture returned an empty image. Another application or security policy may be blocking capture.');
      }

      return source.thumbnail.toPNG();
    } catch (err) {
      const msg = `Screenshot capture failed: ${(err && err.message) || err}`;
      if (this.logger && typeof this.logger.error === 'function') {
        this.logger.error(msg);
      }
      throw new Error(msg);
    }
  }
}

module.exports = { ScreenshotService };
