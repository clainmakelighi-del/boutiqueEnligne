// lib/auth.js
// -----------------------------------------------------------------------------
// Utilitaires d'authentification Admin par JWT stocké dans un cookie HttpOnly.
// Aucun token n'est jamais accessible en JavaScript côté navigateur
// (protection contre le vol de session via XSS).
// -----------------------------------------------------------------------------

const jwt = require('jsonwebtoken');
const cookie = require('cookie');

const JWT_SECRET = (process.env.JWT_SECRET || '').trim();
const IS_TEST_MODE = process.env.NODE_ENV === 'test';
const IS_PRODUCTION = !IS_TEST_MODE && (process.env.NODE_ENV === 'production'
  || process.env.VERCEL_ENV === 'production');
const COOKIE_NAME = 'belrose_admin_token';
const CUSTOMER_COOKIE_NAME = 'belrose_customer_token';
const TOKEN_DURATION_SECONDS = 60 * 60 * 8; // 8 heures
const CUSTOMER_TOKEN_DURATION_SECONDS = 60 * 60 * 24 * 30;

if (IS_PRODUCTION && JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET doit contenir au moins 32 caractères en production.');
}

function isSecureCookie() {
  return !IS_TEST_MODE && (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production');
}

/**
 * Génère le header Set-Cookie pour poser le token JWT en HttpOnly.
 * En production Vercel : Secure=true. En local HTTP : Secure=false pour permettre l'authentification.
 */
function buildAuthCookie(token) {
  const isProd = isSecureCookie();
  return cookie.serialize(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'strict' : 'lax',
    path: '/',
    maxAge: TOKEN_DURATION_SECONDS,
  });
}

/**
 * Cookie de déconnexion (valeur vide, expiration immédiate).
 */
function buildLogoutCookie() {
  const isProd = isSecureCookie();
  return cookie.serialize(COOKIE_NAME, '', {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'strict' : 'lax',
    path: '/',
    maxAge: 0,
  });
}

function buildCustomerAuthCookie(token) {
  const isProd = isSecureCookie();
  return cookie.serialize(CUSTOMER_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'strict' : 'lax',
    path: '/',
    maxAge: CUSTOMER_TOKEN_DURATION_SECONDS,
  });
}

function buildCustomerLogoutCookie() {
  const isProd = isSecureCookie();
  return cookie.serialize(CUSTOMER_COOKIE_NAME, '', {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'strict' : 'lax',
    path: '/',
    maxAge: 0,
  });
}

/**
 * Crée un JWT signé pour l'admin authentifié.
 */
function signAdminToken(payload) {
  if (!JWT_SECRET) {
    throw new Error('JWT_SECRET manquant dans les variables d\'environnement.');
  }
  return jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_DURATION_SECONDS });
}

function signCustomerToken(channel, value) {
  if (!JWT_SECRET) {
    throw new Error('JWT_SECRET manquant dans les variables d\'environnement.');
  }
  return jwt.sign({
    role: 'customer',
    channel,
    ...(channel === 'email' ? { email: value } : { phone: value })
  }, JWT_SECRET, {
    expiresIn: CUSTOMER_TOKEN_DURATION_SECONDS
  });
}

/**
 * Vérifie la requête entrante : lit le cookie, valide le JWT.
 * Retourne le payload décodé si valide, sinon null.
 */
function verifyAdminRequest(req) {
  try {
    const rawCookies = req.headers.cookie || '';
    const parsed = cookie.parse(rawCookies);
    const token = parsed[COOKIE_NAME];
    if (!token || !JWT_SECRET) return null;

    const payload = jwt.verify(token, JWT_SECRET);
    const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    if (payload.role !== 'admin' || !adminEmail || payload.email !== adminEmail) return null;
    return payload;
  } catch (err) {
    return null;
  }
}

function verifyCustomerRequest(req) {
  try {
    const rawCookies = req.headers.cookie || '';
    const parsed = cookie.parse(rawCookies);
    const token = parsed[CUSTOMER_COOKIE_NAME];
    if (!token || !JWT_SECRET) return null;

    const payload = jwt.verify(token, JWT_SECRET);
    if (payload.role !== 'customer'
      || (payload.channel === 'email' && typeof payload.email !== 'string')
      || (payload.channel === 'phone' && typeof payload.phone !== 'string')) return null;
    return payload;
  } catch (err) {
    return null;
  }
}

module.exports = {
  buildAuthCookie,
  buildLogoutCookie,
  signAdminToken,
  verifyAdminRequest,
  verifyAdminSession: verifyAdminRequest,
  buildCustomerAuthCookie,
  buildCustomerLogoutCookie,
  signCustomerToken,
  verifyCustomerRequest,
};

