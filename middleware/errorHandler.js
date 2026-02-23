const logger = require('../utils/logger');

const errorHandler = (err, req, res, next) => {
  logger.error('Unhandled error:', {
    error: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method,
    body: req.body
  });

  // Determine error type and corresponding status
  let status = 500;
  let message = 'Internal server error';

  if (err.name === 'ValidationError') {
    status = 400;
    message = 'Data validation error';
  } else if (err.code === 'ENOENT') {
    status = 404;
    message = 'File not found';
  } else if (err.code === 'EACCES') {
    status = 403;
    message = 'No access to file';
  } else if (err.name === 'TimeoutError' || err.message.includes('timeout')) {
    status = 408;
    message = 'Page loading timeout exceeded';
  } else if (err.message.includes('net::ERR_')) {
    status = 502;
    message = 'Network error when loading page';
  } else if (err.message.includes('Protocol error')) {
    status = 500;
    message = 'Browser error during PDF generation';
  } else if (err.message.includes('Target closed')) {
    status = 500;
    message = 'Browser was closed during PDF generation';
  }

  res.status(status).json({
    error: message,
    ...(process.env.NODE_ENV === 'development' && {
      details: err.message,
      stack: err.stack
    })
  });
};

const asyncHandler = (fn) => {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

module.exports = {
  errorHandler,
  asyncHandler
}; 