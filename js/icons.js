/* Olivemap — icônes des marqueurs d'arbres (Leaflet DivIcon + cache par état visuel) */

import { OWNER_COLORS } from './util.js?v=118';

function oliveGlyphs(prod) {
  const S = 12;
  if (prod >= 3) {
    return `<text x="10.5" y="16.5" text-anchor="middle" font-size="${S}">🫒</text>
      <text x="23.5" y="16.5" text-anchor="middle" font-size="${S}">🫒</text>
      <text x="17" y="27" text-anchor="middle" font-size="${S}">🫒</text>`;
  }
  if (prod === 2) {
    return `<text x="10.5" y="21" text-anchor="middle" font-size="${S}">🫒</text>
      <text x="23.5" y="21" text-anchor="middle" font-size="${S}">🫒</text>`;
  }
  return `<text x="17" y="21" text-anchor="middle" font-size="${S}">🫒</text>`;
}

// Cache des icônes : il n'existe que ~20 combinaisons visuelles (type × statut × ramassé ×
// pas_cueillette × rendement), pas 1035 — on partage une seule instance de L.divIcon par état
// au lieu d'en reconstruire une par arbre à chaque rendu (Leaflet duplique le DOM par marqueur).
const iconCache = new Map();

export function markerIcon(props) {
  const color = OWNER_COLORS[props.type] || '#7fb069';
  const pending = props.statut === 'attente';
  const prod = Math.min(Math.max(parseInt(props.production, 10) || 1, 1), 3);
  const key = `${props.type || ''}|${pending ? 1 : 0}|${props.ramasse ? 1 : 0}|${props.pas_cueillette ? 1 : 0}|${prod}`;
  const cached = iconCache.get(key);
  if (cached) return cached;
  const icon = L.divIcon({
    className: 'tree-marker',
    html: `<div class="tree-icon${pending ? ' pending' : ''}${props.ramasse ? ' done' : ''}${props.pas_cueillette ? ' no-pick' : ''}"><svg viewBox="0 0 34 46" xmlns="http://www.w3.org/2000/svg">
      <path d="M17 2C9.8 2 4 7.8 4 15c0 5.5 3.2 9.4 6.5 12.8L17 44l6.5-16.2C26.8 24.4 30 20.5 30 15 30 7.8 24.2 2 17 2z" fill="#2e3b31" stroke="${color}" stroke-width="2"/>
      <circle cx="17" cy="38" r="2.4" fill="${color}"/>
      ${oliveGlyphs(prod)}
    </svg></div>`,
    iconSize: [34, 46],
    iconAnchor: [17, 44],
    popupAnchor: [0, -44],
  });
  iconCache.set(key, icon);
  return icon;
}
