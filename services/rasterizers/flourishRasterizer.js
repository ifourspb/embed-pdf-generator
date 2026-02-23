const BaseRasterizer = require('./baseRasterizer');
const logger = require('../../utils/logger');
const TextUtils = require('./textUtils');

class FlourishRasterizer extends BaseRasterizer {
  constructor() {
    super('Flourish');
  }

  getSelectors() {
    return ['iframe'];
  }

  async canHandle(page, element) {
    try {
      const tagName = await element.evaluate(el => el.tagName.toLowerCase());
      const src = await element.evaluate(el => el.getAttribute('src') || '');
      
      return tagName === 'iframe' && src.includes('flo.uri.sh');
    } catch (error) {
      return false;
    }
  }

  async getThumbUrl(page, el) {
    const thumb = await page.evaluate((node) => {
      // get iframe src; if empty — look at data-src on .flourish-embed
      const host = node.closest('.flourish-embed');
      const raw = (node.getAttribute('src') || host?.getAttribute('data-src') || '').trim();

      if (!raw) return null;

      // normalize possible protocol-relative URL
      const src = raw.startsWith('//') ? ('https:' + raw) : raw;

      // Look for both story and visualisation; both full URL and relative will work
      // examples:
      // https://flo.uri.sh/visualisation/12345/embed
      // https://public.flourish.studio/story/67890/embed
      // /visualisation/12345/embed
      const m = src.match(/(?:^|:\/\/[^/]+\/)(visualisation|story)\/(\d+)/i);
      if (!m) return null;

      const type = m[1].toLowerCase();     // 'visualisation' | 'story'
      const id   = m[2];

      // Flourish has thumbnails for both story and visualisation
      const thumbUrl = `https://public.flourish.studio/${type}/${id}/thumbnail`;

      return { type, id, thumbUrl };
    }, el).catch(() => null);
    return thumb;
  }

  async rasterize(page, element) {
    try {
      // attempt N times to get "non-empty" screenshot
      let buf = null, attempts = 5;
      const box = await this.ensureVisible(page, element);
      
      if (!box) {
        logger.info('Flourish: failed to get boundingBox');
        return false;
      }

      const thumb = await this.getThumbUrl(page, element);
      logger.info("Flourish thumb: " + thumb?.thumbUrl);
      
      /*
      buf = await element.screenshot({ type: 'png' }).catch(() => null);
      const isEmpty = !buf || await this.isBlankPng(buf);
    */
      const isEmpty = true;
      logger.info("Flourish isEmpty: " + isEmpty);

      // fallback: download PNG from Flourish by data-src="visualisation/ID"
      if (isEmpty) {
        logger.info('🟡 Downloading Flourish PNG by data-src');
        logger.info(element);
        logger.info("Flourish thumb: " + thumb?.thumbUrl);
      
        // outside evaluate — download and replace
        if (thumb && thumb.thumbUrl) {
          try {
            const res = await fetch(thumb.thumbUrl, {
              redirect: 'follow',
              headers: { 'Accept': 'image/avif,image/webp,image/*,*/*' }
            });
            if (res.ok) {
              const buf  = Buffer.from(await res.arrayBuffer());
              const ctyp = (res.headers.get('content-type') || '').toLowerCase();
              const mime = ctyp.includes('image/') ? ctyp : 'image/jpeg';

              const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
              
              // Prepare alt text before passing to page.evaluate
              const altText = TextUtils.getFlourishText('altText', { type: thumb.type, id: thumb.id });
              
              await page.evaluate((node, url, altText) => {
                const img = new Image();
                img.src = url;
                img.style.maxWidth = '100%';
                img.style.height = 'auto';
                img.setAttribute('data-replaced-flourish', '1');
                img.setAttribute('alt', altText);
                node.replaceWith(img);
              }, element, dataUrl, altText);

              // wait for onload of inserted <img> so printing doesn't catch empty
              await page.evaluate(async () => {
                const imgs = Array.from(document.querySelectorAll('img[data-replaced-flourish="1"]'));
                await Promise.all(imgs.map(img => img.complete ? null : new Promise(res => {
                  img.onload = img.onerror = () => res();
                })));
              });

              logger.info('✅ Flourish successfully replaced with image');
              return true;
            }
          } catch (error) {
            logger.warn('Flourish: error downloading thumbnail', error?.message || error);
            // if it didn't work — leave element screenshot as fallback
          }
        }
      }

      return true;

    } catch (e) {
      logger.warn('FlourishRasterizer: fail', e?.message || e);
      return false;
    } finally {
      try { await element.dispose?.(); } catch {}
    }
  }
}

module.exports = FlourishRasterizer;
