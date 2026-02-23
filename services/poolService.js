const puppeteer = require('puppeteer');
const path = require('path');
const fs = require('fs').promises;
const fss = require('fs');
const config = require('../config');
const logger = require('../utils/logger');

class PoolService {
  constructor() {
    this.browser = null;
    this.pagePool = [];
    this.inUse = 0;
    this.maxPages = 5; // total limit of simultaneously open pages (including busy ones)
    this.waitQueue = []; // page waiters
  }

  async initialize() {
    try {
      logger.info('🔄 Initializing Puppeteer browser...');
      this.browser = await puppeteer.launch(config.pdf.puppeteer);
      const warm = Math.min(2, this.maxPages);
      for (let i = 0; i < warm; i++) {
        this.pagePool.push(await this.browser.newPage());
      }
      logger.info('✅ PDF service initialized');
    } catch (err) {
      logger.error('❌ PDF service initialization error:', err);
      throw err;
    }
  }


  async getPage(timeoutMs = 15000) {
    // 1) there's a free one
    if (this.pagePool.length) {
      this.inUse++;
      return this.pagePool.pop();
    }
    // 2) can create a new one
    if (this.inUse < this.maxPages) {
      this.inUse++;
      return await this.browser.newPage();
    }
    // 3) wait for release with timeout
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waitQueue = this.waitQueue.filter(w => w.resolve !== resolve);
        reject(new Error('Timeout waiting for a free page from pool'));
      }, timeoutMs);
      this.waitQueue.push({ resolve, reject, timer });
    });
  }

  async cleanPage(page) {
    try {
      // Remove all listeners to prevent memory leaks and conflicts
      page.removeAllListeners('request');
      page.removeAllListeners('response');
      page.removeAllListeners('requestfinished');
      page.removeAllListeners('requestfailed');
      page.removeAllListeners('console');
      page.removeAllListeners('pageerror');
      page.removeAllListeners('error');
      page.removeAllListeners('close');
      
      // Disable request interception if enabled
      try {
        await page.setRequestInterception(false);
      } catch (e) {
        // Ignore if already disabled
      }
      
      // Navigate to blank page to clear state
      try {
        await page.goto('about:blank', { waitUntil: 'domcontentloaded', timeout: 5000 });
      } catch (e) {
        logger.warn('⚠️ Failed to navigate to blank page during cleanup:', e.message);
      }
      
      logger.debug('🧹 Page cleaned successfully');
    } catch (error) {
      logger.warn('⚠️ Error cleaning page:', error.message);
    }
  }

  releasePage(page) {
    try {
      // if browser is no longer alive — just close
      if (!this.browser || !this.browser.process()) {
        page.close().catch(() => {});
        return;
      }
      
      // Clean page before returning to pool
      (async () => {
        try {
          await this.cleanPage(page);
          
          // return to pool or close if pool is full
          if (this.pagePool.length < this.maxPages) {
            this.pagePool.push(page);
            logger.debug(`🔄 Page returned to pool (${this.pagePool.length}/${this.maxPages} available)`);
          } else {
            await page.close().catch(() => {});
            logger.debug('🔒 Pool full, page closed');
          }
        } catch (error) {
          logger.warn('⚠️ Error during page release:', error.message);
          await page.close().catch(() => {});
        }
      })();
      
    } finally {
      this.inUse = Math.max(0, this.inUse - 1);
      const waiter = this.waitQueue.shift();
      if (waiter) {
        clearTimeout(waiter.timer);
        (async () => {
          let p = this.pagePool.length ? this.pagePool.pop() : await this.browser.newPage();
          this.inUse++;
          waiter.resolve(p);
        })().catch(waiter.reject);
      }
    }
  }

  async cleanup() {
    logger.info('🔄 Closing PDF service...');
    try {
      // close free pages
      await Promise.all(this.pagePool.map(p => p.close().catch(() => {})));
      this.pagePool = [];
    } finally {
      this.inUse = 0;
      this.waitQueue.splice(0).forEach(w => clearTimeout(w.timer));
      if (this.browser) {
        await this.browser.close().catch(() => {});
        this.browser = null;
      }
      logger.info('✅ PDF service closed');
    }
  }
}

module.exports = new PoolService();
