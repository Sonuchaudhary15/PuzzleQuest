/**
 * auth.js - JWT Authentication Middleware
 *
 * Verifies HttpOnly cookie access tokens (with optional Bearer fallback)
 * and checks token revocation status to protect API endpoints.
 */
const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('../config/jwt');
const tokenService = require('../services/tokenService');

const ACCESS_COOKIE_NAME = 'pq_access_token';

function extractAccessToken(req) {
  if (req.cookies && req.cookies[ACCESS_COOKIE_NAME]) {
    return req.cookies[ACCESS_COOKIE_NAME];
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.split(' ')[1];
  }
  return null;
}

function authMiddleware(req, res, next) {
  const token = extractAccessToken(req);

  if (!token) {
    return res.status(401).json({
      error: 'Authentication required. Missing session token.',
      code: 'UNAUTHORIZED'
    });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    if (decoded.type && decoded.type !== 'access') {
      return res.status(401).json({
        error: 'Invalid token type.',
        code: 'TOKEN_EXPIRED_OR_INVALID'
      });
    }
    if (decoded.jti && tokenService.isAccessTokenRevoked(decoded.jti)) {
      return res.status(401).json({
        error: 'Session has been revoked. Please log in again.',
        code: 'TOKEN_REVOKED'
      });
    }
    req.user = decoded; // { userId, username, jti, type, iat, exp }
    next();
  } catch (err) {
    return res.status(401).json({
      error: 'Invalid or expired session token. Please log in again.',
      code: 'TOKEN_EXPIRED_OR_INVALID'
    });
  }
}

// Optional auth: parses token if present, but allows guest access if absent
function optionalAuth(req, res, next) {
  const token = extractAccessToken(req);
  if (token) {
    try {
      const decoded = jwt.verify(token, getJwtSecret());
      if ((!decoded.type || decoded.type === 'access') &&
          (!decoded.jti || !tokenService.isAccessTokenRevoked(decoded.jti))) {
        req.user = decoded;
      }
    } catch (err) {
      // Ignore token error for optional auth
    }
  }
  next();
}

module.exports = {
  ACCESS_COOKIE_NAME,
  extractAccessToken,
  authMiddleware,
  optionalAuth
};
