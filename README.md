# embed-pdf-generator

A Node.js PDF generation service that converts web pages with complex embedded content into PDF documents. Built to solve the challenge of generating PDFs from large pages containing Flourish charts, YouTube videos, Telegram posts, iframes, Facebook, and Instagram embeds.

## Table of Contents

- [Problem Statement](#problem-statement)
- [Solution](#solution)
- [Project Structure](#project-structure)
- [Key Features](#key-features)
- [Architecture](#architecture)
- [Configuration](#configuration)
- [Usage](#usage)
- [API Endpoints](#api-endpoints)
- [Request Blocking](#request-blocking)
- [Log Interpretation](#log-interpretation)
- [Queue Management](#queue-management)
- [Troubleshooting](#troubleshooting)
- [Dependencies](#dependencies)
- [License](#license)

---

## Problem Statement

- **Challenge**: Large pages contain numerous embedded elements (Flourish, YouTube, Telegram, iframes, Facebook, Instagram)
- **Issue**: These embeds load very slowly, sometimes lazily (only when the user scrolls to them)
- **Previous Solution**: Generating PDFs directly from the CMS or browser didn't work due to slow/lazy loading of embedded content
- **Infrastructure Constraint**: Running on free Cloudflare infrastructure with timeout limitations

## Solution

A dedicated Node.js service that:
- Receives PDF generation requests via API
- Uses Puppeteer to render pages with all embedded content fully loaded
- Implements a queue system with workers to handle long-running PDF generation tasks
- Works around Cloudflare timeout limitations by processing jobs asynchronously

---

## Project Structure

```
embed-pdf-generator/
├── app.js                 # Express app configuration and middleware setup
├── server.js              # Main server entry point
├── worker.js              # Separate worker process for queue processing
├── package.json           # Dependencies and scripts
├── Dockerfile             # Container configuration
├── docker-compose.yml     # Production Docker Compose setup
├── docker-compose-local.yml  # Local development setup
│
├── config/                # Configuration files
│   └── index.js           # Centralized configuration (server, PDF, auth, queue, etc.)
│
├── controllers/           # Request handlers
│   └── pdfController.js   # PDF generation, file management, job status endpoints
│
├── routes/                # API route definitions
│   └── index.js           # Express routes with authentication and rate limiting
│
├── middleware/            # Express middleware
│   ├── auth.js            # API key authentication
│   ├── errorHandler.js    # Error handling and async wrapper
│   └── validation.js      # Request validation
│
├── services/              # Core business logic
│   ├── pdfRenderService.js    # Main PDF generation using Puppeteer
│   ├── poolService.js         # Browser/page pool management
│   ├── queueService.js        # Bull queue integration with Redis
│   ├── fileService.js         # File operations and management
│   └── rasterizers/           # Embedded content rasterization
│       ├── rasterizerManager.js  # Orchestrates all rasterizers
│       ├── baseRasterizer.js     # Base class for rasterizers
│       ├── flourishRasterizer.js # Flourish chart handling
│       ├── youtubeRasterizer.js  # YouTube video handling
│       ├── telegramRasterizer.js # Telegram post handling
│       ├── iframeRasterizer.js   # Generic iframe handling
│       ├── customRasterizer.js   # Custom embed handling
│       ├── owlRasterizer.js      # OWL carousel handling
│       ├── textUtils.js          # Text utilities
│       └── index.js              # Rasterizer exports
│
├── utils/                 # Utility functions
│   ├── logger.js          # Logging utility
│   └── hashUtils.js       # File access control hashing
│
├── generated_pdfs/        # Output directory for generated PDFs
│
└── tests/                 # Test files
    ├── test-api.js
    └── test-auth.js
```

---

## Key Features

### 1. Queue-Based Processing
- Uses Bull queue with Redis for job management
- Separate worker process (`worker.js`) handles PDF generation
- Prevents timeout issues on Cloudflare by processing jobs asynchronously
- Supports job status tracking and queue statistics
- **Job Retention**: Completed jobs are kept for 1 hour or until 100 newer jobs complete (whichever comes first); failed jobs are kept for 2 hours or until 50 newer failures

### 2. Browser Pool Management
- Maintains a pool of Puppeteer browser pages for efficiency
- Reuses pages to reduce overhead
- Handles concurrent requests with configurable limits
- Pages are cleaned between jobs to prevent state contamination

### 3. Embedded Content Handling
- **Rasterization System**: Converts embedded content (Flourish, YouTube, Telegram, etc.) into static images
- **Lazy Loading Support**: Auto-scrolls pages to trigger lazy-loaded content
- **Custom CSS**: Supports custom CSS injection to hide unwanted elements
- **Extensible**: New embed types can be added by creating a class that extends `baseRasterizer.js` and registering it in `rasterizerManager.js` — no changes needed elsewhere

### 4. Security & Access Control
- API key authentication
- File access control using API key hashing
- Rate limiting to prevent abuse

### 5. PDF Generation Features
- Waits for embedded content to fully load
- Auto-scrolls to trigger lazy-loaded elements
- Applies print-optimized CSS
- Configurable viewport, margins, and format options
- Maintains selectable text in generated PDFs

---

## Architecture

### Request Flow

1. **Client** → POST `/api/generate-pdf` with URL and options
2. **API Server** → Validates request, authenticates, adds job to queue
3. **Queue** → Stores job in Redis
4. **Worker Process** → Picks up job, generates PDF using Puppeteer
5. **Result** → PDF saved to disk, job status updated
6. **Client** → Polls `/api/jobs/:jobId/status` or downloads via `/api/download/:filename`

### Components

- **API Server** (`server.js`): Handles HTTP requests, manages queue, serves files
- **Worker** (`worker.js`): Dedicated process for processing queue jobs
- **Queue Service**: Bull queue with Redis backend
- **PDF Render Service**: Puppeteer-based PDF generation with embed rasterization
- **Pool Service**: Manages browser instance and page pool

---

## Configuration

Key configuration options (via environment variables or `config/index.js`):

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `8000` | Server port |
| `QUEUE_ENABLED` | `true` | Enable/disable queue |
| `REDIS_HOST` | `localhost` | Redis hostname |
| `REDIS_PORT` | `6379` | Redis port |
| `AUTH_ENABLED` | `true` | Enable API key authentication |
| `API_KEY_VALUE` | — | API key for authentication |
| `QUEUE_CONCURRENCY` | `2` | Number of concurrent PDF jobs |

---

## Usage

### Start API Server

```bash
npm start
# or
npm run dev  # development mode with nodemon
```

### Start Worker

```bash
npm run worker
# or
npm run dev:worker  # development mode
```

### Docker

```bash
docker-compose up
```

---

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/generate-pdf` | Generate PDF from URL |
| `GET` | `/api/jobs/:jobId/status` | Check job status |
| `GET` | `/api/queue/stats` | Queue statistics |
| `GET` | `/api/files` | List generated files |
| `GET` | `/api/download/:filename` | Download PDF |
| `DELETE` | `/api/files/:filename` | Delete PDF |
| `GET` | `/api/health` | Health check |

---

## Request Blocking

To improve performance and reduce timeout issues, certain domains are automatically blocked during PDF generation. These domains serve tracking scripts, analytics, advertisements, and widgets that don't contribute to the PDF content.

### Why Block?

- Significantly slow down page rendering (often 10–60+ seconds)
- Not necessary for PDF content
- Can cause timeouts and generation failures

### Blocked Categories

**Analytics & Tracking**
- `google-analytics.com`, `analytics.google.com`, `googletagmanager.com`, `googletagservices.com`
- `hotjar.com`, `mouseflow.com`, `crazyegg.com`, `mixpanel.com`, `segment.com`, `amplitude.com`
- `heap.io`, `fullstory.com`, `logrocket.com`, `quantserve.com`, `scorecardresearch.com`

**Advertising Networks**
- `googlesyndication.com`, `adservice.google.com`, `doubleclick.net`, `adnxs.com`
- `advertising.com`, `pubmatic.com`, `rubiconproject.com`, `criteo.com`, `outbrain.com`, `taboola.com`

**Social Media Widgets**
- `connect.facebook.net`, `platform.twitter.com`, `platform.linkedin.com`, `platform.instagram.com`

**Chat & Support Widgets**
- `intercom.io`, `crisp.chat`, `livechatinc.com`, `zendesk.com`, `tawk.to`, `drift.com`, `olark.com`

**Error Tracking**
- `newrelic.com`, `sentry.io`, `bugsnag.com`, `rollbar.com`

### How Blocking Works

```javascript
await page.setRequestInterception(true);

page.on('request', (request) => {
  if (shouldBlockRequest(request.url())) {
    request.abort();
  } else {
    request.continue();
  }
});
```

Blocking uses substring matching (case-insensitive) and happens before the request is sent, saving both time and bandwidth.

### Modifying the Blocklist

The blocklist is defined in `services/pdfRenderService.js`:

```javascript
static BLOCKED_DOMAINS = [
  'google-analytics.com',
  'analytics.google.com',
  // ... add more domains here
];
```

After editing, rebuild the containers: `docker-compose build`

> **Note**: Content-critical domains (e.g. `airtable.com` for embedded tables) are **not** blocked.

---

## Log Interpretation

### Success Indicators

```
✅ Request interception enabled with blocking
✅ [17s] Page loaded
✅ [18s] DOM ready
✅ PDF ready: /app/generated_pdfs/example.pdf (total time: 90s)
🚫 Blocked 5 tracking/analytics requests: { "www.googletagmanager.com": 5 }
✅ PDF generation completed successfully
```

### Blocked Requests (Expected Behavior)

```
🚫 Blocked 5 tracking/analytics requests: {
  "www.googletagmanager.com": 5
}
```

This is **not an error** — it confirms that unwanted scripts were prevented from loading.

### Actual Errors

```
❌ PDF printing error after 61s: { error: "Timeout: goto (61000ms / 60000ms)" }
❌ Request failed { url: "https://example.com/image.png", errorText: "net::ERR_CONNECTION_REFUSED" }
```

### Log Levels

| Level | Indicator | Meaning |
|-------|-----------|---------|
| INFO | 🟢 | Normal operations, progress updates |
| WARN | 🟡 | Slow requests, blocked tracking (expected) |
| ERROR | 🔴 | Actual failures preventing PDF generation |

### Debugging Failed Generations

When a PDF fails, check for:
1. **Timeout errors** — consider increasing `timeoutMs`
2. **Inflight requests** — shows which resources were hanging at failure time
3. **Request failed** (non-blocked) — real network errors
4. **pageerror** — JavaScript errors on the page

Example timeout log with diagnostics:
```
❌ PDF printing error after 61s: {
  "error": "Timeout: goto (61000ms / 60000ms)",
  "url": "https://example.com/page"
}
⏳ Inflight at failure: [
  { "url": "https://slow-server.com/image.png", "elapsedMs": 59000 }
]
```

---

## Queue Management

### Clear the Queue

**Via script (recommended):**

```bash
# Clear waiting, delayed, and failed jobs (safe)
node scripts/clearQueue.js

# Clear everything except active jobs
node scripts/clearQueue.js --all

# Clear everything including active jobs (interrupts current generation)
node scripts/clearQueue.js --all --active
```

**Via Docker:**

```bash
docker exec -it pdf-worker node scripts/clearQueue.js
# or
docker exec -it pdf-generator node scripts/clearQueue.js
```

**Via Redis CLI:**

```bash
docker exec -it pdf-redis redis-cli

# View queue keys
KEYS bull:PDF*

# Delete all queue keys
redis-cli --scan --pattern "bull:PDF Generation:*" | xargs redis-cli DEL

# Nuclear option — clears entire Redis DB
redis-cli FLUSHDB
```

### Job Status Reference

| Status | Description | Safe to delete? |
|--------|-------------|-----------------|
| `waiting` | Queued, not yet started | Yes |
| `delayed` | Scheduled for later | Yes |
| `active` | Currently processing | Caution — interrupts generation |
| `completed` | Finished successfully | Yes |
| `failed` | Errored out | Yes |

### Automatic Cleanup

Configure in `queueService.js`:

```javascript
defaultJobOptions: {
  removeOnComplete: 10,  // Keep only last 10 successful jobs
  removeOnFail: 5,       // Keep only last 5 failed jobs
  attempts: 3,
}
```

Or add periodic cleanup in `worker.js` or `app.js`:

```javascript
setInterval(async () => {
  await queueService.pdfQueue.clean(24 * 3600 * 1000, 'completed');
  await queueService.pdfQueue.clean(7 * 24 * 3600 * 1000, 'failed');
}, 3600000); // Every hour
```

### Pre-Deploy Cleanup

```bash
# Stop worker
docker-compose stop pdf-worker

# Clear queue
docker exec -it pdf-generator node scripts/clearQueue.js --all

# Redeploy
docker-compose up -d --build pdf-worker
```

---

## Troubleshooting

### Pool Wait Timeouts

**Symptom:**

```
[13:23:47] INFO: 🎯 Starting PDF generation...
[13:26:47] INFO: ▶️ [180s] Opening URL...  ← 3 minutes later!
```

**Cause:** All browser pages in the pool are busy. New jobs wait until a page is released. The pool timeout is separate from the page navigation timeout.

**Expected log when working correctly:**

```
⏳ Waiting for available page from pool (timeout: 30000ms)...
✅ [0s] Page acquired from pool
▶️ [0s] Opening URL...
```

**Timeout reference:**

| Timeout | Default | Purpose |
|---------|---------|---------|
| `poolTimeoutMs` | 30s | Wait for a free page from the pool |
| `timeoutMs` | 45–300s | Page navigation and content loading |
| `maxScrollMs` | 15–20s | Auto-scroll for lazy content |
| `waitExtraMs` | 2–10s | Wait for embeds/widgets after load |

**Solutions:**
- Increase `maxPages` in `poolService.js` if you have available RAM (each page ~100–200 MB)
- Add more worker containers for higher throughput
- Reduce `QUEUE_CONCURRENCY` to match available resources

### Page Pool State Contamination (3-Minute Delay)

**Symptom:**

```
[16:20:44] INFO: ✅ Page acquired from pool [0s]
[16:23:44] INFO: ✅ Request interception enabled [180s]  ← 3 minutes later!
```

**Root Cause:** Pages were returned to the pool without cleaning. A reused page with active request interception causes `setRequestInterception(true)` to hang on the next job.

**Fix:** Pages are cleaned before being returned to the pool:

```javascript
async cleanPage(page) {
  // Remove all event listeners
  page.removeAllListeners('request');
  page.removeAllListeners('response');
  page.removeAllListeners('requestfinished');
  page.removeAllListeners('requestfailed');
  page.removeAllListeners('console');
  page.removeAllListeners('pageerror');
  page.removeAllListeners('error');
  page.removeAllListeners('close');

  // Disable request interception
  await page.setRequestInterception(false);

  // Navigate to blank to clear all state
  await page.goto('about:blank', { waitUntil: 'domcontentloaded', timeout: 5000 });
}
```

**After fix:**
```
Job N completes → cleanPage() → releases clean page
Job N+1 starts → gets clean page [0s]
Job N+1 → setRequestInterception() [0s] ✅
```

**Monitoring cleanup:**
```
🧹 Page cleaned successfully
🔄 Page returned to pool (2/5 available)
```

### "Timeout waiting for a free page from pool"

All pages have been busy for 30+ seconds. Solutions:
- Increase the pool timeout if the load is legitimately high
- Check for stuck/hanging jobs
- Restart the worker to clear stuck pages: `docker-compose restart pdf-worker`

### Redis Connection Refused

```bash
# Verify Redis is running
docker ps | grep redis

# Test connectivity
docker exec -it pdf-redis redis-cli PING

# Check Redis logs
docker logs pdf-redis
```

---

## Dependencies

| Package | Purpose |
|---------|---------|
| `express` | Web framework |
| `puppeteer` | Headless Chrome for PDF generation |
| `bull` | Queue management |
| `redis` | Queue backend |
| `sharp` | Image processing for rasterization |
| `helmet` | Security headers |
| `express-rate-limit` | Rate limiting |
| `uuid` | Unique identifiers |
| `cors` | Cross-origin resource sharing |

---

## License

ISC
