const https = require('https');
const http = require('http');

const pdfTest = () => {
  const data = JSON.stringify({
    url: 'https://example.com',
    filename: 'example.com',
    customCSS: `
      div.popup {
          display: none !important;
          visibility: hidden !important;
        }
    `
  });

  // Authentication configuration
  const authConfig = {
    apiKey: 'key',
    apiKeyHeader: 'apikey'
  };

  makeRequest(data, 'Create PDF', authConfig);
};

function makeRequest(data, testName, authConfig) {
  console.log(`\n🧪 Test: ${testName}`);
  
  // Настройка сервера - раскомментируйте нужный вариант
  const serverConfig = {
    // Локальный сервер (HTTP)
    local: {
      hostname: '127.0.0.1',
      port: 8000
    },
    // Удаленный сервер (HTTPS)
    remote: {
      hostname: 'domain.com',
      port: 443
    }
  };
  
  // Выбираем конфигурацию сервера
  const useLocal = true; // Измените на false для удаленного сервера
  const selectedConfig = useLocal ? serverConfig.local : serverConfig.remote;
  
  const options = {
    hostname: selectedConfig.hostname,
    port: selectedConfig.port,
    path: '/api/generate-pdf',
    method: 'POST',
    timeout: 120000, // 2 minutes timeout
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': data.length
    }
  };

  // Add authorization header if configured
  if (authConfig && authConfig.apiKey && authConfig.apiKeyHeader) {
    options.headers[authConfig.apiKeyHeader] = authConfig.apiKey;
    console.log(`🔐 Authorization: ${authConfig.apiKeyHeader}: ${authConfig.apiKey.substring(0, 8)}...`);
  }

  // Автоматически выбираем HTTP или HTTPS модуль в зависимости от хоста и порта
  const isLocalhost = options.hostname === '127.0.0.1' || options.hostname === 'localhost';
  const isHttpsPort = options.port === 443;
  const useHttps = !isLocalhost || isHttpsPort;
  const requestModule = useHttps ? https : http;
  
  console.log(`🌐 Using ${useHttps ? 'HTTPS' : 'HTTP'} for ${options.hostname}:${options.port}`);

  const req = requestModule.request(options, res => {
    console.log(`📥 Status: ${res.statusCode}`);
    let responseBody = '';

    res.on('data', chunk => {
      responseBody += chunk;
    });

    res.on('end', () => {
      try {
        const json = JSON.parse(responseBody);
        console.log('✅ Server response:');
        console.log(json);
        
      } catch (e) {
        console.error('❌ Response parsing error:', e);
        console.log(responseBody);
      }
    });
  });

  req.on('error', error => {
    console.error('❌ Request error:', error);
  });

  req.on('timeout', () => {
    console.error('❌ Request timeout (2 minutes)');
    req.destroy();
  });

  req.write(data);
  req.end();
}

// Run tests
console.log('🚀 PDF Testing\n');

// Delay between tests
setTimeout(pdfTest, 2000);
