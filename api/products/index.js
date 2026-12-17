// api/products/index.js
// -----------------------------------------------------------------------------
// GET /api/products : Récupérer le catalogue et les stocks
// POST /api/products : Ajouter, modifier un produit, ou enregistrer les stocks
// DELETE /api/products?id=xxx : Supprimer un produit
// -----------------------------------------------------------------------------

const { supabase } = require('../../models/db');
const { verifyAdminRequest } = require('../../lib/auth');

const DEFAULT_PRODUCTS = [
  { id: 'c1', category: 'caps', name: 'CASQUETTE NOIR', desc: 'Casquette élégante brodée avec filet de ventilation', price: 15000, stock: 12, alertThreshold: 3, img: 'assets/casquette (1).png' },
  { id: 'c2', category: 'caps', name: 'CASQUETTE HERMÈS STYLE', desc: 'Finition haute qualité édition spéciale', price: 18000, stock: 4, alertThreshold: 3, img: 'assets/casquette (2).png' },
  { id: 'c3', category: 'caps', name: 'CASQUETTE LUXE', desc: 'Tissu respirant et ajustement parfait', price: 15000, stock: 2, alertThreshold: 3, img: 'assets/casquette (3).png' },
  { id: 'c4', category: 'caps', name: 'CASQUETTE PRESTIGE', desc: 'Édition limitée confort optimal', price: 15000, stock: 0, alertThreshold: 3, img: 'assets/casquette (4).png' },
  { id: 's1', category: 'sacs', name: 'Sac Classic', desc: 'Sac à bandoulière en cuir avec finition dorée', price: 45000, stock: 8, alertThreshold: 3, img: 'assets/sac 1 (1).png' },
  { id: 's2', category: 'sacs', name: 'Sac Seared Saffron', desc: 'Modèle compact haut de gamme pour soirées', price: 40000, stock: 5, alertThreshold: 3, img: 'assets/sac 1 (2).png' },
  { id: 's3', category: 'sacs', name: 'Green Garden Bag', desc: 'Collection prestige édition limitée', price: 50000, stock: 1, alertThreshold: 3, img: 'assets/sac 1 (3).png' },
  { id: 'p1', category: 'parfums', name: 'Parfum Belrose Eau De Parfum', desc: 'Senteur florale et envoûtante 100ml', price: 35000, stock: 15, alertThreshold: 3, img: 'assets/parfuns 3.png' },
  { id: 'p2', category: 'parfums', name: 'Parfum Belrose Collection', desc: 'Senteur raffinée pour les occasions spéciales', price: 40000, stock: 10, alertThreshold: 3, img: 'assets/parfuns.png' }
];
DEFAULT_PRODUCTS.forEach(product => { product.is_active = true; });

