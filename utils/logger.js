const config = require('../config');

class Logger {
  constructor() {
    this.isDevelopment = config.server.env === 'development';
  }

  formatMessage(level, message, ...args) {
    const timestamp = new Date().toISOString();
    const formattedArgs = args.length > 0 ? args.map(arg => 
      typeof arg === 'object' ? JSON.stringify(arg, null, 2) : arg
    ).join(' ') : '';
    
    return `[${timestamp}] ${level}: ${message} ${formattedArgs}`.trim();
  }

  info(message, ...args) {
    console.log(this.formatMessage('INFO', message, ...args));
  }

  error(message, ...args) {
    console.error(this.formatMessage('ERROR', message, ...args));
  }

  warn(message, ...args) {
    console.warn(this.formatMessage('WARN', message, ...args));
  }

  debug(message, ...args) {
    if (this.isDevelopment) {
      console.log(this.formatMessage('DEBUG', message, ...args));
    }
  }
}

module.exports = new Logger(); 