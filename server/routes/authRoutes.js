/**
 * authRoutes.js - Authentication & Player Identity Endpoints
 *
 * Endpoints:
 * - GET  /api/auth/csrf-token : Issue CSRF double-submit cookie & token
 * - POST /api/auth/register   : Register new player with strong password & bcrypt
 * - POST /api/auth/login      : Authenticate (rate-limited) & set HttpOnly JWT cookies
 * - POST /api/auth/refresh    : Rotate refresh token and issue fresh access token
 * - POST /api/auth/logout     : Revoke tokens and clear auth cookies
 * - GET  /api/auth/me         : Retrieve authenticated profile, stats, and inventory
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const RelicInventory = require('../models/RelicInventory');
const LevelProgress = require('../models/LevelProgress');
const { authMiddleware, ACCESS_COOKIE_NAME, extractAccessToken } = require('../middleware/auth');
const { isSecureCookie, setCsrfCookie, CSRF_COOKIE_NAME } = require('../middleware/csrf');
const { loginLimiter } = require('../middleware/rateLimiter');
const { getJwtSecret, getRefreshSecret } = require('../config/jwt');
const { validatePasswordStrength } = require('../utils/passwordValidator');
const tokenService = require('../services/tokenService');
const { memoryStore, isUsingMemoryStore } = require('../config/db');

const router = express.Router();
const REFRESH_COOKIE_NAME = 'pq_refresh_token';

function setAuthCookies(req, res, accessToken, refreshToken) {
  const secure = isSecureCookie(req);

  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    httpOnly: true,
    sameSite: 'strict',
    secure,
    path: '/',
    maxAge: 15 * 60 * 1000 // 15 minutes
  });

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    sameSite: 'strict',
    secure,
    path: '/api/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
  });
}

function clearAuthCookies(req, res) {
  const secure = isSecureCookie(req);
  res.clearCookie(ACCESS_COOKIE_NAME, { httpOnly: true, sameSite: 'strict', secure, path: '/' });
  res.clearCookie(REFRESH_COOKIE_NAME, { httpOnly: true, sameSite: 'strict', secure, path: '/api/auth' });
  res.clearCookie(CSRF_COOKIE_NAME, { httpOnly: false, sameSite: 'strict', secure, path: '/' });
}

/**
 * GET /api/auth/csrf-token
 */
router.get('/csrf-token', (req, res) => {
  const csrfToken = setCsrfCookie(req, res);
  return res.json({ csrfToken });
});

/**
 * POST /api/auth/register
 */
router.post('/register', async (req, res) => {
  try {
    const { username, email, password, confirmPassword, adventurerTitle } = req.body;

    if (!username || !email || !password || !confirmPassword) {
      return res.status(400).json({ error: 'Username, email, password, and confirm password are required.' });
    }

    const trimmedUsername = username.trim();
    if (trimmedUsername.length < 3 || trimmedUsername.length > 20) {
      return res.status(400).json({ error: 'Username must be between 3 and 20 characters.' });
    }

    if (!/^[a-zA-Z0-9_]+$/.test(trimmedUsername)) {
      return res.status(400).json({ error: 'Username can only contain letters, numbers, and underscores.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    const pwCheck = validatePasswordStrength(password, trimmedUsername);
    if (!pwCheck.valid) {
      return res.status(400).json({ error: pwCheck.error });
    }

    const cleanUsername = trimmedUsername.toLowerCase();
    const cleanTitle = (adventurerTitle || 'Crystal Seeker').trim().slice(0, 30);

    // Check duplicate
    if (isUsingMemoryStore()) {
      const existing = await memoryStore.findUserByUsername(cleanUsername);
      if (existing) {
        return res.status(409).json({ error: 'Username is already taken by another adventurer.' });
      }
      const existingEmail = await memoryStore.findUserByEmail(cleanEmail);
      if (existingEmail) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      const newUser = {
        _id: `mem_user_${Date.now()}`,
        username: cleanUsername,
        email: cleanEmail,
        password: hashedPassword,
        adventurerTitle: cleanTitle,
        totalScore: 0,
        totalStars: 0,
        levelsCleared: 0,
        relicFragments: 50,
        createdAt: new Date()
      };

      await memoryStore.saveUser(newUser);
      const { accessToken, refreshToken } = tokenService.issueTokenPair(newUser);
      setAuthCookies(req, res, accessToken, refreshToken);
      const csrfToken = setCsrfCookie(req, res);

      return res.status(201).json({
        message: 'Adventurer identity successfully created!',
        csrfToken,
        user: {
          id: newUser._id,
          username: newUser.username,
          email: newUser.email,
          adventurerTitle: newUser.adventurerTitle,
          totalScore: newUser.totalScore,
          totalStars: newUser.totalStars,
          levelsCleared: newUser.levelsCleared,
          relicFragments: newUser.relicFragments
        }
      });
    }

    // MongoDB Mongoose flow
    const existing = await User.findOne({ username: cleanUsername });
    if (existing) {
      return res.status(409).json({ error: 'Username is already taken by another adventurer.' });
    }
    const existingEmail = await User.findOne({ email: cleanEmail });
    if (existingEmail) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = new User({
      username: cleanUsername,
      email: cleanEmail,
      password: hashedPassword,
      adventurerTitle: cleanTitle || 'Crystal Seeker',
      relicFragments: 50
    });

    await user.save();

    // Initialize default relic inventory
    const inventory = new RelicInventory({
      userId: user._id,
      row_clear: 1,
      barrier_breaker: 1,
      echo_amplifier: 1,
      crystal_burst: 1
    });
    await inventory.save();

    const { accessToken, refreshToken } = tokenService.issueTokenPair(user);
    setAuthCookies(req, res, accessToken, refreshToken);
    const csrfToken = setCsrfCookie(req, res);

    return res.status(201).json({
      message: 'Adventurer identity successfully created!',
      csrfToken,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        adventurerTitle: user.adventurerTitle,
        totalScore: user.totalScore,
        totalStars: user.totalStars,
        levelsCleared: user.levelsCleared,
        relicFragments: user.relicFragments
      }
    });
  } catch (err) {
    console.error('[Register Error]', err.message);
    return res.status(500).json({ error: 'Server error during registration.' });
  }
});

/**
 * POST /api/auth/login (Protected by brute-force rate limiter)
 */
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const cleanUsername = username.trim().toLowerCase();

    let user;
    if (isUsingMemoryStore()) {
      user = await memoryStore.findUserByUsername(cleanUsername);
    } else {
      user = await User.findOne({ username: cleanUsername });
    }

    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const { accessToken, refreshToken } = tokenService.issueTokenPair(user);
    setAuthCookies(req, res, accessToken, refreshToken);
    const csrfToken = setCsrfCookie(req, res);

    return res.json({
      message: 'Login successful!',
      csrfToken,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        adventurerTitle: user.adventurerTitle,
        totalScore: user.totalScore || 0,
        totalStars: user.totalStars || 0,
        levelsCleared: user.levelsCleared || 0,
        relicFragments: user.relicFragments || 0
      }
    });
  } catch (err) {
    console.error('[Login Error]', err.message);
    return res.status(500).json({ error: 'Server error during login.' });
  }
});

