/**
 * ApiClient.js - REST API Client for Backend Services
 *
 * Uses HttpOnly, SameSite=Strict cookies for JWT transport (no localStorage JWTs)
 * with Double-Submit Cookie CSRF protection and silent refresh-token rotation.
 */
class ApiClient {
  constructor(baseUrl = '') {
    if (!baseUrl && typeof window !== 'undefined' && window.location) {
      if (window.location.port && window.location.port !== '3000' && window.location.protocol.startsWith('http')) {
        this.baseUrl = `${window.location.protocol}//${window.location.hostname}:3000`;
      } else {
        this.baseUrl = '';
      }
    } else {
      this.baseUrl = baseUrl;
    }

    this.currentUser = null;
    this.csrfToken = null;
    this._refreshPromise = null;

    // Clean up any legacy localStorage JWTs from older versions
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('pq_jwt_token');
        const cachedUser = localStorage.getItem('pq_user_profile');
        if (cachedUser) {
          this.currentUser = JSON.parse(cachedUser);
        }
      }
    } catch (err) {
      this.currentUser = null;
    }
  }

  getCsrfFromCookie() {
    if (typeof document === 'undefined' || !document.cookie) return null;
    const match = document.cookie.match(/(?:^|;\s*)pq_csrf_token=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  }

  async ensureCsrfToken() {
    const cookieToken = this.getCsrfFromCookie();
    if (cookieToken) {
      this.csrfToken = cookieToken;
      return cookieToken;
    }
    if (this.csrfToken) return this.csrfToken;

    try {
      const res = await fetch(`${this.baseUrl}/api/auth/csrf-token`, {
        method: 'GET',
        credentials: 'include'
      });
      if (res.ok) {
        const data = await res.json();
        this.csrfToken = data.csrfToken || this.getCsrfFromCookie();
        return this.csrfToken;
      }
    } catch (err) {
      // Handled by caller
    }
    return null;
  }

  setSession(user, csrfToken = null) {
    this.currentUser = user;
    if (csrfToken) this.csrfToken = csrfToken;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('pq_jwt_token');
        if (user) {
          localStorage.setItem('pq_user_profile', JSON.stringify(user));
        }
      }
    } catch (err) {
      console.warn('[ApiClient] Failed to persist user profile cache:', err);
    }
  }

  clearSession() {
    this.currentUser = null;
    this.csrfToken = null;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('pq_jwt_token');
        localStorage.removeItem('pq_user_profile');
      }
    } catch (err) {
      console.warn('[ApiClient] Failed to clear session:', err);
    }
  }

  isAuthenticated() {
    return !!this.currentUser;
  }

  async _safeJson(res) {
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      return await res.json();
    }
    return {
      error: res.status === 404
        ? 'Server endpoint unavailable (404). Ensure backend server is running.'
        : `Server error (${res.status}). Please try again.`
    };
  }

  async _request(endpoint, options = {}, allowRefresh = true) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});

    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      const csrf = await this.ensureCsrfToken();
      if (csrf) {
        headers['X-CSRF-Token'] = csrf;
      }
    }

    const res = await fetch(`${this.baseUrl}${endpoint}`, {
      ...options,
      method,
      headers,
      credentials: 'include'
    });

    if (res.status === 401 && allowRefresh && !endpoint.startsWith('/api/auth/refresh') && !endpoint.startsWith('/api/auth/login') && !endpoint.startsWith('/api/auth/register') && !endpoint.startsWith('/api/auth/logout')) {
      const refreshed = await this.refreshSession();
      if (refreshed) {
        return this._request(endpoint, options, false);
      }
      this.clearSession();
    }

    return res;
  }

  /**
   * Verify existing HttpOnly cookie session with backend on startup
   */
  async restoreSession() {
    try {
      await this.ensureCsrfToken();
      const res = await this._request('/api/auth/me', { method: 'GET' }, true);
      if (res.ok) {
        const data = await this._safeJson(res);
        if (data.user) {
          this.setSession(data.user);
          return { authenticated: true, user: data.user };
        }
      }
      this.clearSession();
      return { authenticated: false };
    } catch (err) {
      return { authenticated: false };
    }
  }

  async refreshSession() {
    if (this._refreshPromise) return this._refreshPromise;
    this._refreshPromise = (async () => {
      try {
        const csrf = await this.ensureCsrfToken();
        const headers = { 'Content-Type': 'application/json' };
        if (csrf) headers['X-CSRF-Token'] = csrf;

        const res = await fetch(`${this.baseUrl}/api/auth/refresh`, {
          method: 'POST',
          headers,
          credentials: 'include'
        });
        if (!res.ok) return false;
        const data = await this._safeJson(res);
        if (data.csrfToken) this.csrfToken = data.csrfToken;
        return true;
      } catch (err) {
        return false;
      } finally {
        this._refreshPromise = null;
      }
    })();
    return this._refreshPromise;
  }

  /**
   * User Registration
   */
  async register(username, email, password, confirmPassword, adventurerTitle) {
    try {
      const res = await this._request('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ username, email, password, confirmPassword, adventurerTitle })
      }, false);
      const data = await this._safeJson(res);
      if (!res.ok) throw new Error(data.error || 'Registration failed');
      this.setSession(data.user, data.csrfToken);
      return { success: true, user: data.user };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * User Login
   */
  async login(username, password) {
    try {
      const res = await this._request('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      }, false);
      const data = await this._safeJson(res);
      if (!res.ok) throw new Error(data.error || 'Login failed');
      this.setSession(data.user, data.csrfToken);
      return { success: true, user: data.user };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * User Logout (revokes server-side tokens and clears HttpOnly cookies)
   */
  async logout() {
    try {
      await this._request('/api/auth/logout', { method: 'POST' }, false);
    } catch (err) {
      // Always clear local UI state even if network fails
    } finally {
      this.clearSession();
    }
    return { success: true };
  }

  /**
   * Fetch user profile
   */
  async getProfile() {
    try {
      const res = await this._request('/api/auth/me', { method: 'GET' });
      const data = await this._safeJson(res);
      if (!res.ok) throw new Error(data.error || 'Failed to fetch profile');
      if (data.user) {
        this.setSession(data.user);
      }
      return { success: true, ...data };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Submit completed level with anti-cheat validation token
   */
  async submitLevelComplete(levelPayload) {
    try {
      const res = await this._request('/api/game/complete-level', {
        method: 'POST',
        body: JSON.stringify(levelPayload)
      });
      const data = await this._safeJson(res);
      if (!res.ok) throw new Error(data.error || 'Validation submission failed');
      return { success: true, ...data };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Fetch player's saved campaign progress
   */
  async getProgress() {
    try {
      const res = await this._request('/api/game/progress', { method: 'GET' });
      const data = await this._safeJson(res);
      if (!res.ok) throw new Error(data.error || 'Failed to load progress');
      return { success: true, ...data };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Fetch player's saved relic inventory & fragments
   */
  async getRelics() {
    try {
      const res = await this._request('/api/relics/inventory', { method: 'GET' });
      const data = await this._safeJson(res);
      if (!res.ok) throw new Error(data.error || 'Failed to load relics');
      return { success: true, ...data };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Craft a relic via server-persisted inventory
   */
  async craftRelic(relicType) {
    try {
      const res = await this._request('/api/relics/craft', {
        method: 'POST',
        body: JSON.stringify({ relicType })
      });
      const data = await this._safeJson(res);
      if (!res.ok) throw new Error(data.error || 'Relic crafting failed');
      return { success: true, ...data };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Fuse a relic through the Arcane Forge Banana Trial (max 2 per day)
   */
  async forgeRelicWithTrial(relicType, challengeId, answer) {
    try {
      const res = await this._request('/api/relics/forge-trial', {
        method: 'POST',
        body: JSON.stringify({ relicType, challengeId, answer })
      });
      const data = await this._safeJson(res);
      if (!res.ok) throw new Error(data.error || 'Forge trial verification failed');
      return { success: true, ...data };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Fetch online leaderboard with sorting support
   */
  async getLeaderboard(limit = 25, sortBy = 'score') {
    try {
      const res = await this._request(`/api/leaderboard?limit=${limit}&sortBy=${sortBy}`, { method: 'GET' });
      if (!res.ok) throw new Error('Failed to load leaderboard');
      return await this._safeJson(res);
    } catch (err) {
      return { success: false, error: err.message, entries: [] };
    }
  }

  /**
   * Inspect detailed adventurer dossier
   */
  async getAdventurerDossier(username) {
    try {
      const res = await this._request(`/api/leaderboard/dossier/${encodeURIComponent(username)}`, { method: 'GET' });
      if (!res.ok) throw new Error('Failed to load adventurer dossier');
      return await this._safeJson(res);
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Request a Mystery Challenge from Banana API (proxied via backend)
   */
  async getBananaChallenge() {
    try {
      const res = await this._request('/api/banana/challenge', { method: 'GET' });
      const data = await this._safeJson(res);
      if (!res.ok) throw new Error(data.error || 'Failed to summon Banana API puzzle');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Verify solution for external Banana challenge
   */
  async verifyBananaAnswer(challengeId, answer, levelId = 1) {
    try {
      const res = await this._request('/api/banana/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId, answer, levelId })
      });
      const data = await this._safeJson(res);
      if (!res.ok) throw new Error(data.error || 'Verification failed');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Alias for verifyBananaAnswer
   */
  async submitBananaAnswer(challengeId, answer, levelId = 1) {
    return this.verifyBananaAnswer(challengeId, answer, levelId);
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ApiClient;
} else {
  window.ApiClient = ApiClient;
}
