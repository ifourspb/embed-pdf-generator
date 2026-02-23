// PdfRenderService.js
const puppeteer = require('puppeteer');
const logger = require('../utils/logger');
const sharp = require('sharp');
const { manager: rasterizerManager } = require('./rasterizers');
const poolService = require('./poolService');
const fileService = require('./fileService');
const path = require('path');

class PdfRenderService {
  /**
   * List of domains to block (analytics, tracking, ads, social media)
   */
  static BLOCKED_DOMAINS = [
    // Analytics & Tracking
    'google-analytics.com',
    'analytics.google.com',
    'googletagmanager.com',
    'googletagservices.com',
    'google.com/analytics',
    'facebook.com/tr',
    'facebook.com/privacy_sandbox',
    'facebook.net',
    'connect.facebook.net',
    'doubleclick.net',
    'hotjar.com',
    'mouseflow.com',
    'crazyegg.com',
    'mixpanel.com',
    'segment.com',
    'segment.io',
    'amplitude.com',
    'heap.io',
    'fullstory.com',
    'logrocket.com',
    
    // Ads
    'googlesyndication.com',
    'adservice.google.com',
    'ads.facebook.com',
    'adnxs.com',
    'doubleclick.net',
    'advertising.com',
    'pubmatic.com',
    'rubiconproject.com',
    'casalemedia.com',
    'criteo.com',
    'outbrain.com',
    'taboola.com',
    
    // Social Media Widgets
    'platform.twitter.com',
    'connect.facebook.net/en_US/sdk.js',
    'platform.linkedin.com',
    'apis.google.com/se/0/_/+1/fastbutton',
    'platform.instagram.com',
    
    // Chat & Support Widgets
    'intercom.io',
    'intercomcdn.com',
    'crisp.chat',
    'livechatinc.com',
    'zendesk.com/embeddable_framework',
    'tawk.to',
    'drift.com',
    'olark.com',
    
    // Other tracking
    'quantserve.com',
    'scorecardresearch.com',
    'newrelic.com',
    'nr-data.net',
    'sentry.io',
    'bugsnag.com',
    'rollbar.com',
  ];

  /**
   * Check if URL should be blocked
   */
  static shouldBlockRequest(url) {
    try {
      const urlLower = url.toLowerCase();
      return PdfRenderService.BLOCKED_DOMAINS.some(domain => urlLower.includes(domain));
    } catch (e) {
      return false;
    }
  }

  /**
   * Setup request interception to block unwanted domains and track requests
   */
  static async setupRequestInterception(page, { slowMs = 4000 } = {}) {
    const inflight = new Map();
    const blockedRequests = [];
    
    try {
      await page.setRequestInterception(true);
      
      const keyOf = (req) => `${req.method()} ${req.resourceType()} ${req.url()}`;
      
      page.on('request', (request) => {
        try {
          const url = request.url();
          
          // Check if should block
          if (PdfRenderService.shouldBlockRequest(url)) {
            blockedRequests.push({ url, type: request.resourceType() });
            request.abort('blockedbyclient').catch(() => {});
            return;
          }
          
          // Track request
          const key = keyOf(request);
          inflight.set(key, {
            url: request.url(),
            type: request.resourceType(),
            method: request.method(),
            start: Date.now(),
          });
          
          request.continue().catch(() => {});
        } catch (error) {
          // Request might already be handled, ignore
          logger.debug('Request handler error:', error.message);
        }
      });
      
      const done = (req) => {
        const key = keyOf(req);
        inflight.delete(key);
      };
      
      page.on('requestfinished', done);
      page.on('requestfailed', (req) => {
        const key = keyOf(req);
        const meta = inflight.get(key);
        inflight.delete(key);
        
        const url = req.url();
        const failure = req.failure();
        const isBlocked = PdfRenderService.shouldBlockRequest(url);
        
        // Only log non-blocked failures as warnings
        if (isBlocked) {
          logger.debug('🚫 Blocked request (expected):', {
            url: req.url(),
            type: req.resourceType(),
            errorText: failure?.errorText,
          });
        } else {
          logger.warn('❌ Request failed', {
            url: req.url(),
            type: req.resourceType(),
            method: req.method(),
            failure: failure,
            elapsedMs: meta ? Date.now() - meta.start : undefined,
          });
        }
      });
      
      // Periodic monitoring of slow requests
      const interval = setInterval(() => {
        const now = Date.now();
        const slow = [];
        for (const v of inflight.values()) {
          const elapsed = now - v.start;
          if (elapsed >= slowMs) slow.push({ ...v, elapsedMs: elapsed });
        }
        if (slow.length) {
          slow.sort((a, b) => b.elapsedMs - a.elapsedMs);
          logger.warn(`⏳ Inflight requests >= ${slowMs}ms: ${slow.length}`, slow.slice(0, 20));
        }
      }, 1000);
      
      page.on('close', () => clearInterval(interval));
      
      logger.info('✅ Request interception enabled with blocking');
      
      return {
        getInflight: () => Array.from(inflight.values()).map(v => ({ ...v, elapsedMs: Date.now() - v.start })),
        stop: () => clearInterval(interval),
        getBlockedSummary: () => {
          const summary = blockedRequests.reduce((acc, req) => {
            const domain = new URL(req.url).hostname;
            acc[domain] = (acc[domain] || 0) + 1;
            return acc;
          }, {});
          return {
            total: blockedRequests.length,
            byDomain: summary,
          };
        },
      };
    } catch (e) {
      logger.warn('⚠️ Failed to enable request interception:', e.message);
      return {
        getInflight: () => [],
        stop: () => {},
      };
    }
  }

