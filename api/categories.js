const { supabase } = require('../models/db');
const { verifyAdminRequest } = require('../lib/auth');
const { DEFAULT_CATEGORIES, sanitizeCategoryFields, slugifyCategory } = require('../lib/categories');

async function readCategories() {
  let { data, error } = await supabase.from('categories').select('*').order('name', { ascending: true });
  if (error) return { error };

  if (!data || data.length === 0) {
    const seeded = await supabase.from('categories').upsert(DEFAULT_CATEGORIES).select('*');
    if (seeded.error) return { error: seeded.error };
    data = seeded.data;
  }

  return { categories: data || [] };
}

module.exports = async function handler(req, res) {
  const isAdmin = req.query && req.query.admin === '1';
  const admin = verifyAdminRequest(req);

  if (req.method === 'GET') {
    if (isAdmin && !admin) {
      return res.status(401).json({ error: 'Non authentifié.' });
    }

    try {
      const result = await readCategories();
      if (result.error) {
        console.error('[api/categories] Erreur de lecture :', result.error);
        return res.status(500).json({ error: 'Impossible de récupérer les catégories.' });
      }

      const categories = isAdmin
        ? result.categories
        : result.categories.filter(category => category.is_active);
      return res.status(200).json({ categories });
    } catch (err) {
      console.error('[api/categories] Erreur inattendue :', err);
      return res.status(500).json({ error: 'Erreur serveur.' });
    }
  }

  if (!admin) {
    return res.status(401).json({ error: 'Non authentifié.' });
  }

  try {
    const currentResult = await readCategories();
    if (currentResult.error) {
      console.error('[api/categories] Erreur de lecture :', currentResult.error);
      return res.status(500).json({ error: 'Impossible de récupérer les catégories.' });
    }
    const categories = currentResult.categories;

    if (req.method === 'POST') {
      const result = sanitizeCategoryFields(req.body);
      if (result.error) return res.status(400).json({ error: result.error });

      const id = slugifyCategory(result.value.name);
      if (categories.some(category => category.id === id || slugifyCategory(category.name) === id)) {
        return res.status(409).json({ error: 'Une catégorie avec ce nom existe déjà.' });
      }

      const { data, error } = await supabase
        .from('categories')
        .insert({ id, ...result.value, is_default: false })
        .select('*')
        .single();
      if (error) {
        console.error('[api/categories] Erreur de création :', error);
        return res.status(500).json({ error: 'Impossible de créer la catégorie.' });
      }
      return res.status(201).json({ success: true, category: data });
    }

    if (req.method === 'PUT') {
      const body = req.body || {};
      const id = String(body.id || '').trim();
      const current = categories.find(category => category.id === id);
      if (!current) return res.status(404).json({ error: 'Catégorie introuvable.' });

      const result = sanitizeCategoryFields({
        ...body,
        is_active: body.is_active === undefined ? current.is_active : body.is_active
      });
      if (result.error) return res.status(400).json({ error: result.error });

      const { data, error } = await supabase
        .from('categories')
        .update(result.value)
        .eq('id', id)
        .select('*')
        .single();
      if (error) {
        console.error('[api/categories] Erreur de modification :', error);
        return res.status(500).json({ error: 'Impossible de modifier la catégorie.' });
      }
      return res.status(200).json({ success: true, category: data });
    }

    if (req.method === 'PATCH') {
      const activeCategories = req.body && req.body.activeCategories;
      if (!Array.isArray(activeCategories) || activeCategories.some(id => typeof id !== 'string')) {
        return res.status(400).json({ error: 'La liste des catégories visibles est invalide.' });
      }
      if (activeCategories.some(id => !categories.some(category => category.id === id))) {
        return res.status(400).json({ error: 'Une catégorie sélectionnée est introuvable.' });
      }

      for (const category of categories) {
        const { error } = await supabase
          .from('categories')
          .update({ is_active: activeCategories.includes(category.id) })
          .eq('id', category.id);
        if (error) {
          console.error('[api/categories] Erreur de visibilité :', error);
          return res.status(500).json({ error: 'Impossible de mettre à jour la visibilité.' });
        }
      }
      return res.status(200).json({ success: true, activeCategories });
    }

    if (req.method === 'DELETE') {
      const id = String((req.query && req.query.id) || '').trim();
      const current = categories.find(category => category.id === id);
      if (!current) return res.status(404).json({ error: 'Catégorie introuvable.' });

      const { data: products, error: productsError } = await supabase
        .from('products')
        .select('id')
        .eq('category', id);
      if (productsError) {
        console.error('[api/categories] Erreur de vérification des produits :', productsError);
        return res.status(500).json({ error: 'Impossible de vérifier les produits de cette catégorie.' });
      }
      if (products && products.length > 0) {
        return res.status(409).json({ error: 'Déplacez ou supprimez les produits de cette catégorie avant de la supprimer.' });
      }

      const { error } = await supabase.from('categories').delete().eq('id', id);
      if (error) {
        console.error('[api/categories] Erreur de suppression :', error);
        return res.status(500).json({ error: 'Impossible de supprimer la catégorie.' });
      }
      return res.status(200).json({ success: true, id });
    }
  } catch (err) {
    console.error('[api/categories] Erreur inattendue :', err);
    return res.status(500).json({ error: 'Erreur serveur.' });
  }

  res.setHeader('Allow', 'GET, POST, PUT, PATCH, DELETE');
  return res.status(405).json({ error: 'Méthode non autorisée.' });
};
