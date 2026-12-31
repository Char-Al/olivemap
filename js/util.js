/* Olivemap — utilitaires partagés (fonctions pures, aucune dépendance à l'état de l'app) */

// Couleurs/labels par type de propriétaire (particulier = vert, public = bleu).
export const OWNER_COLORS = { mairie: '#4a8fc7', particulier: '#7fb069' };
export const OWNER_LABELS = { mairie: 'Public', particulier: 'Particulier' };

// Libellés d'état d'un arbre (bon / moyen / mauvais).
export const stateLabels = { 'bon': 'Bon état', 'moyen': 'Moyen', 'mauvais': 'Mauvais état' };

// Échappement HTML — utilisé partout où l'on injecte une valeur dans innerHTML.
export const esc = (t) => String(t).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

// Rendement 1→3 affiché en points (●●○).
export function productionDots(n) {
  const v = Math.min(Math.max(parseInt(n, 10) || 0, 1), 3);
  return `<span class="prod-dots" title="Rendement : ${v}/3">${'\u25CF'.repeat(v)}${'\u25CB'.repeat(3 - v)}</span>`;
}

// Badge « Particulier » / « Public » (popups et liste).
export function ownerBadge(type) {
  const key = type === 'mairie' ? 'mairie' : 'particulier';
  return `<span class="state-badge owner-${key}">${OWNER_LABELS[key]}</span>`;
}
