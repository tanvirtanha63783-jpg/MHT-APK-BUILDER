// All settings come from environment variables. Nothing secret is written in code.
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProduction = NODE_ENV === 'production';

let jwtSecret = process.env.JWT_SECRET || '';
if (jwtSecret.length < 32) {
  if (isProduction) {
    throw new Error('JWT_SECRET must be set to a random string of at least 32 characters in production.');
  }
  console.warn('[config] JWT_SECRET is missing or too short. Using a temporary random secret (dev only).');
  jwtSecret = crypto.randomBytes(32).toString('hex');
}

// Everything lives in one flat folder now, so "storage" sits right next to this file.
const storageDir = process.env.STORAGE_DIR || path.join(__dirname, 'storage');

module.exports = {
  NODE_ENV,
  isProduction,
  PORT: Number(process.env.PORT) || 4000,
  HOST: '0.0.0.0', // must listen on all interfaces for Render / Docker
  FRONTEND_DIR: process.env.FRONTEND_DIR || __dirname,

  JWT_SECRET: jwtSecret,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '30d',

  CORS_ORIGINS: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),

  STORAGE_DIR: storageDir,
  UPLOADS_DIR: path.join(storageDir, 'uploads'),
  APKS_DIR: path.join(storageDir, 'apks'),
  GRADLE_CACHE_DIR: process.env.GRADLE_USER_HOME || path.join(storageDir, 'gradle-cache'),
  BUILD_TMP_DIR: process.env.BUILD_TMP_DIR || path.join(os.tmpdir(), 'mht-builds'),

  GRADLE_BIN: process.env.GRADLE_BIN || 'gradle',
  BUILD_TIMEOUT_MS: Number(process.env.BUILD_TIMEOUT_MS) || 10 * 60 * 1000,
  MAX_CONCURRENT_BUILDS: Math.max(1, Number(process.env.MAX_CONCURRENT_BUILDS) || 1),

  MAX_UPLOAD_MB: Number(process.env.MAX_UPLOAD_MB) || 15,
  MAX_PROJECTS_PER_USER: Number(process.env.MAX_PROJECTS_PER_USER) || 20,

  // Reset codes are printed to the server log only outside production.
  LOG_RESET_CODES: !isProduction,
};
