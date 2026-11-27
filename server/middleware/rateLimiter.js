/**
 * rateLimiter.js - Login Brute-Force Protection Middleware
 */
const rateLimit = require('express-rate-limit');

function createLoginLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs || 15 * 60 * 1000, // 15 minutes
    limit: options.limit || 5, // Limit each IP to 5 failed login attempts per window
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: 'Too many failed login attempts. Please try again after 15 minutes.',
      code: 'RATE_LIMIT_EXCEEDED'
    }
  });
}

const loginLimiter = createLoginLimiter();

module.exports = {
  createLoginLimiter,
  loginLimiter
};

