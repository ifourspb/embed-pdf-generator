const BaseRasterizer = require('./baseRasterizer');
const logger = require('../../utils/logger');

/**
 * Rasterizer for Owl Carousel galleries
 * Converts dynamic carousel galleries into static image lists
 */
class OwlRasterizer extends BaseRasterizer {
  constructor() {
    super();
    this.name = 'OwlRasterizer';
  }

  getSelectors() {
    return ['.owl-carousel'];
  }

  /**
   * Check if element is an Owl carousel that can be handled
   */
  async canHandle(page, element) {
    try {
      const tagName = await element.evaluate(el => el.tagName.toLowerCase());
      const className = await element.evaluate(el => el.className || '');
      
      // Check if it's a div with owl-carousel class
      return tagName === 'div' && className.includes('owl-carousel');
    } catch (error) {
      return false;
    }
  }

  /**
   * Convert Owl carousel to static image list
   */
  async rasterize(page, element) {
    try {
      logger.info('🖼️ Owl: processing carousel gallery');
      
      // Get carousel info for logging
      const carouselInfo = await element.evaluate(el => {
        const itemCount = el.querySelectorAll('.owl-item:not(.cloned)').length;
        return { itemCount };
      });
      
      logger.info(`🖼️ Owl: found ${carouselInfo.itemCount} items`);

      // Convert carousel to static content list
      await page.evaluate((node) => {
        // Take only non-cloned slides with all their content
        const items = Array.from(
          node.querySelectorAll('.owl-item:not(.cloned)')
        ).map(owlItem => {
          // Create container for each item
          const container = document.createElement('div');
          container.style.margin = '0 0 20px 0';
          container.style.padding = '0';
          container.style.width = '100%';
          container.style.border = 'none';
          container.style.background = 'none';
          container.setAttribute('data-replaced-owl', '1');
          
          // Clone all content from owl-item
          const content = owlItem.cloneNode(true);
                    
          // Ensure content is visible and properly styled
          content.style.display = 'block';
          content.style.width = '100%';
          content.style.height = 'auto';
          content.style.position = 'static';
          content.style.transform = 'none';
          
          container.appendChild(content);

          console.log(container);

          return container;
        });

        // Completely clear carousel and insert flat list of items
        node.innerHTML = '';
        items.forEach(item => node.appendChild(item));

        // Remove "owl" classes so styles/scripts don't interfere
        node.classList.remove('owl-carousel', 'owl-loaded', 'owl-drag');
        node.setAttribute('data-rasterized', 'owl-carousel');
      }, element);

      // Slightly "nudge" layout — sometimes helps finish lazy loading
      await page.evaluate(() => window.dispatchEvent(new Event('resize')));

      // Wait for content to load
      await page.evaluate(async () => {
        const containers = Array.from(document.querySelectorAll('[data-replaced-owl="1"]'));
        const imgs = containers.flatMap(container => Array.from(container.querySelectorAll('img')));
        await Promise.all(imgs.map(img => img.complete ? null : new Promise(res => {
          img.onload = img.onerror = () => res();
        })));
      });

      logger.info(`✅ Owl: carousel successfully converted to ${carouselInfo.itemCount} static items`);
      return true;

    } catch (e) {
      logger.warn('OwlRasterizer: fail', e?.message || e);
      return false;
    } finally {
      try { await element.dispose?.(); } catch {}
    }
  }
}

module.exports = OwlRasterizer;
