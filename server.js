const { app, initializeServices } = require('./app');
const config = require('./config');
const logger = require('./utils/logger');

const startServer = async () => {
  try {
    // Initialize services
    await initializeServices();
    
    // Start server
    const server = app.listen(config.server.port, () => {
      logger.info(`🚀 PDF Generator API started on http://localhost:${config.server.port}`);
      logger.info(`📖 Documentation available at http://localhost:${config.server.port}/api`);
      logger.info(`🔧 Mode: ${config.server.env}`);
    });

    // Server error handling
    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        logger.error(`❌ Port ${config.server.port} is already in use`);
      } else {
        logger.error('❌ Server error:', error);
      }
      process.exit(1);
    });

  } catch (error) {
    logger.error('❌ Failed to start server:', error);
    process.exit(1);
  }
};

// Запускаем сервер
startServer(); 