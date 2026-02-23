const Queue = require('bull');
const logger = require('../utils/logger');
const config = require('../config');
const pdfRenderService = require('./pdfRenderService');
const fileService = require('./fileService');
const path = require('path');

class QueueService {
  constructor() {
    this.pdfQueue = null;
    this.isInitialized = false;
  }

  async initialize() {
    try {
      // Check if queue is enabled
      if (process.env.QUEUE_ENABLED === 'false') {
        logger.info('⚠️ Queue service disabled via QUEUE_ENABLED=false');
        this.isInitialized = false;
        return;
      }

      logger.info('🔄 Initializing queue service');
      const redisConfig = {
        host: process.env.REDIS_HOST || (process.env.NODE_ENV === 'production' ? 'redis' : 'localhost'),
        port: process.env.REDIS_PORT || 6379,
        password: process.env.REDIS_PASSWORD || undefined,
        db: process.env.REDIS_DB || 0,
        connectTimeout: 10000,  // 10 секунд на подключение
        lazyConnect: false
      };

      logger.info('🔄 Initializing queue service with Redis config:', {
        host: redisConfig.host,
        port: redisConfig.port,
        db: redisConfig.db
      });

      // Create queue for PDF generation
      this.pdfQueue = new Queue('PDF Generation', {
        redis: redisConfig,
        defaultJobOptions: {
          removeOnComplete: {
            age: 36000,  // Keep for 10 hours (in seconds)
            count: 3000, // But keep max 3000 jobs
          },
          removeOnFail: {
            age: 7200,  // Keep failed jobs for 2 hours
            count: 50,  // But keep max 50 failed jobs
          },
          attempts: 2,           // Maximum 3 attempts
          backoff: {
            type: 'exponential',
            delay: 2000
          }
        }
      });

      // События очереди
      this.pdfQueue.on('completed', (job, result) => {
        logger.info(`✅ PDF job completed: ${job.id}`, {
          filename: result.filename,
          duration: result.duration
        });
      });

      // Добавляем обработчики событий для отладки
      this.pdfQueue.on('error', (error) => {
        logger.error('❌ Queue error:', error);
      });

      this.pdfQueue.on('waiting', (jobId) => {
        logger.info(`⏳ Job ${jobId} is waiting`);
      });

      this.pdfQueue.on('active', (job) => {
        logger.info(`🔄 Job ${job.id} is now active`);
      });


      this.pdfQueue.on('failed', (job, err) => {
        logger.error(`❌ Job ${job.id} failed:`, err);
      });




      // Тестируем подключение к Redis (теперь безопасно для всех процессов)
      await this.testRedisConnection();

      this.isInitialized = true;
      logger.info('✅ Queue service initialized');
    } catch (error) {
      logger.error('❌ Queue service initialization error:', error);
      throw error;
    }
  }

  async testRedisConnection() {
    try {
      // Тестируем подключение к Redis без добавления задач
      // Используем внутренний Redis клиент очереди
      const redisClient = this.pdfQueue.client;

      // Простой ping тест
      await redisClient.ping();

      // Проверяем, что можем записать и прочитать данные
      const testKey = 'queue-test-connection';
      const testValue = Date.now().toString();

      await redisClient.set(testKey, testValue, 'EX', 10); // TTL 10 секунд
      const retrievedValue = await redisClient.get(testKey);

      if (retrievedValue !== testValue) {
        throw new Error('Redis read/write test failed');
      }

      // Очищаем тестовый ключ
      await redisClient.del(testKey);

      logger.info('✅ Redis connection test successful');
    } catch (error) {
      logger.error('❌ Redis connection test failed:', error);
      throw new Error(`Redis connection failed: ${error.message}`);
    }
  }