/**
 * POST /api/auth/refresh
 * Rotates HttpOnly refresh token and issues fresh short-lived access token
 */
router.post('/refresh', (req, res) => {
  const refreshToken = req.cookies ? req.cookies[REFRESH_COOKIE_NAME] : null;
  if (!refreshToken) {
    return res.status(401).json({
      error: 'Missing refresh token. Please sign in again.',
      code: 'REFRESH_TOKEN_MISSING'
    });
  }

  try {
    const { accessToken, refreshToken: nextRefreshToken } = tokenService.rotateRefreshToken(refreshToken);
    setAuthCookies(req, res, accessToken, nextRefreshToken);
    const csrfToken = setCsrfCookie(req, res);
    return res.json({ message: 'Session refreshed.', csrfToken });
  } catch (err) {
    clearAuthCookies(req, res);
    return res.status(401).json({
      error: 'Invalid or expired refresh token. Please sign in again.',
      code: 'REFRESH_TOKEN_INVALID'
    });
  }
});

/**
 * POST /api/auth/logout
 * Revokes current access & refresh tokens and clears cookies
 */
router.post('/logout', (req, res) => {
  const accessToken = extractAccessToken(req);
  if (accessToken) {
    try {
      const decoded = jwt.verify(accessToken, getJwtSecret(), { ignoreExpiration: true });
      if (decoded.jti) {
        tokenService.revokeAccessToken(decoded.jti, decoded.exp);
      }
    } catch (err) {
      // Ignore malformed token during logout cleanup
    }
  }

  const refreshToken = req.cookies ? req.cookies[REFRESH_COOKIE_NAME] : null;
  if (refreshToken) {
    try {
      const decodedRefresh = jwt.verify(refreshToken, getRefreshSecret(), { ignoreExpiration: true });
      if (decodedRefresh.jti) {
        tokenService.revokeRefreshToken(decodedRefresh.jti);
      }
    } catch (err) {
      // Ignore malformed refresh token during logout cleanup
    }
  }

  clearAuthCookies(req, res);
  return res.json({ message: 'Logged out successfully.' });
});

/**
 * GET /api/auth/me  (and /api/auth/profile alias)
 */
const profileHandler = async (req, res) => {
  try {
    let user;
    let inventory = { row_clear: 1, barrier_breaker: 1, echo_amplifier: 1, crystal_burst: 1 };
    let progress = [];

    if (isUsingMemoryStore()) {
      user = await memoryStore.findUserById(req.user.userId);
    } else {
      user = await User.findById(req.user.userId).select('-password');
      if (user) {
        const invRecord = await RelicInventory.findOne({ userId: user._id });
        if (invRecord) {
          inventory = {
            row_clear: invRecord.row_clear,
            barrier_breaker: invRecord.barrier_breaker,
            echo_amplifier: invRecord.echo_amplifier,
            crystal_burst: invRecord.crystal_burst
          };
        }
        progress = await LevelProgress.find({ userId: user._id });
      }
    }

    if (!user) {
      return res.status(404).json({ error: 'Adventurer profile not found.' });
    }

    return res.json({
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        adventurerTitle: user.adventurerTitle,
        totalScore: user.totalScore || 0,
        totalStars: user.totalStars || 0,
        levelsCleared: user.levelsCleared || 0,
        relicFragments: user.relicFragments || 0,
        bananaSolved: user.bananaSolved || 0,
        createdAt: user.createdAt
      },
      inventory,
      progress
    });
  } catch (err) {
    console.error('[Profile Fetch Error]', err.message);
    return res.status(500).json({ error: 'Server error fetching player profile.' });
  }
};

router.get('/me',      authMiddleware, profileHandler);
router.get('/profile', authMiddleware, profileHandler);

module.exports = router;
