const CATEGORY_ICONS = [
  'shirt',
  'shopping-bag',
  'spray-can',
  'gem',
  'tag',
  'package',
  'sparkles',
  'watch',
  'briefcase',
  'shopping-basket'
];

const DEFAULT_CATEGORIES = [
  {
    id: 'caps',
    name: 'Casquettes',
    description: 'Collection de casquettes de luxe et brodées',
    icon: 'shirt',
    is_active: true,
    is_default: true
  },
  {
    id: 'sacs',
    name: 'Sacs & Maroquinerie',
    description: 'Sacs classiques, bandoulières et cuirs de luxe',
    icon: 'shopping-bag',
    is_active: true,
    is_default: true
  },
  {
    id: 'parfums',
    name: 'Parfums',
    description: 'Fragrances envoûtantes et collections spéciales',
    icon: 'spray-can',
    is_active: true,
    is_default: true
  },
  {
    id: 'chaînette & bijoux',
    name: 'Chaînette & Bijoux',
    description: 'Accessoires, chaînettes et bijoux raffinés',
    icon: 'gem',
    is_active: true,
    is_default: true
  }
];

function slugifyCategory(name) {
  const slug = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'categorie';
}

function sanitizeCategoryFields(body) {
  const name = String(body && body.name || '').trim();
  const description = String(body && body.description || '').trim();
  const icon = String(body && body.icon || '').trim();

  if (!name || name.length > 60) {
    return { error: 'Le nom de la catégorie est obligatoire (60 caractères maximum).' };
  }
  if (description.length > 160) {
    return { error: 'La description ne peut pas dépasser 160 caractères.' };
  }
  if (!CATEGORY_ICONS.includes(icon)) {
    return { error: 'Icône de catégorie invalide.' };
  }
  if (body && body.is_active !== undefined && typeof body.is_active !== 'boolean') {
    return { error: 'La visibilité doit être activée ou désactivée.' };
  }

  return {
    value: {
      name,
      description,
      icon,
      is_active: body && body.is_active !== undefined ? body.is_active : true
    }
  };
}

module.exports = {
  CATEGORY_ICONS,
  DEFAULT_CATEGORIES,
  sanitizeCategoryFields,
  slugifyCategory
};
