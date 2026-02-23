const express = require('express');
const rateLimit = require('express-rate-limit');
const cors = require('cors');

const pdfController = require('../controllers/pdfController');
const { validatePDFRequest, validateFilename } = require('../middleware/validation');
const { authMiddleware } = require('../middleware/auth');
const config = require('../config');

const router = express.Router();

// CORS setup
/*
router.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000'],
  credentials: true
});
*/

// Rate limiting for PDF generation
const pdfRateLimit = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.max,
  message: {
    error: 'Request limit exceeded',
    retryAfter: Math.ceil(config.rateLimit.windowMs / 60000) + ' minutes'
  },
  standardHeaders: true,
  legacyHeaders: false
});

// Main page
router.get('/', (req, res) => {
  res.json({
    message: "PDF Generator API (Node.js)",
    version: "2.0.0",
    authentication: {
      enabled: config.auth.enabled,
      type: 'api_key',
      header: config.auth.apiKey.header,
      public_endpoints: config.auth.publicPaths,
      file_security: 'Files are prefixed with API key hash for access control',
      methods: {
        post: 'API key in header',
        get: 'API key in header or query parameter (apikey)'
      }
    },
    endpoints: {
      generate_pdf: "POST /api/generate-pdf",
      list_files: "GET /api/files",
      download_file: "GET /api/download/:filename",
      delete_file: "DELETE /api/files/:filename",
      job_status: "GET /api/jobs/:jobId/status",
      queue_stats: "GET /api/queue/stats",
      health: "GET /api/health"
    },
    parameters: {
      generate_pdf: {
        url: "string (required) - URL of page to convert",
        filename: "string (optional) - Filename",
        customCSS: "string (optional) - Custom CSS for hiding elements",
        viewport: "object (optional) - Viewport settings",
        waitTime: "number (optional) - Wait time",
        pdfOptions: "object (optional) - Additional PDF options"
      }
    },
    documentation: "https://github.com/your-repo/api-docs"
  });
});

// Health check
router.get('/health', pdfController.getHealth);

// PDF generation (protected)
router.post('/generate-pdf', 
  authMiddleware,
  pdfRateLimit,
  validatePDFRequest, 
  pdfController.generatePDF
);

// File operations (protected)
router.get('/files', authMiddleware, pdfController.listFiles);
router.get('/download/:filename', authMiddleware, validateFilename, pdfController.downloadFile);
router.delete('/files/:filename', authMiddleware, validateFilename, pdfController.deleteFile);

// Queue operations (protected)
router.get('/jobs/:jobId/status', authMiddleware, pdfController.getJobStatus);
router.get('/queue/stats', authMiddleware, pdfController.getQueueStats);

module.exports = router; 