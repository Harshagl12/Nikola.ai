'use strict';
// Encryption service for Auto Vault using Electron safeStorage.
// Strictly enforces encryption at rest for sensitive values.
// Never silently falls back to plaintext when encryption is unavailable.

const { safeStorage } = require('electron');

class EncryptionUnavailableError extends Error {
  constructor(message = 'Secure storage (Electron safeStorage) is unavailable on this system. Refusing to store sensitive data in plaintext.') {
    super(message);
    this.name = 'EncryptionUnavailableError';
    this.code = 'ENCRYPTION_UNAVAILABLE';
  }
}

class VaultEncryption {
  constructor(safeStorageInstance = null) {
    this.safeStorage = safeStorageInstance || safeStorage;
  }

  /**
   * Checks whether encryption is available on the current host.
   */
  isAvailable() {
    try {
      return Boolean(this.safeStorage && typeof this.safeStorage.isEncryptionAvailable === 'function' && this.safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  /**
   * Encrypts a sensitive string value.
   * Throws EncryptionUnavailableError if safeStorage is not available.
   * @param {string} plaintext
   * @returns {string} base64-encoded ciphertext
   */
  encrypt(plaintext) {
    if (plaintext === null || plaintext === undefined) return '';
    const str = String(plaintext);
    if (!str) return '';

    if (!this.isAvailable()) {
      throw new EncryptionUnavailableError();
    }

    try {
      const buffer = this.safeStorage.encryptString(str);
      return buffer.toString('base64');
    } catch (err) {
      if (err instanceof EncryptionUnavailableError) throw err;
      throw new Error(`Encryption failed: ${err.message}`);
    }
  }

  /**
   * Decrypts a base64-encoded ciphertext.
   * Throws EncryptionUnavailableError if safeStorage is not available.
   * @param {string} ciphertext
   * @returns {string} decrypted plaintext
   */
  decrypt(ciphertext) {
    if (!ciphertext || typeof ciphertext !== 'string') return '';
    if (!this.isAvailable()) {
      throw new EncryptionUnavailableError();
    }

    try {
      const buffer = Buffer.from(ciphertext, 'base64');
      if (buffer.length === 0) {
        throw new Error('Invalid or empty encrypted buffer');
      }
      return this.safeStorage.decryptString(buffer);
    } catch (err) {
      if (err instanceof EncryptionUnavailableError) throw err;
      throw new Error(`Decryption failed: ${err.message}`);
    }
  }

  /**
   * Determines if a field should be treated as sensitive.
   * Passwords and fields explicitly flagged sensitive are treated as sensitive.
   */
  isSensitiveField(field) {
    if (!field || typeof field !== 'object') return false;
    return Boolean(field.sensitive === true || field.type === 'password' || field.type === 'ssn');
  }
}

module.exports = {
  VaultEncryption,
  EncryptionUnavailableError,
};
