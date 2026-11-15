'use strict';

const { VaultService, SUPPORTED_FIELD_TYPES, MASKED_PLACEHOLDER } = require('./service');
const { VaultStorage, DEFAULT_CATEGORIES, BLOCKED_ATTACHMENT_EXTENSIONS, MAX_ATTACHMENT_SIZE } = require('./storage');
const { VaultEncryption, EncryptionUnavailableError } = require('./encryption');

module.exports = {
  VaultService,
  VaultStorage,
  VaultEncryption,
  EncryptionUnavailableError,
  DEFAULT_CATEGORIES,
  PREDEFINED_CATEGORIES: DEFAULT_CATEGORIES,
  SUPPORTED_FIELD_TYPES,
  SUPPORTED_DATA_TYPES: Array.from(SUPPORTED_FIELD_TYPES),
  BLOCKED_ATTACHMENT_EXTENSIONS,
  MAX_ATTACHMENT_SIZE,
  MASKED_PLACEHOLDER,
};
