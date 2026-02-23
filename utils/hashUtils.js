const crypto = require('crypto');
const config = require('../config');

/**
 * Генерирует хэш от API ключа для использования в имени файла
 * @param {string} apiKey - API ключ
 * @returns {string} - Полный хэш
 */
function generateApiKeyHash(apiKey) {
  if (!apiKey) {
    return 'public'; // Для публичных файлов, когда авторизация отключена
  }
  
  const hash = crypto.createHash('sha256').update(apiKey).digest('hex');
  return hash; // Возвращаем полный хэш
}

/**
 * Извлекает хэш из имени файла
 * @param {string} filename - Имя файла
 * @returns {string|null} - Хэш или null если не найден
 */
function extractHashFromFilename(filename) {
  const match = filename.match(/^([a-f0-9]{64})_(.+)$/);
  return match ? match[1] : null;
}

/**
 * Извлекает оригинальное имя файла без хэша
 * @param {string} filename - Имя файла с хэшем
 * @returns {string} - Оригинальное имя файла
 */
function extractOriginalFilename(filename) {
  const match = filename.match(/^([a-f0-9]{64})_(.+)$/);
  return match ? match[2] : filename;
}

/**
 * Проверяет, имеет ли пользователь доступ к файлу
 * @param {string} filename - Имя файла
 * @param {string} userApiKey - API ключ пользователя
 * @returns {boolean} - true если доступ разрешен
 */
function hasFileAccess(filename, userApiKey) {
  // Если авторизация отключена, доступ ко всем файлам
  if (!config.auth.enabled) {
    return true;
  }
  
  const fileHash = extractHashFromFilename(filename);
  const userHash = generateApiKeyHash(userApiKey);
  
  // Если в файле нет хэша, это старый файл - доступ запрещен
  if (!fileHash) {
    return false;
  }
  
  return fileHash === userHash;
}

/**
 * Создает имя файла с хэшем API ключа
 * @param {string} originalFilename - Оригинальное имя файла
 * @param {string} apiKey - API ключ
 * @returns {string} - Имя файла с хэшем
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
