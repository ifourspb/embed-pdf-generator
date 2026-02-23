const pdfRenderService = require('../services/pdfRenderService');
const fileService = require('../services/fileService');
const queueService = require('../services/queueService');
const logger = require('../utils/logger');
const { asyncHandler } = require('../middleware/errorHandler');
const config = require('../config'); // Added missing import for config
const fs = require('fs/promises'); // Added missing import for fs
const path = require('path');
const { hasFileAccess } = require('../utils/hashUtils');
const { getApiKeyFromRequest } = require('../middleware/auth');

// Define path to directory for saving PDFs (relative to working directory)
const OUTPUT_DIR = path.resolve(config.storage.outputDir);
const ALLOWED_EXT = new Set(config.storage.allowedExt);


const generatePDF = asyncHandler(async (req, res) => {
  const { url, filename, viewport, waitTime, pdfOptions: requestPdfOptions, takeScreenshot, useAlternativeMethod, useScreenshotConversion, customCSS } = req.body;

  // Ensure directory exists
  await fileService.ensureDirectoryExists(OUTPUT_DIR);

  const apiKey = getApiKeyFromRequest(req);

  // Общие настройки PDF для обеих режимов
  const pdfOptions = {
    viewport: { width: 1280, height: 900, deviceScaleFactor: 1 },
    waitExtraMs: 2000,
    maxScrollMs: 20000,
    emulateMedia: 'screen',
    margins: { top: '10mm', right: '10mm', bottom: '12mm', left: '10mm' },
    maxContentWidth: 1024,
    scale: 1,
    format: 'A4',
    timeoutMs: 300000,
    customCSS: customCSS
  };

  // Если очередь включена, добавляем задачу в очередь
  if (config.queue.enabled) {
    try {
      const jobData = {
        url,
        filename,
        apiKey,
        options: {
          outputDir: OUTPUT_DIR,
          pdfOptions
        }
      };

      const job = await queueService.addPDFJob(jobData);

      logger.info(`📝 PDF job queued: ${job.id} for ${url}`);

      return res.json({
        message: 'PDF generation queued',
        job_id: job.id,
        status: 'queued',
        estimated_time: '30-60 seconds',
        check_status_url: `/api/jobs/${job.id}/status`
      });
    } catch (error) {
      logger.warn('⚠️ Queue service failed, falling back to synchronous generation:', error.message);
      // Fallback to synchronous generation
    }
  }

  // Синхронная генерация (если очередь отключена)
  logger.info(`🟡 Request - PDF generation: ${url}`);

  const result = await pdfRenderService.generatePDFUnified({
    url,
    filename,
    apiKey,
    outputDir: OUTPUT_DIR,
    pdfOptions,
    isWorker: false
  });

  res.json({
    message: 'PDF successfully generated',
    filename: result.filename,
    download_url: result.downloadUrl,
    generation_time_ms: result.duration,
    page_info: result.pageInfo,
    method: result.method
  });
});

const downloadFile = asyncHandler(async (req, res) => {
  const { filename } = req.params;
  const basename = path.basename(filename);
  const realpath = fileService.getFilePath(filename, OUTPUT_DIR);
  const check = checkFile(basename);
  if (!check) {
    return res.status(400).json({ error: 'Cannot download files of this type' });
  }

  // Check access to file by API key hash
  if (!hasFileAccess(filename, getApiKeyFromRequest(req))) {
    return res.status(403).json({ error: 'Access denied to this file' });
  }

  if (!(await fileService.fileExists(realpath))) {
    return res.status(404).json({ error: 'File not found' });
  }

  logger.info(`📥 Downloading file: ${filename}`);
  res.download(realpath);
});

const listFiles = asyncHandler(async (req, res) => {
  const files = await fileService.listFiles(OUTPUT_DIR, getApiKeyFromRequest(req));

  res.json({
    files,
    total_count: files.length
  });
});

const deleteFile = asyncHandler(async (req, res) => {
  const { filename } = req.params;
  const basename = path.basename(filename);
  const realpath = fileService.getFilePath(filename, OUTPUT_DIR);

  const check = checkFile(basename);
  if (!check) {
    return res.status(400).json({ error: 'Cannot delete files of this type' });
  }

  // Check access to file by API key hash
  if (!hasFileAccess(filename, getApiKeyFromRequest(req))) {
    return res.status(403).json({ error: 'Access denied to this file' });
  }

  // Check if file exists
  if (!(await fileService.fileExists(realpath))) {
    return res.status(404).json({ error: 'File not found' });
  }

  // Delete file
  await fileService.deleteFile(filename, OUTPUT_DIR);

  await fileService.deleteOldFiles(OUTPUT_DIR);

  res.json({
    message: 'File successfully deleted',
    filename
  });
});

const checkFile = (basename) => {
  const ext = path.extname(basename).toLowerCase();

  if (!ALLOWED_EXT.has(ext)) {
    return false;
  }
  return true;
};

const getJobStatus = asyncHandler(async (req, res) => {
  const { jobId } = req.params;

  if (!config.queue.enabled) {
    return res.status(400).json({ error: 'Queue is not enabled' });
  }

  const jobStatus = await queueService.getJobStatus(jobId);

  if (!jobStatus) {
    return res.status(404).json({ 
      error: 'Job not found',
      message: 'Job may have been completed and removed from queue. Completed jobs are kept for 1 hour or until 100 newer jobs are processed.',
      suggestion: 'If the PDF was generated successfully, check the files list endpoint: GET /api/files'
    });
  }

  res.json(jobStatus);
});

const getQueueStats = asyncHandler(async (req, res) => {
  if (!config.queue.enabled) {
    return res.status(400).json({ error: 'Queue is not enabled' });
  }

  const stats = await queueService.getQueueStats();
  res.json(stats);
});

const getHealth = (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    queue_enabled: config.queue.enabled
  });
};

module.exports = {
  generatePDF,
  downloadFile,
  listFiles,
  deleteFile,
  getJobStatus,
  getQueueStats,
  getHealth
};
