const crypto = require('crypto');
const config = require('../config');

/**
 * Generates a hash from the API key for use in filenames
 * @param {string} apiKey - API key
 * @returns {string} - Full hash
 */
function generateApiKeyHash(apiKey) {
  if (!apiKey) {
    return 'public'; // For public files when auth is disabled
  }
  
  const hash = crypto.createHash('sha256').update(apiKey).digest('hex');
  return hash; // Return full hash
}

/**
 * Extracts hash from filename
 * @param {string} filename - Filename
 * @returns {string|null} - Hash or null if not found
 */
function extractHashFromFilename(filename) {
  const match = filename.match(/^([a-f0-9]{64})_(.+)$/);
  return match ? match[1] : null;
}

/**
 * Extracts original filename without hash prefix
 * @param {string} filename - Filename with hash prefix
 * @returns {string} - Original filename
 */
function extractOriginalFilename(filename) {
  const match = filename.match(/^([a-f0-9]{64})_(.+)$/);
  return match ? match[2] : filename;
}

/**
 * Checks whether the user has access to a file
 * @param {string} filename - Filename
 * @param {string} userApiKey - User's API key
 * @returns {boolean} - true if access is allowed
 */
function hasFileAccess(filename, userApiKey) {
  // If auth is disabled, allow access to all files
  if (!config.auth.enabled) {
    return true;
  }
  
  const fileHash = extractHashFromFilename(filename);
  const userHash = generateApiKeyHash(userApiKey);
  
  // If file has no hash, it's a legacy file — deny access
  if (!fileHash) {
    return false;
  }
  
  return fileHash === userHash;
}

/**
 * Creates a filename prefixed with the API key hash
 * @param {string} originalFilename - Original filename
 * @param {string} apiKey - API key
 * @returns {string} - Filename with hash prefix
 */
function createHashedFilename(originalFilename, apiKey) {
  const hash = generateApiKeyHash(apiKey);
  return `${hash}_${originalFilename}`;
}

module.exports = {
  generateApiKeyHash,
  extractHashFromFilename,
  extractOriginalFilename,
  hasFileAccess,
  createHashedFilename
};
