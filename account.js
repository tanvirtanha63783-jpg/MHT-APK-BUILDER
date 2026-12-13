// All account logic lives here: registration, login, sessions, profile,
// password hashing and password reset. Routes only call these functions.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('./prisma');
const config = require('./config');
const { AppError } = require('./errors');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BCRYPT_ROUNDS = 12;
const RESET_TTL_MS = 30 * 60 * 1000; // reset codes expire after 30 minutes

// Used when the email does not exist, so login takes the same time either way.
const DUMMY_HASH = bcrypt.hashSync('timing-protection-dummy', BCRYPT_ROUNDS);

function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function validateNewPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new AppError(400, 'Password must be 8 to 128 characters long.');
  }
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function toPublicUser(user) {
  return { id: user.id, email: user.email, fullName: user.fullName };
}

function signSession(user) {
  return jwt.sign({ sub: user.id, email: user.email }, config.JWT_SECRET, {
    expiresIn: config.JWT_EXPIRES_IN,
  });
}

async function register({ email, password, fullName }) {
  const cleanEmail = normalizeEmail(email);
  if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 120) {
    throw new AppError(400, 'Please enter a valid email address.');
  }
  validateNewPassword(password);

  const name = typeof fullName === 'string' && fullName.trim() ? fullName.trim().slice(0, 60) : 'Developer';
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  let user;
  try {
    user = await prisma.user.create({ data: { email: cleanEmail, passwordHash, fullName: name } });
  } catch (err) {
    if (err.code === 'P2002') throw new AppError(409, 'An account with this email already exists.');
    throw err;
  }
  return { token: signSession(user), user: toPublicUser(user) };
}

async function login({ email, password }) {
  const cleanEmail = normalizeEmail(email);
  const user = cleanEmail ? await prisma.user.findUnique({ where: { email: cleanEmail } }) : null;
  const passwordOk = await bcrypt.compare(
    typeof password === 'string' ? password : '',
    user ? user.passwordHash : DUMMY_HASH
  );
  if (!user || !passwordOk) throw new AppError(401, 'Invalid email or password.');
  return { token: signSession(user), user: toPublicUser(user) };
}

async function getProfile(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError(404, 'User not found.');
  return toPublicUser(user);
}

// Always returns the same message, so people cannot discover which emails are registered.
async function requestPasswordReset(email) {
  const cleanEmail = normalizeEmail(email);
  const user = cleanEmail ? await prisma.user.findUnique({ where: { email: cleanEmail } }) : null;
  if (user) {
    const token = crypto.randomBytes(32).toString('hex');
    await prisma.user.update({
      where: { id: user.id },
      data: { resetTokenHash: hashToken(token), resetExpires: new Date(Date.now() + RESET_TTL_MS) },
    });
    deliverResetCode(user.email, token);
  }
  return { message: 'If an account exists for this email, a reset code has been sent.' };
}

// No email provider is configured in this starter. Connect SMTP / SendGrid / Resend here.
function deliverResetCode(email, token) {
  if (config.LOG_RESET_CODES) {
    console.log(`[dev] Password reset code for ${email}: ${token}`);
  }
}

async function resetPassword({ token, password }) {
  const invalid = new AppError(400, 'Invalid or expired reset code.');
  if (typeof token !== 'string' || token.trim().length !== 64) throw invalid;
  validateNewPassword(password);

  const user = await prisma.user.findFirst({
    where: { resetTokenHash: hashToken(token.trim()), resetExpires: { gt: new Date() } },
  });
  if (!user) throw invalid;

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash, resetTokenHash: null, resetExpires: null },
  });
  return { message: 'Your password has been updated. Please log in.' };
}

module.exports = {
  register,
  login,
  getProfile,
  signSession,
  requestPasswordReset,
  resetPassword,
};
