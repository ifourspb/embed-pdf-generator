const path = require('path');

const config = {
  server: {
    port: process.env.PORT || 8000,
    env: process.env.NODE_ENV || 'development'
  },

  pdf: {
    puppeteer: {
      headless: true, // Try visible mode for debugging
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--disable-gpu',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--font-render-hinting=none',
        '--disable-font-subpixel-positioning',
        '--disable-lcd-text',
        '--force-color-profile=srgb',
        '--disable-web-security',
        '--disable-features=VizDisplayCompositor',
        '--disable-extensions',
        '--disable-plugins',
        '--disable-default-apps',
        '--disable-sync',
        '--disable-translate',
        '--hide-scrollbars',
        '--mute-audio',
        '--no-default-browser-check',
        '--disable-component-extensions-with-background-pages',
        '--disable-background-networking',
        '--disable-client-side-phishing-detection',
        '--disable-hang-monitor',
        '--disable-prompt-on-repost',
        '--disable-web-resources',
        '--metrics-recording-only',
        '--safebrowsing-disable-auto-update',
        '--enable-automation',
        '--password-store=basic',
        '--use-mock-keychain',
        '--force-device-scale-factor=1',
        '--high-dpi-support=1',
        '--force-prefers-reduced-motion=no-preference',
        '--window-size=1920,1080',
        '--start-maximized'
      ],
      timeout: 60000
    },
    viewport: {
      width: 1920,
      height: 1080,
      deviceScaleFactor: 1,
      isMobile: false,
      hasTouch: false,
      isLandscape: false
    },
    options: {
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
      margin: {
        top: '20px',
        right: '20px',
        bottom: '20px',
        left: '20px'
      }
    }
  },

  validation: {
    maxUrlLength: 2048,
    allowedProtocols: ['http:', 'https:'],
    maxFilenameLength: 1000,
    maxCSSLength: 100000 // Maximum CSS length in characters
  },

  rateLimit: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5000 // maximum requests per window
  },

  rasterizers: {
    texts: {
      telegram: {
        linkText: 'Открыть пост в Telegram: {channel}/{post}',
        altText: 'Telegram пост из канала {channel}'
      },
      youtube: {
        linkText: 'YouTube Video: {videoId}',
        altText: 'YouTube video: {videoId}',
        titleText: 'YouTube video: {videoId}'
      },
      flourish: {
        altText: 'Flourish {type}: {id}'
      }
    }
  },

  auth: {
    enabled: process.env.AUTH_ENABLED === 'true' || false,
    apiKey: {
      header: process.env.API_KEY_HEADER || 'X-API-Key',
      value: process.env.API_KEY_VALUE || null
    },
    // Список путей, которые не требуют авторизации
    publicPaths: [
      '/api/health'
    ]
  },

  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: process.env.REDIS_PORT || 6379,
    password: process.env.REDIS_PASSWORD || undefined,
    db: process.env.REDIS_DB || 0
  },

  queue: {
    enabled: process.env.QUEUE_ENABLED === 'true' || true,
    concurrency: parseInt(process.env.QUEUE_CONCURRENCY) || 2,
    maxJobs: parseInt(process.env.QUEUE_MAX_JOBS) || 100
  },

  storage: {
    outputDir: './generated_pdfs',
    allowedExt: ['.pdf']
  }
};

module.exports = config;
