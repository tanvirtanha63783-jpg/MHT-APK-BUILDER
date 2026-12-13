// HTTP layer for accounts. The real logic is in account.js.
const express = require('express');
const rateLimit = require('express-rate-limit');
const account = require('./account');
const { requireAuth } = require('./auth.middleware');

const router = express.Router();

// Slows down password guessing
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});

router.post('/register', authLimiter, async (req, res) => {
  const result = await account.register(req.body || {});
  res.status(201).json(result);
});

router.post('/login', authLimiter, async (req, res) => {
  const result = await account.login(req.body || {});
  res.json(result);
});

router.get('/me', requireAuth, async (req, res) => {
  const user = await account.getProfile(req.user.id);
  res.json({ user });
});

// Tokens are stateless, so the browser simply forgets its token.
router.post('/logout', requireAuth, (req, res) => {
  res.json({ success: true });
});

router.post('/forgot-password', authLimiter, async (req, res) => {
  res.json(await account.requestPasswordReset((req.body || {}).email));
});

router.post('/reset-password', authLimiter, async (req, res) => {
  const { token, password } = req.body || {};
  res.json(await account.resetPassword({ token, password }));
});

module.exports = router;
