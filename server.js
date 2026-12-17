// server.js - Serveur local pour BELROSE WALLY (BELSHOP)
if (process.env.NODE_ENV !== 'production' && process.env.VERCEL_ENV !== 'production') {
  require('dotenv').config();
}
const http = require('http');
const fs = require('fs');
const path = require('path');
const { verifyAdminRequest } = require('./lib/auth');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY_BYTES = 4 * 1024 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

// Map des routes API vers leurs contrôleurs
const API_ROUTES = {
  '/api/settings': () => require('./api/admin/settings.js'),
  '/api/categories': () => require('./api/categories.js'),
  '/api/products': () => require('./api/products/index.js'),
  '/api/orders/create': () => require('./api/orders/create.js'),
  '/api/orders/admin-create': () => require('./api/orders/admin-create.js'),
  '/api/orders/list': () => require('./api/orders/list.js'),
  '/api/orders/update': () => require('./api/orders/update.js'),
  '/api/orders/delete': () => require('./api/orders/delete.js'),
  '/api/customer/send-code': () => require('./api/customer/send-code.js'),
  '/api/customer/verify-code': () => require('./api/customer/verify-code.js'),
  '/api/customer/orders': () => require('./api/customer/orders.js'),
  '/api/customer/logout': () => require('./api/customer/logout.js'),
  '/api/admin/login': () => require('./api/admin/login.js'),
  '/api/admin/logout': () => require('./api/admin/logout.js'),
  '/api/admin/send-code': () => require('./api/admin/send-code.js'),
  '/api/admin/verify-code': () => require('./api/admin/verify-code.js'),
  '/api/admin/test-email': () => require('./api/admin/test-email.js'),
  '/api/admin/assistant': () => require('./api/admin/assistant.js'),
  '/api/admin/settings': () => require('./api/admin/settings.js'),
  '/api/admin/clients': () => require('./api/admin/clients.js'),
  '/api/admin/add-client': () => require('./api/admin/add-client.js'),
  '/api/admin/update-client': () => require('./api/admin/update-client.js'),
  '/api/admin/delete-client': () => require('./api/admin/delete-client.js'),
};

// Enricheur pour req et res imitant le format Vercel / Express
function enhanceReqRes(req, res, parsedUrl) {
  req.query = Object.fromEntries(parsedUrl.searchParams.entries());

  res.status = function (code) {
    res.statusCode = code;
    return res;
  };

  res.json = function (data) {
    if (!res.getHeader('Content-Type')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify(data));
    return res;
  };

  res.send = function (data) {
    if (typeof data === 'object' && !Buffer.isBuffer(data)) {
      return res.json(data);
    }
    res.end(data);
    return res;
  };
}

// Extraction du body en JSON
function parseBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bodySize = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      if (tooLarge) return;
      bodySize += chunk.length;
      if (bodySize > MAX_BODY_BYTES) {
        tooLarge = true;
        const error = new Error('Request body too large.');
        error.statusCode = 413;
        reject(error);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return;
      const bodyData = Buffer.concat(chunks).toString('utf8');
      if (bodyData) {
        try {
          req.body = JSON.parse(bodyData);
        } catch (error) {
          error.statusCode = 400;
          reject(error);
          return;
        }
      } else {
        req.body = {};
      }
      resolve();
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname = decodeURIComponent(parsedUrl.pathname);

  enhanceReqRes(req, res, parsedUrl);

  // 1. Endpoint d'actualisation de la base de données
  if (pathname === '/api/admin/refresh-db') {
    if (!verifyAdminRequest(req)) {
      return res.status(401).json({ error: 'Session non autorisée. Veuillez vous reconnecter.' });
    }

    try {
      delete require.cache[require.resolve('./models/db')];
      const { supabase } = require('./models/db');
      const [products, orders, clients] = await Promise.all([
        supabase.from('products').select('id', { count: 'exact' }),
        supabase.from('orders').select('id', { count: 'exact' }),
        supabase.from('clients').select('id', { count: 'exact' })
      ]);
      const result = [products, orders, clients].find(item => item.error);
      if (result) {
        console.error('[admin/refresh-db] Erreur de lecture des compteurs :', result.error);
        return res.status(503).json({ error: 'Impossible d’actualiser les compteurs.' });
      }
      return res.status(200).json({
        success: true,
        message: 'Base de données actualisée avec succès !',
        counts: {
          products: products.count ?? (products.data || []).length,
          orders: orders.count ?? (orders.data || []).length,
          clients: clients.count ?? (clients.data || []).length
        }
      });
    } catch (err) {
      console.error('[admin/refresh-db] Erreur inattendue :', err);
      return res.status(500).json({ error: 'Erreur interne du serveur.' });
    }
  }

  // 2. Gestion des endpoints API
  const loadApiHandler = API_ROUTES[pathname];
  if (loadApiHandler) {
    try {
      await parseBody(req);
      // Nettoyer les caches des modules locaux
      Object.keys(require.cache).forEach((key) => {
        if (key.includes('api') || key.includes('models') || key.includes('lib')) {
          delete require.cache[key];
        }
      });
      const handler = loadApiHandler();
      await handler(req, res);
      return;
    } catch (err) {
      console.error(`[API Error] ${pathname}:`, err);
      if (!res.writableEnded) {
        const statusCode = err.statusCode === 400 || err.statusCode === 413 ? err.statusCode : 500;
        const message = statusCode === 400
          ? 'Corps JSON invalide.'
          : statusCode === 413
            ? 'Requête trop volumineuse.'
            : 'Erreur interne du serveur API.';
        res.status(statusCode).json({ error: message });
      }
      return;
    }
  }

  // 2. Rewrites (ex: /admin -> admin.html)
  if (pathname === '/admin' || pathname === '/admin/') {
    pathname = '/admin.html';
  } else if (pathname === '/' || pathname === '') {
    pathname = '/index.html';
  }

  // 3. Fichiers statiques (dossier public/)
  const filePath = path.join(PUBLIC_DIR, pathname);

  // Sécurité anti-traversée
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.status(403).end('Accès refusé');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.status(404).end('Page non trouvée (404)');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.setHeader('Content-Type', contentType);

    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  });
});

server.listen(PORT, () => {
  console.log(`\n======================================================`);
  console.log(`🚀 BELROSE WALLY (BELSHOP) démarré avec succès en local !`);
  console.log(`------------------------------------------------------`);
  console.log(`🛍️  Boutique client : http://localhost:${PORT}`);
  console.log(`🔐 Espace Admin     : http://localhost:${PORT}/admin`);
  console.log(`======================================================\n`);
});
