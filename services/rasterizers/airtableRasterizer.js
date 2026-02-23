const BaseRasterizer = require('./baseRasterizer');
const logger = require('../../utils/logger');

// Viewport limits for screenshot page
const MIN_VIEWPORT = { width: 400, height: 300 };
const MAX_VIEWPORT = { width: 1200, height: 800 };
const DEFAULT_VIEWPORT = { width: 800, height: 600 };
const GOTO_TIMEOUT_MS = 25000;
const RENDER_WAIT_MS = 4000;

class AirtableRasterizer extends BaseRasterizer {
  constructor() {
    super('Airtable');
  }

  getSelectors() {
    return ['iframe'];
  }

  async canHandle(page, element) {
    try {
      const tagName = await element.evaluate(el => el.tagName.toLowerCase());
      const src = await element.evaluate(el => el.getAttribute('src') || '');

      return tagName === 'iframe' && src.includes('airtable.com');
    } catch (error) {
      return false;
    }
  }

  /**
   * Replace iframe with text placeholder (fallback when screenshot fails)
   */
  async replaceWithPlaceholder(page, element, iframeSrc) {
    await page.evaluate((node, src) => {
      const container = document.createElement('div');
      container.style.cssText = `
        border: 2px solid #2d7ff9;
        border-radius: 8px;
        padding: 40px 20px;
        text-align: center;
        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        color: white;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
        margin: 20px 0;
        box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
        max-width: 100%;
      `;
      container.setAttribute('data-replaced-airtable', '1');
      const icon = document.createElement('div');
      icon.style.cssText = 'font-size: 48px; margin-bottom: 16px;';
      icon.textContent = '📊';
      const textEn = document.createElement('div');
      textEn.style.cssText = 'font-size: 16px; font-weight: 600; margin-bottom: 8px; line-height: 1.4;';
      textEn.textContent = 'Dynamic table available in full version:';
      const textRu = document.createElement('div');
      textRu.style.cssText = 'font-size: 18px; font-weight: 400; opacity: 0.9; line-height: 1.4; margin-bottom: 16px;';
      textRu.textContent = 'Здесь динамическая таблица, полная версия по ссылке:';
      container.appendChild(icon);
      container.appendChild(textRu);
      container.appendChild(textEn);
      if (src) {
        const link = document.createElement('a');
        link.href = src;
        link.target = '_blank';
        link.style.cssText = 'display: inline-block; margin-top: 12px; padding: 8px 16px; background: rgba(255,255,255,0.2); color: white; text-decoration: none; border-radius: 4px; font-size: 14px; word-break: break-all;';
        link.textContent = src;
        container.appendChild(link);
      }
      node.replaceWith(container);
    }, element, iframeSrc);
  }

  async rasterize(page, element) {
    let src = '';
    try {
      const box = await this.ensureVisible(page, element);

      if (!box) {
        logger.info('Airtable: failed to get boundingBox');
        return false;
      }

      const rawSrc = await element.evaluate(el => el.getAttribute('src') || '');
      src = (rawSrc || '').trim().startsWith('//') ? `https:${rawSrc.trim()}` : (rawSrc || '').trim();

      if (!src) {
        logger.info('Airtable: no iframe src');
        await this.replaceWithPlaceholder(page, element, '');
        return true;
      }

      logger.info(`Airtable: inflight screenshot for ${src}`);

      const browser = page.browser();
      if (!browser) {
        logger.warn('Airtable: no browser, using placeholder');
        await this.replaceWithPlaceholder(page, element, src);
        return true;
      }

      const width = Math.round(Math.max(MIN_VIEWPORT.width, Math.min(MAX_VIEWPORT.width, box.width || DEFAULT_VIEWPORT.width)));
      const height = Math.round(Math.max(MIN_VIEWPORT.height, Math.min(MAX_VIEWPORT.height, box.height || DEFAULT_VIEWPORT.height)));

      const screenshotPage = await browser.newPage();
      try {
        await screenshotPage.setViewport({ width, height, deviceScaleFactor: 1 });
        await screenshotPage.goto(src, {
          waitUntil: 'domcontentloaded',
          timeout: GOTO_TIMEOUT_MS,
        });
        await this.sleep(screenshotPage, RENDER_WAIT_MS);

        const buf = await screenshotPage.screenshot({
          type: 'png',
          fullPage: false,
        });

        if (!buf || buf.length < 100) {
          logger.warn('Airtable: empty or tiny screenshot, using placeholder');
          await this.replaceWithPlaceholder(page, element, src);
          return true;
        }

        const dataUrl = `data:image/png;base64,${buf.toString('base64')}`;

        await page.evaluate((node, url, iframeSrc) => {
          const wrap = document.createElement('div');
          wrap.setAttribute('data-replaced-airtable', '1');
          wrap.style.cssText = 'max-width: 100%; margin: 0 auto 1.5em auto; border: 1px solid #e1e8ed; border-radius: 6px; overflow: hidden; box-sizing: border-box;';
          const img = new Image();
          img.src = url;
          img.style.cssText = 'max-width: 100%; height: auto; display: block; vertical-align: top;';
          img.setAttribute('alt', 'Airtable table');
          wrap.appendChild(img);
          if (iframeSrc) {
            const footer = document.createElement('div');
            footer.style.cssText = 'padding: 10px 12px; background: #f5f7f9; border-top: 1px solid #e1e8ed;';
            const link = document.createElement('a');
            link.href = iframeSrc;
            link.target = '_blank';
            link.style.cssText = 'font-size: 13px; color: #2d7ff9; text-decoration: none; word-break: break-all;';
            link.textContent = 'Открыть таблицу / Open table';
            footer.appendChild(link);
            wrap.appendChild(footer);
          }
          node.replaceWith(wrap);
        }, element, dataUrl, src);

        await page.evaluate(() => {
          const wraps = Array.from(document.querySelectorAll('[data-replaced-airtable="1"]'));
          const imgs = wraps.flatMap(w => Array.from(w.querySelectorAll('img')));
          return Promise.all(imgs.map(img => img.complete ? null : new Promise(res => { img.onload = img.onerror = () => res(); })));
        });

        logger.info('✅ Airtable iframe replaced with screenshot');
        return true;
      } finally {
        await screenshotPage.close().catch(() => {});
      }
    } catch (e) {
      logger.warn('AirtableRasterizer: screenshot failed, using placeholder', e?.message || e);
      try {
        await this.replaceWithPlaceholder(page, element, src);
      } catch (placeholderErr) {
        logger.warn('AirtableRasterizer: placeholder replace failed', placeholderErr?.message);
      }
      return true;
    } finally {
      try { await element.dispose?.(); } catch {}
    }
  }
}

module.exports = AirtableRasterizer;
