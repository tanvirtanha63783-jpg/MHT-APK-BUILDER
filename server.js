// Entry point: loads settings, sets up security, serves the frontend and the API.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const config = require('./config');
const prisma = require('./prisma');
const { AppError } = require('./errors');
const authRoutes = require('./auth.routes');
const projectRoutes = require('./project.routes');
const assetRoutes = require('./asset.routes');
const buildRoutes = require('./build.routes');

for (const dir of [config.UPLOADS_DIR, config.APKS_DIR, config.GRADLE_CACHE_DIR, config.BUILD_TMP_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // Render and Docker put a proxy in front of the app

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: null,
      },
    },
  })
);

// Only the origins listed in CORS_ORIGINS may call the API from another website.
// The bundled frontend is same-origin and needs no CORS at all.
app.use(cors({ origin: config.CORS_ORIGINS.length ? config.CORS_ORIGINS : false }));

app.use(express.json({ limit: '1mb' }));

// Frontend files: ONLY these exact files are public. Server code, .env and other files are never served.
const FRONTEND_FILES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/theme.css': 'theme.css',
  '/api.js': 'api.js',
  '/app.js': 'app.js',
  '/xmlParser.js': 'xmlParser.js',
  '/editor.js': 'editor.js',
};
for (const [urlPath, fileName] of Object.entries(FRONTEND_FILES)) {
  app.get(urlPath, (req, res) => {
    res.sendFile(path.join(config.FRONTEND_DIR, fileName), { maxAge: '1h' }, (err) => {
      if (err && !res.headersSent) res.status(404).end();
    });
  });
}

// Health check for Render / Docker
app.get('/health', async (req, res) => {
  let database = 'ok';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = 'down';
  }
  res.status(database === 'ok' ? 200 : 503).json({ status: 'ok', database, uptime: Math.round(process.uptime()) });
});

app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api', assetRoutes);
app.use('/api', buildRoutes);

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

// Central error handler: turns every error into a clean JSON message
app.use((err, req, res, next) => {
  if (res.headersSent) {
    res.end();
    return;
  }
  let status = 500;
  let message = 'Something went wrong on the server. Please try again.';
  let details;

  if (err instanceof AppError) {
    status = err.status;
    message = err.message;
    details = err.details;
  } else if (err.name === 'MulterError') {
    // Upload problems (file too large, wrong field, etc.)
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    message = err.code === 'LIMIT_FILE_SIZE'
      ? `File is too large. Maximum size is ${config.MAX_UPLOAD_MB} MB.`
      : 'Upload failed. Please try again.';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'The request contains invalid JSON.';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    message = 'The request is too large.';
  }

  if (status === 500) console.error('[server error]', err);
  res.status(status).json({ error: message, ...(details ? { details } : {}) });
});

const server = app.listen(config.PORT, config.HOST, () => {
  console.log(`MHT APK BUILDER PRO is running on http://${config.HOST}:${config.PORT} (${config.NODE_ENV})`);
});

function shutdown(signal) {
  console.log(`${signal} received. Shutting down...`);
  server.close(async () => {
    await prisma.$disconnect().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
