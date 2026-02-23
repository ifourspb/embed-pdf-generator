const queueService = require('./services/queueService');
const logger = require('./utils/logger');
const config = require('./config');

/**
 * Отдельный процесс-воркер для обработки задач очереди
 */
class QueueWorker {
  constructor() {
    this.isRunning = false;
  }

  async start() {
    try {
      logger.info('🚀 Starting queue worker...');
      
      // Инициализируем только очередь (без веб-сервера)
      await queueService.initialize();
      
      // Регистрируем обработчик задач
      queueService.registerWorker();
      
      this.isRunning = true;
      logger.info('✅ Queue worker started successfully');
      
      // Обработка сигналов завершения
      process.on('SIGTERM', () => this.shutdown('SIGTERM'));
      process.on('SIGINT', () => this.shutdown('SIGINT'));
      
      // Держим процесс живым
      this.keepAlive();
      
    } catch (error) {
      logger.error('❌ Failed to start queue worker:', error);
      process.exit(1);
    }
  }

  async shutdown(signal) {
    if (!this.isRunning) return;
    
    logger.info(`🔄 Received ${signal}, shutting down queue worker gracefully...`);
    this.isRunning = false;
    
    try {
      // Give active jobs time to complete (up to 30 seconds)
      logger.info('⏳ Waiting for active jobs to complete...');
      await this.waitForActiveJobs(30000);
      
      // Clean up queue service
      await queueService.cleanup();
      logger.info('✅ Queue worker shutdown completed');
      process.exit(0);
    } catch (error) {
      logger.error('❌ Error during queue worker shutdown:', error);
      process.exit(1);
    }
  }

  async waitForActiveJobs(timeoutMs = 30000) {
    const startTime = Date.now();
    
    while (Date.now() - startTime < timeoutMs) {
      try {
        const stats = await queueService.getQueueStats();
        if (stats.active === 0) {
          logger.info('✅ All active jobs completed');
          return;
        }
        
        logger.info(`⏳ Waiting for ${stats.active} active jobs to complete...`);
        await new Promise(resolve => setTimeout(resolve, 1000));
      } catch (error) {
        logger.warn('⚠️ Error checking job status during shutdown:', error.message);
        break;
      }
    }
    
    logger.warn('⚠️ Timeout reached, forcing shutdown');
  }

  keepAlive() {
    // Простой способ держать процесс живым
    setInterval(() => {
      if (!this.isRunning) {
        process.exit(0);
      }
    }, 1000);
  }
}

// Запускаем воркер
const worker = new QueueWorker();
worker.start();