module.exports = async function handler(req, res) {
  const { method } = req;

  // GET : Public - Consultation des produits
  if (method === 'GET') {
    try {
      const admin = verifyAdminRequest(req);
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .order('created_at', { ascending: true });

      if (error) {
        console.error('[api/products] Erreur de lecture du catalogue :', error);
        return res.status(503).json({ error: 'Catalogue indisponible. Réessayez plus tard.' });
      }
      if (data && data.length > 0) {
        const visibleProducts = admin ? data : data.filter(product => product.is_active !== false);
        return res.status(200).json({ success: true, products: visibleProducts });
      }
      return res.status(200).json({
        success: true,
        products: DEFAULT_PRODUCTS.filter(product => admin || product.is_active !== false)
      });
    } catch (err) {
      console.error('[api/products] Erreur GET :', err);
      return res.status(503).json({ error: 'Catalogue indisponible. Réessayez plus tard.' });
    }
  }

  // POST / DELETE requièrent l'authentification admin
  const admin = verifyAdminRequest(req);
  if (!admin) {
    return res.status(401).json({ error: 'Non authentifié. Veuillez vous connecter.' });
  }

  if (method === 'POST') {
    try {
      const body = req.body || {};
      if (body.is_active !== undefined && typeof body.is_active !== 'boolean') {
        return res.status(400).json({ error: 'Le statut de publication doit être booléen.' });
      }

      // Cas 1 : Sauvegarde en lot (tableau de produits)
      if (Array.isArray(body.products)) {
        const { error: saveError } = await supabase.from('products').upsert(body.products);
        if (saveError) throw saveError;
        const { data: updatedList, error: listError } = await supabase.from('products').select('*');
        if (listError) throw listError;
        return res.status(200).json({
          success: true,
          message: `${body.products.length} produits enregistrés avec succès.`,
          products: updatedList
        });
      }

      // Cas 2 : Modification rapide du stock uniquement { id, stock }
      if (body.id && !body.name && (body.stock !== undefined || body.is_active !== undefined)) {
        if (body.stock !== undefined && (!Number.isSafeInteger(Number(body.stock)) || Number(body.stock) < 0)) {
          return res.status(400).json({ error: 'Le stock doit être un entier positif ou nul.' });
        }
        const { data: existingList, error: readError } = await supabase.from('products').select('*');
        if (readError) throw readError;
        const existing = (existingList || []).find(p => String(p.id) === String(body.id));
        if (existing) {
          const updatedProduct = {
            ...existing,
            ...(body.stock !== undefined && { stock: Number(body.stock) }),
            ...(body.is_active !== undefined && { is_active: Boolean(body.is_active) }),
            updated_at: new Date().toISOString()
          };
          const { error: saveError } = await supabase.from('products').upsert(updatedProduct);
          if (saveError) throw saveError;
          const { data: allProds, error: listError } = await supabase.from('products').select('*');
          if (listError) throw listError;
          return res.status(200).json({
            success: true,
            message: `Stock de ${existing.name} mis à jour (${updatedProduct.stock}).`,
            product: updatedProduct,
            products: allProds
          });
        }
      }

      // Cas 3 : Ajout ou modification complète d'un produit
      const price = Number(body.price);
      const stock = Number(body.stock);
      const alertThreshold = Number(body.alertThreshold);
      if (typeof body.name !== 'string' || !body.name.trim() || !Number.isSafeInteger(price) || price <= 0
        || !Number.isSafeInteger(stock) || stock < 0
        || (body.alertThreshold !== undefined && (!Number.isSafeInteger(alertThreshold) || alertThreshold < 0))) {
        return res.status(400).json({ error: 'Nom, prix, stock et seuil d’alerte doivent être valides.' });
      }

      const id = body.id || ('prod_' + Date.now());
      const newProduct = {
        id: String(id),
        category: body.category || 'caps',
        name: body.name.trim(),
        desc: String(body.desc || '').trim(),
        price,
        stock,
        alertThreshold: body.alertThreshold === undefined ? 3 : alertThreshold,
        img: body.img || 'assets/casquette (1).png',
        is_active: body.is_active !== false,
        updated_at: new Date().toISOString()
      };

      const { error: saveError } = await supabase.from('products').upsert(newProduct);
      if (saveError) throw saveError;
      const { data: allProds, error: listError } = await supabase.from('products').select('*');
      if (listError) throw listError;

      return res.status(200).json({
        success: true,
        message: `Produit "${newProduct.name}" enregistré avec succès !`,
        product: newProduct,
        products: allProds
      });
    } catch (err) {
      console.error('[products-post] Erreur :', err);
      return res.status(500).json({ error: "Impossible d'enregistrer le produit." });
    }
  }

  if (method === 'DELETE') {
    try {
      const id = req.query.id || (req.body && req.body.id);
      if (!id) {
        return res.status(400).json({ error: 'Identifiant du produit requis.' });
      }

      const { error: deleteError } = await supabase.from('products').delete().eq('id', id);
      if (deleteError) throw deleteError;
      const { data: allProds, error: listError } = await supabase.from('products').select('*');
      if (listError) throw listError;

      return res.status(200).json({
        success: true,
        message: 'Produit supprimé avec succès.',
        id,
        products: allProds
      });
    } catch (err) {
      console.error('[products-delete] Erreur :', err);
      return res.status(500).json({ error: 'Impossible de supprimer le produit.' });
    }
  }

  res.setHeader('Allow', 'GET, POST, DELETE');
  return res.status(405).json({ error: 'Méthode non autorisée.' });
};

module.exports.DEFAULT_PRODUCTS = DEFAULT_PRODUCTS;
