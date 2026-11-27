/**
 * server.js - PuzzleQuest Express Application Entry Point
 *
 * Orchestrates Express web server, REST API endpoints, MongoDB connection,
 * static frontend assets, and security middleware.
 */
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const path = require('path');
const { connectDB } = require('./config/db');
const { assertJwtConfig } = require('./config/jwt');
const { csrfProtection } = require('./middleware/csrf');

// Fail fast in production if required JWT secrets are missing
assertJwtConfig();

// Route modules
const authRoutes = require('./routes/authRoutes');
const gameRoutes = require('./routes/gameRoutes');
const relicRoutes = require('./routes/relicRoutes');
const leaderboardRoutes = require('./routes/leaderboardRoutes');
const bananaRoutes = require('./routes/bananaRoutes');
const errorHandler = require('./middleware/errorHandler');

const app = express();
const PORT = process.env.PORT || 3000;

// Connect to MongoDB with in-memory fallback
connectDB();

// Trusted CORS origin allowlist
const defaultOrigins = [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];
const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
  : defaultOrigins;

const corsOptions = {
  origin(origin, callback) {
    // Allow same-origin / non-browser requests with no Origin header
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    const err = new Error('CORS policy: Origin not allowed.');
    err.statusCode = 403;
    err.code = 'CORS_FORBIDDEN';
    return callback(err);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token']
};

// Global Middleware
app.use(cors(corsOptions));
app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Performance monitoring middleware: tracks request latency
app.use((req, res, next) => {
  const start = Date.now();
  const originalWriteHead = res.writeHead;
  res.writeHead = function (...args) {
    if (!res.headersSent) {
      const duration = Date.now() - start;
      res.setHeader('X-Response-Time', `${duration}ms`);
    }
    return originalWriteHead.apply(this, args);
  };
  next();
});

// Serve Static Frontend Assets
const clientPath = path.join(__dirname, '..', 'client');
app.use(express.static(clientPath));

// Also expose levelDefinitions for client script tag
app.get('/data/levelDefinitions.js', (req, res) => {
  res.sendFile(path.join(__dirname, 'data', 'levelDefinitions.js'));
});

// Enforce Double-Submit Cookie CSRF protection on state-changing API requests
app.use('/api', csrfProtection);

// REST API Endpoints
app.use('/api/auth', authRoutes);
app.use('/api/game', gameRoutes);
app.use('/api/relics', relicRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/banana', bananaRoutes);

// System Health Check endpoint
app.get('/api/health', (req, res) => {
  const memory = process.memoryUsage();
  res.json({
    status: 'online',
    game: 'PuzzleQuest: A Strategy-Based Match-Three Adventure',
    uptimeSeconds: Math.floor(process.uptime()),
    nodeVersion: process.version,
    memoryUsageMB: {
      rss: Math.round(memory.rss / (1024 * 1024)),
      heapUsed: Math.round(memory.heapUsed / (1024 * 1024))
    },
    timestamp: new Date().toISOString()
  });
});

// Centralized Error Handling
app.use(errorHandler);

if (require.main === module) {
  // Start HTTP Server
  const server = app.listen(PORT, () => {
    console.log(`====================================================`);
    console.log(`  PUZZLEQUEST: MATCH-THREE ADVENTURE SERVER ONLINE  `);
    console.log(`  Local URL: http://localhost:${PORT}                `);
    console.log(`  Environment: ${process.env.NODE_ENV || 'development'} `);
    console.log(`====================================================`);
  });

  // Graceful process shutdown
  process.on('SIGINT', () => {
    console.log('\n[Server] Shutting down gracefully...');
    server.close(() => {
      process.exit(0);
    });
  });
}

module.exports = app;
