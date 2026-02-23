#!/usr/bin/env node

/**
 * Script to clean/clear the PDF generation queue
 * Usage: node scripts/clearQueue.js [options]
 */

const Queue = require('bull');
const logger = require('../utils/logger');

async function clearQueue(options = {}) {
  const {
    states = ['waiting', 'delayed', 'failed'],
    keepCompleted = false,
    keepActive = true
  } = options;

  const redisConfig = {
    host: process.env.REDIS_HOST || 'localhost',
    port: process.env.REDIS_PORT || 6379,
    password: process.env.REDIS_PASSWORD || undefined,
    db: process.env.REDIS_DB || 0,
  };

  logger.info('🔄 Connecting to queue...', redisConfig);
  const queue = new Queue('PDF Generation', { redis: redisConfig });

  try {
    // Get current stats
    const stats = await queue.getJobCounts();
    logger.info('📊 Current queue stats:', stats);

    // Clean different job states
    let totalRemoved = 0;

    for (const state of states) {
      logger.info(`🧹 Cleaning ${state} jobs...`);
      
      switch (state) {
        case 'waiting':
          const waiting = await queue.getWaiting();
          for (const job of waiting) {
            await job.remove();
            totalRemoved++;
          }
          logger.info(`✅ Removed ${waiting.length} waiting jobs`);
          break;

        case 'delayed':
          const delayed = await queue.getDelayed();
          for (const job of delayed) {
            await job.remove();
            totalRemoved++;
          }
          logger.info(`✅ Removed ${delayed.length} delayed jobs`);
          break;

        case 'failed':
          const failed = await queue.getFailed();
          for (const job of failed) {
            await job.remove();
            totalRemoved++;
          }
          logger.info(`✅ Removed ${failed.length} failed jobs`);
          break;

        case 'completed':
          if (!keepCompleted) {
            const completed = await queue.getCompleted();
            for (const job of completed) {
              await job.remove();
              totalRemoved++;
            }
            logger.info(`✅ Removed ${completed.length} completed jobs`);
          }
          break;

        case 'active':
          if (!keepActive) {
            logger.warn('⚠️ Removing active jobs - this may interrupt running PDF generation!');
            const active = await queue.getActive();
            for (const job of active) {
              await job.remove();
              totalRemoved++;
            }
            logger.info(`✅ Removed ${active.length} active jobs`);
          }
          break;
      }
    }

    // Get updated stats
    const newStats = await queue.getJobCounts();
    logger.info('📊 New queue stats:', newStats);
    logger.info(`✅ Total removed: ${totalRemoved} jobs`);

    await queue.close();
    process.exit(0);

  } catch (error) {
    logger.error('❌ Error cleaning queue:', error);
    await queue.close();
    process.exit(1);
  }
}

// Parse command line arguments
const args = process.argv.slice(2);
const options = {
  states: ['waiting', 'delayed', 'failed'],
  keepCompleted: true,
  keepActive: true
};

if (args.includes('--all')) {
  options.states = ['waiting', 'delayed', 'failed', 'completed'];
  options.keepCompleted = false;
}

if (args.includes('--active')) {
  options.states.push('active');
  options.keepActive = false;
}

if (args.includes('--help') || args.includes('-h')) {
  console.log(`
Usage: node scripts/clearQueue.js [options]

Options:
  --all       Remove all jobs including completed
  --active    Remove active jobs (WARNING: interrupts running jobs!)
  --help, -h  Show this help message

Examples:
  node scripts/clearQueue.js              # Remove waiting, delayed, and failed
  node scripts/clearQueue.js --all        # Remove all jobs except active
  node scripts/clearQueue.js --all --active  # Remove everything

Default behavior:
  - Removes: waiting, delayed, failed jobs
  - Keeps: completed and active jobs
  `);
  process.exit(0);
}

clearQueue(options);
