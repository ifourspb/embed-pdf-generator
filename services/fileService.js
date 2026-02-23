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
      logger.info(`📁 Создана директория: ${outputDir}`);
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
    
    // Если есть API ключ, добавляем хэш в начало имени файла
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
      logger.error(`Ошибка получения статистики файла ${filepath}:`, error);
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
            
            // Извлекаем оригинальное имя файла
            const originalFilename = extractOriginalFilename(file);
            
            return {
              filename: file, // Полное имя с хэшем
              original_filename: originalFilename, // Оригинальное имя без хэша
              size_bytes: stats.size,
              created: stats.ctime.toISOString(),
              modified: stats.mtime.toISOString(),
              download_url: `/api/download/${file}`
            };
          })
      );

      return fileDetails.sort((a, b) => new Date(b.created) - new Date(a.created));
    } catch (error) {
      logger.error('Ошибка получения списка файлов:', error);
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
        // Пропускаем директории и не-PDF файлы
        if (!file.endsWith('.pdf')) {
          continue;
        }
        
        const filepath = this.getFilePath(file, outputDir);
        
        try {
          const stats = await this.getFileStats(filepath);
          
          // Проверяем время создания файла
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