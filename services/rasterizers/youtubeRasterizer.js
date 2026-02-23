const BaseRasterizer = require('./baseRasterizer');
const logger = require('../../utils/logger');
const TextUtils = require('./textUtils');

class YouTubeRasterizer extends BaseRasterizer {
  constructor() {
    super('YouTube');
  }

  getSelectors() {
    return ['iframe'];
  }

  async canHandle(page, element) {
    try {
      const tagName = await element.evaluate(el => el.tagName.toLowerCase());
      const src = await element.evaluate(el => el.getAttribute('src') || '');
      
      // Handle iframe with YouTube URL
      return tagName === 'iframe' && (
        src.includes('youtube.com') || 
        src.includes('youtu.be') ||
        src.includes('youtube-nocookie.com')
      );
    } catch (error) {
      return false;
    }
  }

  async getThumbUrl(page, el) {
    const thumb = await page.evaluate((node) => {
      const src = (node.getAttribute('src') || '').trim();
      if (!src) return null;

      // Normalize URL
      const url = src.startsWith('//') ? ('https:' + src) : src;

      // Extract VIDEO_ID from various YouTube URL formats
      let videoId = null;

      // Formats:
      // https://www.youtube.com/embed/VIDEO_ID
      // https://www.youtube.com/embed/VIDEO_ID?param=value
      // https://www.youtube-nocookie.com/embed/VIDEO_ID
      // https://youtu.be/VIDEO_ID
      const embedMatch = url.match(/(?:youtube\.com\/embed\/|youtu\.be\/|youtube-nocookie\.com\/embed\/)([a-zA-Z0-9_-]{11})/);
      if (embedMatch) {
        videoId = embedMatch[1];
      }

      // Alternative search in parameters
      if (!videoId) {
        const paramMatch = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
        if (paramMatch) {
          videoId = paramMatch[1];
        }
      }

      if (!videoId) return null;

      // Generate thumbnail image URL
      const thumbUrl = `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`;

      return { videoId, thumbUrl };
    }, el).catch(() => null);
    
    return thumb;
  }

  async rasterize(page, element) {
    try {
      const box = await this.ensureVisible(page, element);
      
      if (!box) {
        logger.info('YouTube: failed to get boundingBox');
        return false;
      }

      const thumb = await this.getThumbUrl(page, element);
      if (!thumb) {
        logger.warn('YouTube: failed to extract VIDEO_ID from URL');
        return false;
      }

      logger.info(`YouTube: VIDEO_ID=${thumb.videoId}, thumb=${thumb.thumbUrl}`);
      
      // Download thumbnail image
      try {
        const res = await fetch(thumb.thumbUrl, {
          redirect: 'follow',
          headers: { 'Accept': 'image/avif,image/webp,image/*,*/*' }
        });
        
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          const ctyp = (res.headers.get('content-type') || '').toLowerCase();
          const mime = ctyp.includes('image/') ? ctyp : 'image/jpeg';

          const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
          
          // Prepare texts before passing to page.evaluate
          const linkText = TextUtils.getYouTubeText('linkText', { videoId: thumb.videoId });
          const altText = TextUtils.getYouTubeText('altText', { videoId: thumb.videoId });
          const titleText = TextUtils.getYouTubeText('titleText', { videoId: thumb.videoId });
          
          // Replace iframe with link + image
          await page.evaluate((node, url, videoId, linkText, altText, titleText) => {
            // Create container for link and image
            const container = document.createElement('div');
            container.style.margin = '0 0 20px 0';
            container.style.textAlign = 'center';
            
            // Create YouTube link
            const link = document.createElement('a');
            link.href = `https://www.youtube.com/watch?v=${videoId}`;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = linkText;
            link.style.display = 'block';
            link.style.marginBottom = '8px';
            link.style.color = '#ff0000';
            link.style.textDecoration = 'none';
            link.style.fontWeight = 'bold';
            link.style.fontSize = '14px';
            
            // Add hover effect
            link.addEventListener('mouseenter', () => {
              link.style.textDecoration = 'underline';
            });
            link.addEventListener('mouseleave', () => {
              link.style.textDecoration = 'none';
            });
            
            // Create image
            const img = new Image();
            img.src = url;
            img.style.maxWidth = '100%';
            img.style.height = 'auto';
            img.style.display = 'block';
            img.setAttribute('data-replaced-youtube', '1');
            img.setAttribute('data-video-id', videoId);
            img.setAttribute('alt', altText);
            img.setAttribute('title', titleText);
            
            // Add styles for better display
            img.style.borderRadius = '8px';
            img.style.boxShadow = '0 2px 8px rgba(0,0,0,0.1)';
            
            // Assemble container
            container.appendChild(link);
            container.appendChild(img);
            
            node.replaceWith(container);
          }, element, dataUrl, thumb.videoId, linkText, altText, titleText);

          // Wait for image to load
          await page.evaluate(async () => {
            const imgs = Array.from(document.querySelectorAll('img[data-replaced-youtube="1"]'));
            await Promise.all(imgs.map(img => img.complete ? null : new Promise(res => {
              img.onload = img.onerror = () => res();
            })));
          });

          logger.info(`✅ YouTube iframe successfully replaced with thumbnail for video ${thumb.videoId}`);
          return true;
        } else {
          logger.warn(`YouTube: HTTP ${res.status} when downloading thumbnail`);
        }
      } catch (error) {
        logger.warn('YouTube: error downloading thumbnail', error?.message || error);
      }

      return false;

    } catch (e) {
      logger.warn('YouTubeRasterizer: fail', e?.message || e);
      return false;
    } finally {
      try { await element.dispose?.(); } catch {}
    }
  }
}

module.exports = YouTubeRasterizer;
