// Checks the login token on every protected request.
const jwt = require('jsonwebtoken');
const config = require('./config');
const { AppError } = require('./errors');

function getToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  // Browsers cannot send headers for <img>, <audio> and icon links,
  // so GET requests may pass the token as ?token=
  if (req.method === 'GET' && typeof req.query.token === 'string') return req.query.token;
  return null;
}

function requireAuth(req, res, next) {
  const token = getToken(req);
  if (!token) return next(new AppError(401, 'Please log in to continue.'));
  try {
    const payload = jwt.verify(token, config.JWT_SECRET);
    if (!payload || !payload.sub) throw new Error('Invalid token payload');
    req.user = { id: payload.sub, email: payload.email };
    return next();
  } catch {
    return next(new AppError(401, 'Your session has expired. Please log in again.'));
  }
}

module.exports = { requireAuth };
