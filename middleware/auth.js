const config = require('../config');
const logger = require('../utils/logger');

/**
 * Extracts API key from request (headers or query params)
 * @param {Object} req - Request object
 * @returns {string|null} - API key or null
 */
const getApiKeyFromRequest = (req) => {
  // Check headers first
  let apiKey = req.headers[config.auth.apiKey.header.toLowerCase()];
  
  // Fall back to query params for GET requests
  if (!apiKey && req.method === 'GET' && req.query) {
    apiKey = req.query[config.auth.apiKey.header.toLowerCase()] || req.query.apikey;
  }

  return apiKey;
};

/**
 * Middleware for API key authentication
 */
const authMiddleware = (req, res, next) => {
  if (!config.auth.enabled) {
    return next();
  }

  // Check if path is public
  const isPublicPath = config.auth.publicPaths.some(path => 
    req.path === path
  );
  
  if (isPublicPath) {
    return next();
  }

  // Get API key from request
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
