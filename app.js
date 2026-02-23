const express = require('express');
const helmet = require('helmet');

const config = require('./config');
const routes = require('./routes');
const { errorHandler } = require('./middleware/errorHandler');
const poolService = require('./services/poolService');
const queueService = require('./services/queueService');
const logger = require('./utils/logger');

const app = express();

// Security
app.use(helmet());

// JSON parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request logging in development
if (config.server.env === 'development') {
  app.use((req, res, next) => {
    logger.debug(`${req.method} ${req.url}`, req.body);
    next();
  });
}

// API routes
app.use('/api', routes);

// 404 handling
app.use('*', (req, res) => {
  res.status(404).json({
    error: 'Endpoint not found',
    available_endpoints: [
      'GET /api/',
      'GET /api/health',
      'POST /api/generate-pdf',
      'GET /api/files',
      'GET /api/download/:filename',
      'DELETE /api/files/:filename'
    ]
  });
});

// Error handling
app.use(errorHandler);

// Service initialization
const initializeServices = async () => {
  try {
    await poolService.initialize();
    
    // Инициализируем очередь только если она включена
    if (config.queue.enabled) {
      await queueService.initialize();
    }
    
    logger.info('✅ All services initialized');
  } catch (error) {
    logger.error('❌ Service initialization error:', error);
    process.exit(1);
  }
};

// Graceful shutdown
const gracefulShutdown = async () => {
  logger.info('🔄 Received shutdown signal...');
  
  try {
    await poolService.cleanup();
    
    // Очищаем очередь
    if (config.queue.enabled) {
      await queueService.cleanup();
    }
    
    logger.info('✅ Application gracefully terminated');
    process.exit(0);
  } catch (error) {
    logger.error('❌ Error during shutdown:', error);
    process.exit(1);
  }
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

module.exports = { app, initializeServices }; 