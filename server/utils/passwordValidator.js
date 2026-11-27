/**
 * passwordValidator.js - Strong Password Policy Enforcement
 *
 * Enforces minimum 12-character length, character diversity,
 * and rejects commonly used weak passwords.
 */

const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 128;

const COMMON_WEAK_PASSWORDS = new Set([
  'password1234',
  'password12345',
  '123456789012',
  '1234567890123',
  'qwertyuiop12',
  'qwerty123456',
  'administrator',
  'letmein12345',
  'welcome12345',
  'puzzlequest1',
  'puzzlequest12',
  'iloveyou1234',
  'monkey123456',
  'dragon123456',
  '111111111111',
  '000000000000',
  'passw0rd1234',
  'football1234',
  'baseball1234',
  'sunshine1234',
  'princess1234',
  'abc123456789',
  'abcdefghijkl',
  'admin1234567',
  'changeme1234',
  'trustno12345',
  'master123456'
]);

/**
 * Validate a candidate password against security policy.
 * @param {string} password
 * @param {string} [username]
 * @returns {{ valid: boolean, error?: string }}
 */
function validatePasswordStrength(password, username = '') {
  if (typeof password !== 'string') {
    return { valid: false, error: 'Password must be a valid text string.' };
  }

  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`
    };
  }

  const lower = password.toLowerCase();

  if (COMMON_WEAK_PASSWORDS.has(lower)) {
    return {
      valid: false,
      error: 'This password is too common and easily guessed. Please choose a stronger password.'
    };
  }

  // Reject passwords consisting of a single repeated character
  if (/^(.)\1+$/.test(password)) {
    return {
      valid: false,
      error: 'Password cannot consist of a single repeated character.'
    };
  }

  // Reject passwords containing the username
  const cleanUser = (username || '').trim().toLowerCase();
  if (cleanUser.length >= 3 && lower.includes(cleanUser)) {
    return {
      valid: false,
      error: 'Password cannot contain your username.'
    };
  }

  // Require character diversity (uppercase, lowercase, and digit or symbol)
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigitOrSymbol = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password);

  if (!hasLower || !hasUpper || !hasDigitOrSymbol) {
    return {
      valid: false,
      error: 'Password must include uppercase letters, lowercase letters, and at least one number or special character.'
    };
  }

  return { valid: true };
}

module.exports = {
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  COMMON_WEAK_PASSWORDS,
  validatePasswordStrength
};

