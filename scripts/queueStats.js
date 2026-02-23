#!/usr/bin/env node

/**
 * Script to show queue statistics
 * Usage: node scripts/queueStats.js
 */

const Queue = require('bull');
const logger = require('../utils/logger');

async function showStats() {
  const queue = new Queue('PDF Generation', {
    redis: {
      host: process.env.REDIS_HOST || 'localhost',
      port: process.env.REDIS_PORT || 6379,
      db: process.env.REDIS_DB || 0,
    }
  });

  try {
    const stats = await queue.getJobCounts();
    const waiting = await queue.getWaiting();
    const active = await queue.getActive();
    const failed = await queue.getFailed();
    const completed = await queue.getCompleted();

    console.log('\n📊 Queue Statistics:');
    console.log('═'.repeat(50));
    console.log(`  Waiting:   ${stats.waiting} jobs`);
    console.log(`  Active:    ${stats.active} jobs`);
    console.log(`  Completed: ${stats.completed} jobs`);
    console.log(`  Failed:    ${stats.failed} jobs`);
    console.log(`  Delayed:   ${stats.delayed} jobs`);
    console.log('═'.repeat(50));

    if (active.length > 0) {
      console.log('\n🔄 Active jobs:');
      for (const job of active) {
        const progress = await job.progress();
        console.log(`  - Job ${job.id} (${progress}%)`);
        console.log(`    URL: ${job.data.url}`);
        console.log(`    Started: ${new Date(job.processedOn).toISOString()}`);
      }
    }

    if (waiting.length > 0) {
      console.log('\n⏳ Waiting jobs (first 10):');
      for (const job of waiting.slice(0, 100)) {
        console.log(`  - Job ${job.id}`);
        console.log(`    URL: ${job.data.url}`);
        console.log(`    Added: ${new Date(job.timestamp).toISOString()}`);
      }
      if (waiting.length > 100) {
        console.log(`  ... and ${waiting.length - 10} more`);
      }
    }

    if (failed.length > 0) {
      console.log('\n❌ Failed jobs:');
      for (const job of failed) {
        console.log(`  - Job ${job.id}`);
        console.log(`    URL: ${job.data.url}`);
        console.log(`    Reason: ${job.failedReason}`);
        console.log(`    Attempts: ${job.attemptsMade}/${job.opts.attempts}`);
      }
    }

    console.log('');
    await queue.close();
    process.exit(0);
  } catch (error) {
    logger.error('Error getting stats:', error);
    await queue.close();
    process.exit(1);
  }
}

showStats();
