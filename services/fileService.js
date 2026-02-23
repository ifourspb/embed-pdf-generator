const fs = require('fs').promises;
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const logger = require('../utils/logger');
const { createHashedFilename, extractOriginalFilename } = require('../utils/hashUtils');

class FileService {
  async ensureDirectoryExists(outputDir) {
    try {
      await fs.access(outputDir);
    } catch {
      await fs.mkdir(outputDir, { recursive: true });
      logger.info(`📁 Directory created: ${outputDir}`);
    }
  }

  generateFilename(customFilename, apiKey) {
    let baseFilename;
    
    if (customFilename) {
      const sanitized = this.sanitizeFilename(customFilename);
      baseFilename = sanitized.endsWith('.pdf') ? sanitized : `${sanitized}.pdf`;
    } else {
      baseFilename = `page_${Date.now()}_${uuidv4().slice(0, 8)}.pdf`;
    }
    
    // Prefix filename with API key hash if key is present
    return createHashedFilename(baseFilename, apiKey);
  }

  sanitizeFilename(filename) {
    // Remove dangerous characters
    return filename
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, '_')
      .substring(0, 100); // maxFilenameLength
  }

  getFilePath(filename, outputDir) {
    return path.join(outputDir, filename);
  }

  async fileExists(filepath) {
    try {
      await fs.access(filepath);
      return true;
    } catch {
      return false;
    }
  }

  async getFileStats(filepath) {
    try {
      return await fs.stat(filepath);
    } catch (error) {
      logger.error(`Error getting file stats for ${filepath}:`, error);
      throw error;
    }
  }

  async listFiles(outputDir, userApiKey = null) {
    try {
      const files = await fs.readdir(outputDir);
      
      const fileDetails = await Promise.all(
        files
          .filter(file => file.endsWith('.pdf'))
          .map(async file => {
            const filepath = this.getFilePath(file, outputDir);
            const stats = await this.getFileStats(filepath);
            
            // Extract original filename
            const originalFilename = extractOriginalFilename(file);
            
            return {
              filename: file, // Full name with hash prefix
              original_filename: originalFilename, // Original name without hash prefix
              size_bytes: stats.size,
              created: stats.ctime.toISOString(),
              modified: stats.mtime.toISOString(),
              download_url: `/api/download/${file}`
            };
          })
      );

      return fileDetails.sort((a, b) => new Date(b.created) - new Date(a.created));
    } catch (error) {
      logger.error('Error listing files:', error);
      throw error;
    }
  }

  async deleteFile(filename, outputDir) {
    const filepath = this.getFilePath(filename, outputDir);
    
    if (!(await this.fileExists(filepath))) {
      throw new Error('File not found');
    }
    
    await fs.unlink(filepath);
    logger.info(`🗑️ File deleted: ${filepath}`);
  }

  async deleteOldFiles(outputDir, daysOld = 7) {
    try {
      const files = await fs.readdir(outputDir);
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - daysOld);
      
      let deletedCount = 0;
      let errorCount = 0;
      
      for (const file of files) {
        // Skip directories and non-PDF files
        if (!file.endsWith('.pdf')) {
          continue;
        }
        
        const filepath = this.getFilePath(file, outputDir);
        
        try {
          const stats = await this.getFileStats(filepath);
          
          // Check file creation time
          if (stats.ctime < cutoffDate) {
            await fs.unlink(filepath);
            deletedCount++;
            logger.info(`🗑️ Deleted old file (${Math.floor((Date.now() - stats.ctime.getTime()) / (1000 * 60 * 60 * 24))} days): ${file}`);
          }
        } catch (error) {
          errorCount++;
          logger.error(`Error deleting file ${file}:`, error);
        }
      }
      
      logger.info(`🧹 Cleanup completed. Deleted files: ${deletedCount}, errors: ${errorCount}`);
      return { deletedCount, errorCount };
    } catch (error) {
      logger.error('Error cleaning up old files:', error);
      throw error;
    }
  }
}

module.exports = new FileService(); 