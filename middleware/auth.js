const config = require('../config');
const logger = require('../utils/logger');

/**
 * Получает API ключ из запроса (заголовки или query параметры)
 * @param {Object} req - Объект запроса
 * @returns {string|null} - API ключ или null
 */
const getApiKeyFromRequest = (req) => {
  // Сначала проверяем заголовки
  let apiKey = req.headers[config.auth.apiKey.header.toLowerCase()];
  
  // Если не найден в заголовках, ищем в query параметрах (для GET запросов)
  if (!apiKey && req.method === 'GET' && req.query) {
    apiKey = req.query[config.auth.apiKey.header.toLowerCase()] || req.query.apikey;
  }

  return apiKey;
};

/**
 * Middleware для проверки API Key авторизации
 */
const authMiddleware = (req, res, next) => {
  if (!config.auth.enabled) {
    return next();
  }

  // Проверяем, является ли путь публичным
  const isPublicPath = config.auth.publicPaths.some(path => 
    req.path === path
  );
  
  if (isPublicPath) {
    return next();
  }

  // Получаем API Key из запроса
  const apiKey = getApiKeyFromRequest(req);
  
  if (!apiKey) {
    logger.warn('API key missing from request');
    return res.status(401).json({ 
      error: 'API key required',
      message: `Please provide API key in header: ${config.auth.apiKey.header}`
    });
  }

  if (apiKey !== config.auth.apiKey.value) {
    logger.warn('Invalid API key provided');
    return res.status(403).json({ 
      error: 'Invalid API key',
      message: 'The provided API key is invalid'
    });
  }

  logger.debug('API key authentication successful');
  return next();
};

module.exports = {
  authMiddleware,
  getApiKeyFromRequest
};
