const BaseRasterizer = require('./baseRasterizer');
const logger = require('../../utils/logger');
const TextUtils = require('./textUtils');
const sharp = require('sharp');

// Max time to wait for one screenshot attempt (avoid 3min protocol timeout)
const SCREENSHOT_TIMEOUT_MS = 15000;
// Fewer attempts when embed often shows only logo (e.g. on prod) — fail fast and show placeholder
const SCREENSHOT_ATTEMPTS = 3;
// Inflight: open embed URL in new page and screenshot (like Airtable)
// Larger viewport + 2x scale for sharp PDF (avoids pixelation)
const TELEGRAM_VIEWPORT = { width: 800, height: 1200 };
const TELEGRAM_DEVICE_SCALE_FACTOR = 2;
const TELEGRAM_GOTO_TIMEOUT_MS = 20000;
const TELEGRAM_RENDER_WAIT_MS = 5000;
// Max height of screenshot (crop from top — keep top portion of post)
const TELEGRAM_MAX_SCREENSHOT_HEIGHT_PX = 2000;

class TelegramRasterizer extends BaseRasterizer {
  constructor() {
    super('Telegram');
  }

  getSelectors() {
    return ['iframe'];
  }

  /**
   * Replace iframe with image + link (used after successful screenshot — inflight or element).
   */
  async replaceWithImageAndLink(page, element, postInfo, buf) {
    const altText = TextUtils.getTelegramText('altText', { channel: postInfo.channelName });
    const linkText = TextUtils.getTelegramText('linkText', { channel: postInfo.channelName, post: postInfo.postNumber });
    const imageDataUrl = `data:image/png;base64,${buf.toString('base64')}`;
    await page.evaluate((node, info, imageDataUrl, altText, linkText) => {
      const container = document.createElement('div');
      container.style.margin = '0 0 20px 0';
      container.style.border = '1px solid #e1e8ed';
      container.style.borderRadius = '8px';
      container.style.overflow = 'hidden';
      container.style.backgroundColor = '#ffffff';
      const img = document.createElement('img');
      img.src = imageDataUrl;
      img.style.width = '100%';
      img.style.height = 'auto';
      img.style.display = 'block';
      img.alt = altText;
      const link = document.createElement('a');
      link.href = info.directUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.style.display = 'block';
      link.style.padding = '12px 16px';
      link.style.backgroundColor = '#f8f9fa';
      link.style.color = '#1da1f2';
      link.style.textDecoration = 'none';
      link.style.fontSize = '14px';
      link.style.fontFamily = 'system-ui, -apple-system, sans-serif';
      link.style.borderTop = '1px solid #e1e8ed';
      link.textContent = linkText;
      container.appendChild(img);
      container.appendChild(link);
      node.parentNode.replaceChild(container, node);
    }, element, postInfo, imageDataUrl, altText, linkText);
  }

  /**
   * Replace iframe with link-only placeholder when screenshot fails or is empty (e.g. only channel logo on prod).
   */
  async replaceWithPlaceholder(page, element, postInfo) {
    const linkText = TextUtils.getTelegramText('linkText', {
      channel: postInfo.channelName,
      post: postInfo.postNumber
    });
    await page.evaluate((node, info, linkLabel) => {
      const container = document.createElement('div');
      container.style.cssText = 'margin: 0 0 20px 0; border: 1px solid #e1e8ed; border-radius: 8px; overflow: hidden; background: #f0f4f8; padding: 24px 20px;';
      const text = document.createElement('div');
      text.style.cssText = 'font-size: 14px; color: #333; margin-bottom: 12px; font-family: system-ui, sans-serif;';
      text.textContent = 'Пост Telegram (embed не загрузился) / Telegram post (embed not loaded)';
      const link = document.createElement('a');
      link.href = info.directUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.style.cssText = 'display: inline-block; padding: 10px 16px; background: #0088cc; color: #fff; text-decoration: none; border-radius: 6px; font-size: 14px;';
      link.textContent = linkLabel;
      container.appendChild(text);
      container.appendChild(link);
      node.parentNode.replaceChild(container, node);
    }, element, postInfo, linkText);
  }

  /**
   * Crop PNG buffer to max height, keeping the top part of the post.
   * Returns buffer unchanged if height <= maxHeight.
   */
  async cropToMaxHeight(buf, maxHeightPx) {
    try {
      const meta = await sharp(buf).metadata();
      const { width = 0, height = 0 } = meta;
      if (height <= maxHeightPx || width < 1) return buf;
      return await sharp(buf)
        .extract({ left: 0, top: 0, width, height: maxHeightPx })
        .png()
        .toBuffer();
    } catch (e) {
      logger.warn('Telegram: cropToMaxHeight failed', e?.message || e);
      return buf;
    }
  }

