/**
 * jwt.js - Centralized JWT Secret & Lifetime Configuration
 *
 * Enforces environment-based secret management with zero hardcoded fallbacks.
 * Refuses startup in production if required secrets are missing.
 */

const ACCESS_TOKEN_EXPIRY = '15m';
const REFRESH_TOKEN_EXPIRY = '7d';

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || !secret.trim()) {
    throw new Error('FATAL: JWT_SECRET environment variable is missing.');
  }
  return secret;
}

function getRefreshSecret() {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (!secret || !secret.trim()) {
    throw new Error('FATAL: JWT_REFRESH_SECRET environment variable is missing.');
  }
  return secret;
}

/**
 * Validate JWT configuration at application startup.
 * Refuses to start in production when secrets are missing.
 */
function assertJwtConfig() {
  const isProd = process.env.NODE_ENV === 'production';
  const missingAccess = !process.env.JWT_SECRET || !process.env.JWT_SECRET.trim();
  const missingRefresh = !process.env.JWT_REFRESH_SECRET || !process.env.JWT_REFRESH_SECRET.trim();

  if (isProd && (missingAccess || missingRefresh)) {
    throw new Error(
      'FATAL SECURITY ERROR: JWT_SECRET and JWT_REFRESH_SECRET must be configured in production.'
    );
  }
}

module.exports = {
  ACCESS_TOKEN_EXPIRY,
  REFRESH_TOKEN_EXPIRY,
  getJwtSecret,
  getRefreshSecret,
  assertJwtConfig
};

