/**
 * csrf.js - Double-Submit Cookie CSRF Protection Middleware
 *
 * Generates cryptographically random CSRF tokens and validates matching
 * X-CSRF-Token headers against the pq_csrf_token cookie on state-changing requests.
 */
const crypto = require('crypto');

const CSRF_COOKIE_NAME = 'pq_csrf_token';
const CSRF_HEADER_NAME = 'x-csrf-token';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function isSecureCookie(req) {
  return (
    process.env.NODE_ENV === 'production' ||
    Boolean(req.secure) ||
    req.headers['x-forwarded-proto'] === 'https'
  );
}

function generateCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

function setCsrfCookie(req, res, token = generateCsrfToken()) {
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false, // Readable by trusted client origin for double-submit header
    sameSite: 'strict',
    secure: isSecureCookie(req),
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
  return token;
}

function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const cookieToken = req.cookies ? req.cookies[CSRF_COOKIE_NAME] : null;
  const headerToken = req.headers[CSRF_HEADER_NAME];

  if (!cookieToken || !headerToken || typeof headerToken !== 'string') {
    return res.status(403).json({
      error: 'CSRF validation failed: missing CSRF token.',
      code: 'CSRF_INVALID'
    });
  }

  const cookieBuf = Buffer.from(cookieToken, 'utf8');
  const headerBuf = Buffer.from(headerToken, 'utf8');

  if (cookieBuf.length !== headerBuf.length || !crypto.timingSafeEqual(cookieBuf, headerBuf)) {
    return res.status(403).json({
      error: 'CSRF validation failed: token mismatch.',
      code: 'CSRF_INVALID'
    });
  }

  return next();
}

module.exports = {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  isSecureCookie,
  generateCsrfToken,
  setCsrfCookie,
  csrfProtection
};