  async canHandle(page, element) {
    try {
      const tagName = await element.evaluate(el => el.tagName.toLowerCase());
      const src = await element.evaluate(el => el.getAttribute('src') || '');

      // Handle iframe with Telegram URL
      return tagName === 'iframe' && (
        src.includes('t.me/') &&
        src.includes('?embed=1')
      );
    } catch (error) {
      return false;
    }
  }

  async getPostInfo(page, el) {
    const info = await page.evaluate((node) => {
      const src = (node.getAttribute('src') || '').trim();
      if (!src) return null;

      // Normalize URL
      const url = src.startsWith('//') ? ('https:' + src) : src;

      // Extract post information from URL
      // Format: https://t.me/channel_name/post_number?embed=1
      const match = url.match(/https?:\/\/t\.me\/([^\/]+)\/(\d+)\?embed=1/);
      if (!match) return null;

      const channelName = match[1];
      const postNumber = match[2];

      return {
        channelName,
        postNumber,
        originalUrl: url,
        // Generate URL for direct post view
        directUrl: `https://t.me/${channelName}/${postNumber}`
      };
    }, el).catch(() => null);

    return info;
  }

  async rasterize(page, element) {
    try {
      const box = await this.ensureVisible(page, element);
      if (!box) {
        logger.info('Telegram: failed to get boundingBox');
        return false;
      }

      const postInfo = await this.getPostInfo(page, element);
      if (!postInfo) {
        logger.warn('Telegram: failed to extract post information from URL');
        return false;
      }

      logger.info(`Telegram: channel=${postInfo.channelName}, post=${postInfo.postNumber}`);

      // 1) Inflight: open embed URL in new page and screenshot (like Airtable)
      const browser = page.browser();
      if (browser) {
        const screenshotPage = await browser.newPage();
        try {
          await screenshotPage.setViewport({ ...TELEGRAM_VIEWPORT, deviceScaleFactor: TELEGRAM_DEVICE_SCALE_FACTOR });
          await screenshotPage.goto(postInfo.originalUrl, {
            waitUntil: 'domcontentloaded',
            timeout: TELEGRAM_GOTO_TIMEOUT_MS,
          });
          await this.sleep(screenshotPage, TELEGRAM_RENDER_WAIT_MS);
          let inflightBuf = await screenshotPage.screenshot({ type: 'png', omitBackground: true, fullPage: true });
          if (inflightBuf && inflightBuf.length >= 100) {
            inflightBuf = await this.cropToMaxHeight(inflightBuf, TELEGRAM_MAX_SCREENSHOT_HEIGHT_PX);
            if (inflightBuf && !(await this.isBlankPng(inflightBuf))) {
              logger.info('✅ Telegram: inflight screenshot OK');
              await this.replaceWithImageAndLink(page, element, postInfo, inflightBuf);
              return true;
            }
          }
        } catch (e) {
          logger.warn('Telegram: inflight screenshot failed', e?.message || e);
        } finally {
          await screenshotPage.close().catch(() => {});
        }
      }

      // 2) Fallback: take iframe screenshot in main page (nudge only when inflight failed)
      await this.smartNudge(page, element);
      let buf = null;
      for (let attempt = 1; attempt <= SCREENSHOT_ATTEMPTS; attempt++) {
        logger.info(`📸 Telegram скриншот (попытка ${attempt}/${SCREENSHOT_ATTEMPTS})`);

        try {
          // Wait for content to load
          await this.sleep(page, 2000);

          // Take screenshot with bounded timeout (avoid long protocol timeout)
          const screenshotPromise = element.screenshot({
            type: 'png',
            omitBackground: true
          });
          const timeoutPromise = new Promise((_, reject) => {
            setTimeout(() => reject(new Error('Screenshot timeout')), SCREENSHOT_TIMEOUT_MS);
          });
          buf = await Promise.race([screenshotPromise, timeoutPromise]);

          // Check if screenshot is not empty
          if (buf && !(await this.isBlankPng(buf))) {
            logger.info('✅ Telegram: screenshot successfully created');
            break;
          } else {
            logger.warn(`⚠️ Telegram: empty screenshot (attempt ${attempt})`);
            if (attempt < SCREENSHOT_ATTEMPTS) {
              await this.sleep(page, 1000);
            }
          }
        } catch (e) {
          logger.warn(`❌ Telegram: screenshot error (attempt ${attempt})`, e?.message || e);
          if (attempt < SCREENSHOT_ATTEMPTS) {
            await this.sleep(page, 1000);
          }
        }
      }

      if (!buf || await this.isBlankPng(buf)) {
        logger.warn('Telegram: no usable screenshot (timeout or only logo), replacing with link placeholder');
        await this.replaceWithPlaceholder(page, element, postInfo);
        return true;
      }

      await this.replaceWithImageAndLink(page, element, postInfo, buf);
      logger.info('✅ Telegram: iframe successfully replaced with image');
      return true;

    } catch (e) {
      logger.warn('TelegramRasterizer: fail', e?.message || e);
      return false;
    } finally {
      try { await element.dispose?.(); } catch {}
    }
  }
}

module.exports = TelegramRasterizer;
