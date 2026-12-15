(function () {
  const STATUS_LABELS = {
    en_attente: 'En attente',
    en_preparation: 'En préparation',
    confirmee: 'En préparation',
    en_livraison: 'En livraison',
    livree: 'Livré',
    annulee: 'Annulé',
    brouillon: 'Brouillon',
    publie: 'Publié'
  };

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function money(n) {
    return Number(n || 0).toLocaleString('fr-FR') + ' FCFA';
  }

  function statusLabel(status) {
    return STATUS_LABELS[status] || 'En attente';
  }

  function statusClass(status) {
    const key = status === 'confirmee' ? 'en_preparation' : (status || 'en_attente');
    return 'br-badge br-badge--' + key;
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  }

  function icons() {
    if (window.lucide && typeof lucide.createIcons === 'function') {
      lucide.createIcons();
    }
  }

  function icon(name, extraClass) {
    return '<i data-lucide="' + escapeHtml(name) + '" class="br-icon ' + (extraClass || '') + '" stroke-width="1.75"></i>';
  }

  window.Belrose = {
    escapeHtml,
    money,
    statusLabel,
    statusClass,
    formatDate,
    icons,
    icon
  };
})();
