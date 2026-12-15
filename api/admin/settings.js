// api/admin/settings.js
// -----------------------------------------------------------------------------
// GET /api/settings ou GET /api/admin/settings : Récupérer les paramètres du site (public/admin)
// POST /api/admin/settings : Mettre à jour les paramètres et la photo/bannière du site (admin)
// -----------------------------------------------------------------------------

const fs = require('fs');
const path = require('path');
const { supabase, isDatabaseConnected } = require('../../models/db');
const { verifyAdminRequest } = require('../../lib/auth');
const LEGACY_DB_FILE = path.join(__dirname, '../../data/db.json');

const DEFAULT_SETTINGS = {
  storeName: 'BELROSE WALLY',
  city: 'Libreville, Gabon',
  whatsappPhone: '+241 77 00 11 22',
  notifyEmail: process.env.ADMIN_NOTIFICATION_EMAIL || 'admin@belrosewally.com',
  orderNotifications: true,
  bannerUrl: 'assets/BARNNIERED.PNG',
  primaryColor: '#ff6469',
  secondaryColor: '#f472b6',
  activeCategories: ['caps', 'sacs', 'parfums', 'chaînette & bijoux'],
  googleAdsEnabled: true,
  googleAdsClientId: '',
  googleAdsSlotId: '',
  featuredProductId: '',
  featuredTitle: 'Article du mois',
  featuredSubtitle: 'Sélection exclusive du moment'
};

async function getSettings() {
  const { data, error } = await supabase
    .from('site_settings')
    .select('*')
    .eq('id', 'store');
  if (error) throw new Error('Impossible de récupérer les paramètres du site.');
  let stored = data && data[0] && data[0].settings;
  if (!stored && !isDatabaseConnected) {
    try {
      const legacy = JSON.parse(fs.readFileSync(LEGACY_DB_FILE, 'utf-8'));
      stored = legacy.settings;
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn('[settings] Lecture de l’ancienne configuration impossible :', err.message);
    }
  }
  return { ...DEFAULT_SETTINGS, ...(stored || {}) };
}

async function saveSettingsToDb(settings) {
  const { error } = await supabase.from('site_settings').upsert({
    id: 'store',
    settings,
    updated_at: new Date().toISOString()
  });
  if (error) throw new Error('Impossible de sauvegarder les paramètres du site.');
}

module.exports = async function handler(req, res) {
  // GET : Accès public ou admin pour charger les paramètres de la boutique
  if (req.method === 'GET') {
    try {
      const admin = verifyAdminRequest(req);
      const settings = await getSettings();
      return res.status(200).json({
        success: true,
        settings,
        adminEmail: admin ? admin.email : undefined
      });
    } catch (err) {
      console.error('[settings-get] Erreur :', err);
      return res.status(503).json({ error: 'Impossible de charger les paramètres du site.' });
    }
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  // POST : Nécessite l'authentification admin
  const admin = verifyAdminRequest(req);
  if (!admin) {
    return res.status(401).json({ error: 'Session non autorisée. Veuillez vous reconnecter.' });
  }

  if (req.method === 'POST') {
    try {
      const current = await getSettings();
      const {
        storeName,
        city,
        whatsappPhone,
        notifyEmail,
        orderNotifications,
        bannerUrl,
        bannerBase64,
        primaryColor,
        secondaryColor,
        googleAdsEnabled,
        googleAdsClientId,
        googleAdsSlotId,
        featuredProductId,
        featuredTitle,
        featuredSubtitle
      } = req.body || {};

      let finalBannerUrl = bannerUrl || current.bannerUrl;

      // Persister l'image avec les paramètres évite de dépendre du système de fichiers éphémère.
      if (bannerBase64 && typeof bannerBase64 === 'string') {
        const matches = bannerBase64.match(/^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/);
        if (matches) {
          if (matches[2].length > 2800000) {
            return res.status(413).json({ error: 'La bannière dépasse la taille maximale autorisée de 2 Mo.' });
          }
          finalBannerUrl = bannerBase64;
        } else if (bannerBase64.startsWith('assets/') || bannerBase64.startsWith('http')) {
          finalBannerUrl = bannerBase64;
        } else {
          return res.status(400).json({ error: 'Format d’image de bannière invalide.' });
        }
      }

      const updated = {
        ...current,
        storeName: storeName !== undefined ? storeName : current.storeName,
        city: city !== undefined ? city : current.city,
        whatsappPhone: whatsappPhone !== undefined ? whatsappPhone : current.whatsappPhone,
        notifyEmail: notifyEmail !== undefined ? notifyEmail : current.notifyEmail,
        orderNotifications: orderNotifications !== undefined ? orderNotifications : current.orderNotifications,
        bannerUrl: finalBannerUrl,
        primaryColor: primaryColor || current.primaryColor || '#ff6469',
        secondaryColor: secondaryColor || current.secondaryColor || '#f472b6',
        activeCategories: req.body.activeCategories !== undefined ? req.body.activeCategories : (current.activeCategories || ['caps', 'sacs', 'parfums', 'chaînette & bijoux']),
        googleAdsEnabled: googleAdsEnabled !== undefined ? Boolean(googleAdsEnabled) : (current.googleAdsEnabled !== undefined ? Boolean(current.googleAdsEnabled) : true),
        googleAdsClientId: googleAdsClientId !== undefined ? String(googleAdsClientId).trim() : (current.googleAdsClientId || ''),
        googleAdsSlotId: googleAdsSlotId !== undefined ? String(googleAdsSlotId).trim() : (current.googleAdsSlotId || ''),
        featuredProductId: featuredProductId !== undefined ? String(featuredProductId).trim() : (current.featuredProductId || ''),
        featuredTitle: featuredTitle !== undefined ? String(featuredTitle).trim() : (current.featuredTitle || 'Article du mois'),
        featuredSubtitle: featuredSubtitle !== undefined ? String(featuredSubtitle).trim() : (current.featuredSubtitle || 'Sélection exclusive du moment')
      };

      await saveSettingsToDb(updated);

      return res.status(200).json({
        success: true,
        message: 'Paramètres du site enregistrés avec succès !',
        settings: updated
      });
    } catch (err) {
      console.error('[settings-post] Erreur :', err);
      return res.status(500).json({ error: 'Erreur lors de la sauvegarde : ' + err.message });
    }
  }

  return res.status(405).json({ error: 'Méthode non autorisée.' });
};
