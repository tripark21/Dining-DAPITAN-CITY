const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// Lightweight zero-dependency .env loader
function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf-8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(__dirname, '.env'));

const PORT = Number.parseInt(process.env.PORT || '5173', 10);
const API_BASE_URL = (process.env.API_BASE_URL || 'http://localhost:4000/api/v1').replace(/\/+$/, '');
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function createFrontendServer() {
  return http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
    const pathname = decodeURIComponent(reqUrl.pathname);

    // Dynamic environment-driven runtime configuration
    if (pathname === '/config.js') {
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(
        `window.__DAPITAN_CONFIG__ = ${JSON.stringify({ API_BASE_URL })};\n`
      );
      return;
    }

    // Health check for frontend server
    if (pathname === '/frontend-health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ status: 'ok', api_base_url: API_BASE_URL }));
      return;
    }

    // Safe static file resolution inside PUBLIC_DIR
    const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const fullPath = path.resolve(PUBLIC_DIR, relativePath);

    if (!fullPath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    let targetFile = fullPath;
    if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
      // SPA fallback to index.html for client-side routes
      targetFile = path.join(PUBLIC_DIR, 'index.html');
    }

    const ext = path.extname(targetFile).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
    });
    fs.createReadStream(targetFile).pipe(res);
  });
}

if (require.main === module) {
  const server = createFrontendServer();
  server.listen(PORT, () => {
    console.log(`DAPITAN DINE Frontend running at http://localhost:${PORT}`);
    console.log(`Configured API_BASE_URL: ${API_BASE_URL}`);
  });
}

module.exports = { createFrontendServer };
