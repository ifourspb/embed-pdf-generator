const logger = require('../../utils/logger');

class BaseRasterizer {
  constructor(name) {
    this.name = name;
  }

  // Method to check if element is suitable for this rasterizer
  async canHandle(page, element) {
    throw new Error('canHandle method must be implemented');
  }

  // Main rasterization method
  async rasterize(page, element) {
    throw new Error('rasterize method must be implemented');
  }

  // Get CSS selectors that this rasterizer can handle
  getSelectors() {
    return [];
  }

  // Common utilities for all rasterizers
  async sleep(page, ms) {
    try {
      if (page && typeof page.waitForTimeout === 'function') return page.waitForTimeout(ms);
      if (page && typeof page.waitFor === 'function') return page.waitFor(ms);
    } catch (_) {}
    return new Promise(r => setTimeout(r, ms));
  }

  async ensureVisible(page, el, minW = 500, minH = 150, timeout = 8000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        await el.evaluate(e => e.scrollIntoView({ block: 'center', inline: 'center' }));
        await page.evaluate(() => window.dispatchEvent(new Event('resize')));
        const box = await el.boundingBox();
        if (box && box.width >= minW && box.height >= minH) return box;
      } catch {}
      await this.sleep(page, 250);
    }
    return await el.boundingBox();
  }

  async smartNudge(page, el, maxAttempts = 5) {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      logger.info(`🔄 Nudge ${this.name} (attempt ${attempt}/${maxAttempts})`);

      // 1. Force scroll frame to center
      await el.evaluate(node => node.scrollIntoView({ block: 'center', inline: 'center' }))
        .catch(()=>{});

      // 2. Light "shake" transform
      await page.evaluate(node => {
        node.style.transform = 'translateY(-1px)';
        setTimeout(() => node.style.transform = '', 50);
      }, el).catch(()=>{});

      // 3. Mouse/resize events — sometimes help revive rendering
      await page.mouse.move(10, 10).catch(()=>{});
      await page.evaluate(() => window.dispatchEvent(new Event('resize'))).catch(()=>{});

      // 4. Wait a bit for re-rendering
      await this.sleep(page, 1000);
    }
    return false;
  }

  // Rough check for screenshot "emptiness" (almost white/transparent)
  async isBlankPng(buf, thresh = 0.985) {
    try {
      const sharp = require('sharp');
      const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      let nonWhite = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i+1], b = data[i+2], a = data[i+3];
        // pixel "not white and not transparent"
        if (!(a < 8 || (r > 245 && g > 245 && b > 245))) nonWhite++;
      }
      const ratio = nonWhite / (info.width * info.height);
      return ratio < (1 - thresh); // true => almost empty
    } catch {
      return false;
    }
  }
}

module.exports = BaseRasterizer;