  /**
   * Регистрирует обработчик задач (вызывается только в воркер процессе)
   */
  registerWorker() {
    if (!this.isInitialized || !this.pdfQueue) {
      logger.error('❌ Queue service not initialized');
      throw new Error('Queue service not initialized');
    }

    logger.info(`🔄 Registering worker with concurrency: ${config.queue.concurrency || 2}`);

    // Обработчик задач - запускаем с ограниченной параллельностью
    this.pdfQueue.process('generate-pdf', config.queue.concurrency || 2, async (job) => {
      logger.info(`🎯 Worker received job: ${job.id}`);
      try {
        return await this.processPDFJob(job);
      } catch (error) {
        logger.error(`💥 Worker job ${job.id} failed:`, error);
        throw error;
      }
    });

    logger.info('✅ Worker registered successfully');
  }

  async processPDFJob(job) {
    try {
      const { url, filename, apiKey, options } = job.data;

      logger.info(`🔄 Processing PDF job: ${job.id}`, { url, filename });

      // Обновляем прогресс
      await job.progress(10);

      // Use PDF options directly from jobData
      const pdfOptions = options.pdfOptions;

      await job.progress(20);

      // Generate PDF using the unified function
      const result = await pdfRenderService.generatePDFUnified({
        url,
        filename,
        apiKey,
        outputDir: options.outputDir,
        pdfOptions,
        isWorker: true
      });

      await job.progress(100);

      logger.info(`✅ PDF job ${job.id} completed successfully`, {
        filename: result.filename,
        duration: result.duration,
        fileSize: result.fileSize
      });

      return result;

    } catch (error) {
      logger.error(`❌ PDF generation failed for job ${job.id}:`, error);
      throw error;
    }
  }

  async addPDFJob(data) {
    if (!this.isInitialized || !this.pdfQueue) {
      throw new Error('Queue service not initialized or disabled');
    }

    try {
      // Добавляем таймаут для операции добавления в очередь
      const job = await Promise.race([
        this.pdfQueue.add('generate-pdf', data, {
          priority: data.priority || 0,
          delay: data.delay || 0
        }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Queue add timeout after 10 seconds')), 10000)
        )
      ]);

      logger.info(`📝 PDF job added to queue: ${job.id}`, {
        url: data.url,
        filename: data.filename
      });

      return job;
    } catch (error) {
      logger.error('❌ Failed to add job to queue:', error);
      throw error;
    }
  }

  async getJobStatus(jobId) {
    if (!this.isInitialized) {
      throw new Error('Queue service not initialized');
    }

    const job = await this.pdfQueue.getJob(jobId);
    if (!job) {
      return null;
    }

    const state = await job.getState();
    const progress = job.progress();

    return {
      id: job.id,
      state,
      progress,
      data: job.data,
      result: job.returnvalue,
      error: job.failedReason,
      createdAt: new Date(job.timestamp),
      processedAt: job.processedOn ? new Date(job.processedOn) : null,
      finishedAt: job.finishedOn ? new Date(job.finishedOn) : null
    };
  }

  async getQueueStats() {
    if (!this.isInitialized || !this.pdfQueue) {
      return {
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
        total: 0
      };
    }

    try {
      const [waiting, active, completed, failed, delayed] = await Promise.all([
        this.pdfQueue.getWaiting(),
        this.pdfQueue.getActive(),
        this.pdfQueue.getCompleted(),
        this.pdfQueue.getFailed(),
        this.pdfQueue.getDelayed()
      ]);

      return {
        waiting: waiting.length,
        active: active.length,
        completed: completed.length,
        failed: failed.length,
        delayed: delayed.length,
        total: waiting.length + active.length + completed.length + failed.length + delayed.length
      };
    } catch (error) {
      logger.warn('⚠️ Error getting queue stats:', error.message);
      return {
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
        total: 0
      };
    }
  }

  async cleanup() {
    if (this.pdfQueue) {
      try {
        // Pause the queue to prevent new jobs from being processed
        await this.pdfQueue.pause();
        logger.info('⏸️ Queue paused for cleanup');

        // Wait a moment for any active jobs to finish
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Close the queue connection
        await this.pdfQueue.close();
        logger.info('✅ Queue service cleaned up');
      } catch (error) {
        logger.warn('⚠️ Error during queue cleanup:', error.message);
      }
    }
  }
}

module.exports = new QueueService();