  /**
   * Utility function to add timeout to promises
   */
  static withTimeout(promise, ms, label = 'operation') {
    let t;
    const startTime = Date.now();
    const timeout = new Promise((_, rej) => {
      t = setTimeout(() => {
        const elapsed = Date.now() - startTime;
        logger.warn(`⏱️ Timeout after ${elapsed}ms (limit: ${ms}ms) for operation: ${label}`);
        rej(new Error(`Timeout: ${label} (${elapsed}ms / ${ms}ms)`));
      }, ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
  }

  /**
   * Cross-version sleep: new versions → waitForTimeout, old → waitFor, otherwise Node setTimeout
   */
  static async sleep(page, ms) {
    try {
      if (page && typeof page.waitForTimeout === 'function') return page.waitForTimeout(ms);
      if (page && typeof page.waitFor === 'function') return page.waitFor(ms);
    } catch (_) {}
    return new Promise(r => setTimeout(r, ms));
  }

  /**
   * Auto-scroll page to load lazy content
   */
  static async autoScroll(page, maxMs = 15000) {
    const started = Date.now();
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const before = await page.evaluate(() => window.scrollY);
      await page.evaluate(() => window.scrollBy(0, Math.floor(window.innerHeight * 0.9)));
      await PdfRenderService.sleep(page, 150);
      const after = await page.evaluate(() => window.scrollY);
      const atBottom = await page.evaluate(() =>
        (window.innerHeight + window.scrollY) >= (document.body.scrollHeight - 2)
      );
      if (atBottom || after === before) break;
      if (Date.now() - started > maxMs) break;
    }
    // Return to top before printing
    await page.evaluate(() => window.scrollTo(0, 0));
  }

  /**
   * Generate print CSS with configurable max content width
   */
  static printCss({ maxContentWidth = 1024 } = {}) {
    return `
@page { size: A4; margin: 10mm; }
html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { max-width: ${maxContentWidth}px; margin: 0 auto; }
* { animation: none !important; transition: none !important; }
/* fixed panels don't overlap content when printing */
*[style*="position:fixed"], header[style*="position:fixed"], nav[style*="position:fixed"] { position: static !important; }
/* don't break key blocks */
h1, h2, h3, h4, h5, h6, img, figure, blockquote, pre, table, thead, tbody, tr, ul, ol, li, .card, .post, .article {
  break-inside: avoid;
}
/* remove strange video control elements */
video::-internal-media-controls-download-button { display:none; }
`;
  }

  /**
   * Apply custom CSS to hide unwanted elements
   */
  static async hideUnwantedElements(page, customCSS = null) {
    try {
      // If custom CSS is passed, use it
      if (customCSS && typeof customCSS === 'string' && customCSS.trim().length > 0) {
        await page.addStyleTag({
          content: customCSS
        });
      }
    } catch (_) {}
  }

  constructor(launchOptions = {}) {
    this.launchOptions = launchOptions;
  }

  async init() {
    // Ensure pool service is initialized
    if (!poolService.browser) {
      await poolService.initialize();
    }
  }

  async close() {
    // Pool service handles browser cleanup
    await poolService.cleanup();
  }

  /**
   * Renders URL to multi-page PDF with copyable text (DOM → PDF).
   */
  async urlToSelectablePdf(
    url,
    outputPath,
    {
      viewport = { width: 1280, height: 900, deviceScaleFactor: 1 },
      waitExtraMs = 10000,      // give time for embeds/widgets
      maxScrollMs = 15000,     // auto-scroll for lazy-load
      emulateMedia = 'screen', // or 'print'
      margins = { top: '10mm', right: '10mm', bottom: '12mm', left: '10mm' },
      maxContentWidth = 1024,  // so text is readable
      scale = 1,               // Chrome print scale
      format = 'A4',
      timeoutMs = 45000,
      customCSS = null         // Custom CSS for hiding elements
    } = {}
  ) {
    const startTime = Date.now();
    await this.init();
    
    // Use shorter timeout for getting page from pool (30s), not the full navigation timeout
    const poolTimeoutMs = 30000;
    logger.info(`⏳ Waiting for available page from pool (timeout: ${poolTimeoutMs}ms)...`);
    const page = await poolService.getPage(poolTimeoutMs);
    logger.info(`✅ [${Math.round((Date.now() - startTime) / 1000)}s] Page acquired from pool`);
    
    let net = null;

    try {
      page.setDefaultNavigationTimeout(timeoutMs);
      page.setDefaultTimeout(timeoutMs);

      await page.setViewport(viewport);
      try { await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'); } catch (_) {}
      try { if (typeof page.setBypassCSP === 'function') await page.setBypassCSP(true); } catch (_) {}

      page.on('console', msg => {
        logger.info(`🖥 console.${msg.type()}: ${msg.text()}`);
      });

      page.on('pageerror', err => {
        logger.warn('💥 pageerror', { message: err.message, stack: err.stack });
      });

      page.on('error', err => {
        logger.warn('🔥 browser error', { message: err.message, stack: err.stack });
      });

      // Setup request interception with blocking and network debug
      net = await PdfRenderService.setupRequestInterception(page, { slowMs: 4000 });

      logger.info(`▶️ [${Math.round((Date.now() - startTime) / 1000)}s] Opening URL: ${url} (timeout: ${timeoutMs}ms)`);
      await PdfRenderService.withTimeout(
        page.goto(url, { waitUntil: ['load', 'domcontentloaded'], timeout: timeoutMs }),
        timeoutMs,
        'goto'
      );
      logger.info(`✅ [${Math.round((Date.now() - startTime) / 1000)}s] Page loaded`);

      // DOM complete
      await PdfRenderService.withTimeout(
        page.waitForFunction(() => document.readyState === 'complete'),
        10000,
        'dom complete'
      ).catch(() => {});
      logger.info(`✅ [${Math.round((Date.now() - startTime) / 1000)}s] DOM ready`);

      // Fonts (if available)
      await PdfRenderService.withTimeout(
        page.evaluate(() => (document.fonts ? document.fonts.ready : Promise.resolve())),
        8000,
        'fonts.ready'
      ).catch(() => {});
      logger.info(`✅ [${Math.round((Date.now() - startTime) / 1000)}s] Fonts loaded`);

      // Disable animations/transitions + print CSS
      await page.addStyleTag({ content: PdfRenderService.printCss({ maxContentWidth }) }).catch(() => {});
      // Apply custom CSS for hiding elements
      await PdfRenderService.hideUnwantedElements(page, customCSS);
      logger.info(`✅ [${Math.round((Date.now() - startTime) / 1000)}s] CSS applied`);

      // Auto-scroll for lazy loading
      logger.info(`🔄 [${Math.round((Date.now() - startTime) / 1000)}s] Starting auto-scroll (max: ${maxScrollMs}ms)`);
      await PdfRenderService.autoScroll(page, maxScrollMs);
      logger.info(`✅ [${Math.round((Date.now() - startTime) / 1000)}s] Auto-scroll completed`);

      // Wait for embeds
      if (waitExtraMs > 0) {
        logger.info(`⏳ [${Math.round((Date.now() - startTime) / 1000)}s] Waiting ${waitExtraMs}ms for embeds`);
        await PdfRenderService.sleep(page, waitExtraMs);
      }

      try { await page.emulateMediaType(emulateMedia); } catch (_) {}

       // Rasterize elements using modular system
       logger.info(`🎨 [${Math.round((Date.now() - startTime) / 1000)}s] Starting rasterization`);
       await rasterizerManager.rasterizeAll(page);
       logger.info(`✅ [${Math.round((Date.now() - startTime) / 1000)}s] Rasterization completed`);

      // Print: text will remain copyable
      logger.info(`📄 [${Math.round((Date.now() - startTime) / 1000)}s] Starting PDF generation (timeout: ${timeoutMs}ms)`);
      await PdfRenderService.withTimeout(
        page.pdf({
          path: outputPath,
          format,
          printBackground: true,
          preferCSSPageSize: false,
          margin: margins,
          scale
        }),
        timeoutMs,
        'page.pdf'
      );
      logger.info(`✅ [${Math.round((Date.now() - startTime) / 1000)}s] PDF generation completed`);

      logger.info(`✅ PDF ready: ${outputPath} (total time: ${Math.round((Date.now() - startTime) / 1000)}s)`);
      
      // Log blocking summary
      if (net && net.getBlockedSummary) {
        const blockSummary = net.getBlockedSummary();
        if (blockSummary.total > 0) {
          logger.info(`🚫 Blocked ${blockSummary.total} tracking/analytics requests:`, blockSummary.byDomain);
        }
      }
      
      return { success: true, path: outputPath };
    } catch (e) {
      const elapsed = Math.round((Date.now() - startTime) / 1000);
      
      if (net) {
        logger.warn('⏳ Inflight at failure:', net.getInflight().slice(0, 50));
      }
      
      logger.error(`❌ PDF printing error after ${elapsed}s:`, {
        error: e?.message || e,
        stack: e?.stack,
        url,
        timeoutMs,
        elapsedSeconds: elapsed
      });
      throw e;
    } finally {
      if (net) {
        net.stop();
      }
      poolService.releasePage(page);
    }
  }

  /**
   * Unified PDF generation function for both controller and worker
   * @param {Object} params - Generation parameters
   * @param {string} params.url - URL to convert to PDF
   * @param {string} params.filename - Desired filename
   * @param {string} params.apiKey - API key for file access control
   * @param {string} params.outputDir - Output directory path
   * @param {Object} params.pdfOptions - PDF generation options
   * @param {boolean} params.isWorker - Whether called from worker (affects response format)
   * @returns {Object} Generation result
   */
  async generatePDFUnified({ url, filename, apiKey, outputDir, pdfOptions, isWorker = false }) {
    const startTime = Date.now();
    let outputPath = null;
    
    try {
      // Ensure output directory exists
      await fileService.ensureDirectoryExists(outputDir);
      
      // Generate final filename
      const finalFilename = fileService.generateFilename(filename, apiKey);
      outputPath = fileService.getFilePath(finalFilename, outputDir);
      
      logger.info(`🎯 Starting PDF generation: ${url} → ${finalFilename}`);
      
      // Generate PDF using the existing method
      const result = await this.urlToSelectablePdf(url, outputPath, pdfOptions);
      
      // Get file stats for response
      const fileStats = await fileService.getFileStats(outputPath);
      
      const generationResult = {
        success: true,
        filename: finalFilename,
        originalFilename: filename,
        downloadUrl: `/api/download/${finalFilename}`,
        duration: Date.now() - startTime,
        fileSize: fileStats.size,
        pageInfo: { pages: 1 }, // Could be enhanced to get actual page count
        method: isWorker ? 'queue-worker' : 'standard',
        url: url,
        generatedAt: new Date().toISOString()
      };
      
      logger.info(`✅ PDF generation completed successfully`, {
        filename: finalFilename,
        duration: generationResult.duration,
        fileSize: generationResult.fileSize,
        method: generationResult.method
      });
      
      return generationResult;
      
    } catch (error) {
      logger.error(`❌ PDF generation failed:`, error);
      
      // Clean up any partial files
      if (outputPath) {
        try {
          await fileService.deleteFile(path.basename(outputPath), path.dirname(outputPath));
        } catch (cleanupError) {
          logger.warn(`⚠️ Failed to cleanup partial file ${outputPath}:`, cleanupError.message);
        }
      }
      
      throw error;
    }
  }
}

// Export instance; pool service handles browser configuration
module.exports = new PdfRenderService();
