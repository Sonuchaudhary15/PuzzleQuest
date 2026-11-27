/**
 * tokenService.js - Access Token Revocation & Refresh Token Rotation Store
 *
 * Tracks active refresh tokens by JTI for rotation and reuse detection,
 * and maintains a revocation list for logged-out access tokens until expiry.
 */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const {
  ACCESS_TOKEN_EXPIRY,
  REFRESH_TOKEN_EXPIRY,
  getJwtSecret,
  getRefreshSecret
} = require('../config/jwt');

class TokenService {
  constructor() {
    // jti -> { userId, expiresAt, revoked }
    this.refreshTokens = new Map();
    // jti -> expiresAt (ms)
    this.revokedAccessTokens = new Map();

    // Periodic cleanup of expired entries
    this.cleanupTimer = setInterval(() => this.cleanup(), 5 * 60 * 1000);
    if (this.cleanupTimer.unref) {
      this.cleanupTimer.unref();
    }
  }

  issueTokenPair(user) {
    const userId = user._id.toString();
    const username = user.username;
    const accessJti = crypto.randomUUID();
    const refreshJti = crypto.randomUUID();

    const accessToken = jwt.sign(
      { userId, username, jti: accessJti, type: 'access' },
      getJwtSecret(),
      { expiresIn: ACCESS_TOKEN_EXPIRY }
    );

    const refreshToken = jwt.sign(
      { userId, username, jti: refreshJti, type: 'refresh' },
      getRefreshSecret(),
      { expiresIn: REFRESH_TOKEN_EXPIRY }
    );

    this.refreshTokens.set(refreshJti, {
      userId,
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
      revoked: false
    });

    return { accessToken, refreshToken, accessJti, refreshJti };
  }

  revokeAccessToken(jti, expSeconds) {
    if (!jti) return;
    const expiresAt = expSeconds ? expSeconds * 1000 : Date.now() + 15 * 60 * 1000;
    this.revokedAccessTokens.set(jti, expiresAt);
  }

  isAccessTokenRevoked(jti) {
    if (!jti) return false;
    const expiresAt = this.revokedAccessTokens.get(jti);
    if (!expiresAt) return false;
    if (Date.now() > expiresAt) {
      this.revokedAccessTokens.delete(jti);
      return false;
    }
    return true;
  }

  /**
   * Rotate a refresh token.
   * Detects reuse of already-revoked refresh tokens and revokes all user sessions.
   */
  rotateRefreshToken(refreshToken) {
    const decoded = jwt.verify(refreshToken, getRefreshSecret());
    if (decoded.type !== 'refresh' || !decoded.jti) {
      throw new Error('Invalid refresh token type.');
    }

    const record = this.refreshTokens.get(decoded.jti);
    if (!record) {
      throw new Error('Refresh token not recognized.');
    }

    if (record.revoked) {
      // Token reuse detected: revoke all refresh tokens for this user
      this.revokeAllForUser(record.userId);
      throw new Error('Refresh token reuse detected. Session terminated.');
    }

    if (Date.now() > record.expiresAt) {
      this.refreshTokens.delete(decoded.jti);
      throw new Error('Refresh token expired.');
    }

    // Revoke the used refresh token and issue a fresh pair
    record.revoked = true;
    return this.issueTokenPair({ _id: decoded.userId, username: decoded.username });
  }

  revokeRefreshToken(jti) {
    if (!jti) return;
    const record = this.refreshTokens.get(jti);
    if (record) {
      record.revoked = true;
    }
  }

  revokeAllForUser(userId) {
    for (const record of this.refreshTokens.values()) {
      if (record.userId === userId) {
        record.revoked = true;
      }
    }
  }

  cleanup() {
    const now = Date.now();
    for (const [jti, expiresAt] of this.revokedAccessTokens.entries()) {
      if (now > expiresAt) this.revokedAccessTokens.delete(jti);
    }
    for (const [jti, record] of this.refreshTokens.entries()) {
      if (now > record.expiresAt) this.refreshTokens.delete(jti);
    }
  }

  clearAll() {
    this.refreshTokens.clear();
    this.revokedAccessTokens.clear();
  }
}

module.exports = new TokenService();

