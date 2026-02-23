const BaseRasterizer = require('./baseRasterizer');
const logger = require('../../utils/logger');

class CustomRasterizer extends BaseRasterizer {
  constructor() {
    super('Custom');
  }

  async canHandle(page, element) {
    try {
      const tagName = await element.evaluate(el => el.tagName.toLowerCase());
      const className = await element.evaluate(el => el.className || '');
      
      // Example: process elements with specific class
      return tagName === 'div' && className.includes('custom-widget');
    } catch (error) {
      return false;
    }
  }

  async rasterize(page, element) {
    try {
      logger.info('🎨 Applying custom rasterizer');
      
      const box = await this.ensureVisible(page, element);
      if (!box) {
        logger.info('Custom: failed to get boundingBox');
        return false;
      }

      // Here you can add any rasterization logic
      // For example, replace element with image or change its styles
      
      await page.evaluate((node) => {
        // Example: add special class for printing
        node.classList.add('custom-rasterized');
        node.style.border = '2px solid #007bff';
      }, element);

      logger.info('✅ Custom element processed');
      return true;

    } catch (e) {
      logger.warn('CustomRasterizer: fail', e?.message || e);
      return false;
    } finally {
      try { await element.dispose?.(); } catch {}
    }
  }
}

module.exports = CustomRasterizer;
