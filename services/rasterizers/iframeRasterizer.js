const BaseRasterizer = require('./baseRasterizer');
const logger = require('../../utils/logger');

class IframeRasterizer extends BaseRasterizer {
  constructor() {
    super('Iframe');
  }

  getSelectors() {
    return ['iframe'];
  }

  async canHandle(page, element) {
    try {
      const tagName = await element.evaluate(el => el.tagName.toLowerCase());
      const src = await element.evaluate(el => el.getAttribute('src') || '');
      
      // Handle iframe, but exclude Flourish, YouTube and Telegram (they are handled separately)
      return tagName === 'iframe' && 
             !src.includes('flo.uri.sh') && 
             !src.includes('youtube.com') && 
             !src.includes('youtu.be') && 
             !src.includes('youtube-nocookie.com') &&
             !(src.includes('t.me/') && src.includes('?embed=1'));
    } catch (error) {
      return false;
    }
  }

  async rasterize(page, element) {
    try {
      // attempt N times to get "non-empty" screenshot
      let buf = null, attempts = 5;
      const box = await this.ensureVisible(page, element);
      await this.smartNudge(page, element);
      
      if (!box) {
        logger.info('Iframe: failed to get boundingBox');
        return false;
      }

      // Here you can add iframe rasterization logic
      // For now just log
      logger.info('Iframe: element processed');
      return true;

    } catch (e) {
      logger.warn('IframeRasterizer: fail', e?.message || e);
      return false;
    } finally {
      try { await element.dispose?.(); } catch {}
    }
  }
}

module.exports = IframeRasterizer;
