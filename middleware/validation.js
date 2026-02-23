const { URL } = require('url');
const config = require('../config');

const validatePDFRequest = (req, res, next) => {
  const { url, filename, customCSS } = req.body;
  const errors = [];

  // Check URL presence
  if (!url) {
    errors.push('Field "url" is required');
  } else {
    // Check URL length
    if (url.length > config.validation.maxUrlLength) {
      errors.push(`URL too long (maximum ${config.validation.maxUrlLength} characters)`);
    }

    // Check URL validity
    try {
      const parsedUrl = new URL(url);
      if (!config.validation.allowedProtocols.includes(parsedUrl.protocol)) {
        errors.push(`Only protocols allowed: ${config.validation.allowedProtocols.join(', ')}`);
      }
    } catch {
      errors.push('Invalid URL');
    }
  }

  // Check filename if specified
  if (filename) {
    if (typeof filename !== 'string') {
      errors.push('Field "filename" must be a string');
    } else if (filename.length > config.validation.maxFilenameLength) {
      errors.push(`Filename too long (maximum ${config.validation.maxFilenameLength} characters)`);
    } else if (/[<>:"/\\|?*]/.test(filename)) {
      errors.push('Filename contains invalid characters');
    }
  }

  // Check customCSS if specified
  if (customCSS !== undefined) {
    if (typeof customCSS !== 'string') {
      errors.push('Field "customCSS" must be a string');
    } else if (customCSS.length > config.validation.maxCSSLength) {
      errors.push(`CSS too long (maximum ${config.validation.maxCSSLength} characters)`);
    } else if (customCSS.length > 0) {
      // Basic check for potentially dangerous constructs in CSS
      const dangerousPatterns = [
        /<script/i,
        /javascript:/i,
        /expression\(/i,
        /url\(javascript:/i,
        /import\(/i
      ];
      
      for (const pattern of dangerousPatterns) {
        if (pattern.test(customCSS)) {
          errors.push('CSS contains invalid constructs');
          break;
        }
      }
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({
      error: 'Validation error',
      details: errors
    });
  }

  next();
};

const validateFilename = (req, res, next) => {
  const { filename } = req.params;
  
  if (!filename) {
    return res.status(400).json({ error: 'Filename not specified' });
  }

  if (!filename.endsWith('.pdf')) {
    return res.status(400).json({ error: 'Only PDF files are allowed' });
  }

  // Проверяем, что имя файла содержит хэш в начале (формат: hash_originalname.pdf)
  const hashPattern = /^[a-f0-9]{64}_/;
  if (!hashPattern.test(filename)) {
    return res.status(400).json({ error: 'Invalid filename format. File must have hash prefix.' });
  }

  if (/[<>:"/\\|?*]/.test(filename) || filename.includes('..')) {
    return res.status(400).json({ error: 'Invalid filename' });
  }

  next();
};

module.exports = {
  validatePDFRequest,
  validateFilename
}; 