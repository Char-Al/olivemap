/* Olivemap — application (vanilla JS + Leaflet + Supabase) */
//
// SOMMAIRE (les sections sont bannerees plus bas dans le fichier) :
//   1. Configuration & projets actifs (projets/, ?projet=)
//   2. Carte, cluster & zone
//   3. Icônes des marqueurs
//   4. Popup d'un arbre (contenu HTML)
//   5. Filtrage & rendu de la carte
//   6. Toast & chargement des données
//   7. Interactions carte (légende, ➕, localiser, recherche d'adresse, appui long)
//   8. Points logistiques (POI)
//   9. Formulaire (proposition / édition d'un arbre, photo)
//  10. Admin : état connecté & comptes
//  11. Participations & jours de cueillette
//  12. Menus, footer, partage & bascule de projet
//  13. Admin : panneau, jours & feuille d'équipe
//  14. Démarrage (boot, ouverture d'un arbre)
//  15. Installation PWA & service worker

/* ------------------------------------------------------------
   § 1 — CONFIGURATION & PROJETS ACTIFS
   ------------------------------------------------------------ */
// Configuration des projets : dossier projets/ (projets.json = index, <id>.json = config complete).
// Ce fichier est un module ES : le top-level await attend la config avant de demarrer l'app.
// Cache-buster des configs projets/ — à incrémenter en même temps que les refs ?v= de index.html/sw.js.
const PROJETS_V = '?v=115';
const PROJETS_INDEX = await (await fetch('./projets/projets.json' + PROJETS_V)).json();
const PROJETS = PROJETS_INDEX.projets;
const DEFAULT_PROJET = PROJETS_INDEX.defaut || 'claret';
function pickProjetId() {
  const want = new URLSearchParams(location.search).get('projet');
  const remembered = localStorage.getItem('olivemap_projet');
  return (want && PROJETS[want]) ? want : ((remembered && PROJETS[remembered]) ? remembered : DEFAULT_PROJET);
}
const PROJET_ID = pickProjetId();
localStorage.setItem('olivemap_projet', PROJET_ID);
const PROJET = await (await fetch('./projets/' + PROJET_ID + '.json' + PROJETS_V)).json();
// URL de l'app pour le partage, avec le projet courant si ce n'est pas le projet par defaut
function appUrl(extra) {
  const u = new URL(location.origin + location.pathname);
  if (PROJET.id !== DEFAULT_PROJET) u.searchParams.set('projet', PROJET.id);
  if (extra) Object.entries(extra).forEach(([k, v]) => u.searchParams.set(k, v));
  return u.href;
}
const DEFAULT_VIEW = { center: PROJET.center, zoom: PROJET.zoom };
const OWNER_COLORS = { mairie: '#4a8fc7', particulier: '#7fb069' };
const OWNER_LABELS = { mairie: 'Public', particulier: 'Particulier' };
// Échappement HTML — utilisé partout où l'on injecte une valeur dans innerHTML.
const esc = (t) => String(t).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
const POI = {
  eau: { emoji: '💧', label: "Point d'eau" },
  wc: { emoji: '🚻', label: 'WC' },
  parking: { emoji: '🚗', label: 'Parking' },
  accueil: { emoji: '🏠', label: 'Accueil / consignes' },
  pesee: { emoji: '⚖️', label: 'Pesée' },
};
const ADMIN_EMAIL_DOMAIN = PROJET.adminDomain;
const ZONE = PROJET.zoneFallback ? { lat: PROJET.zoneFallback.lat, lng: PROJET.zoneFallback.lng, km: PROJET.zoneFallback.km } : null;
const SUPABASE_URL = PROJET.supabaseUrl;
const SUPABASE_PUBLISHABLE_KEY = PROJET.publishableKey;
let sb = null;
try {
  if (typeof supabase !== 'undefined') sb = supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
} catch (e) { sb = null; }

/* ------------------------------------------------------------
   § 2 — CARTE, CLUSTER & ZONE
   ------------------------------------------------------------ */
const map = L.map('map', { zoomControl: false }).setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom);
L.control.zoom({ position: 'bottomright' }).addTo(map);
// Mobile : la barre d'adresse qui apparaît/disparaît (navigation, retour d'un changement
// de projet, rotation) change la hauteur du viewport — on recalcule la taille interne de
// la carte, sinon les tuiles/controles peuvent rester à une ancienne dimension.
window.addEventListener('resize', () => map.invalidateSize());
window.addEventListener('orientationchange', () => setTimeout(() => map.invalidateSize(), 250));
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => map.invalidateSize());

// Regroupement des arbres proches (Leaflet.markercluster) : 1000+ marqueurs restent fluides.
// Dès le zoom 17 les arbres s'affichent tous individuellement (disableClusteringAtZoom) —
// c'est aussi le zoom d'arrivée du vol depuis la liste, donc les popups s'ouvrent toujours.
const clusterGroup = (typeof L.markerClusterGroup === 'function') ? L.markerClusterGroup({
  showCoverageOnHover: false,
  maxClusterRadius: 45,
  spiderfyOnMaxZoom: true,
  disableClusteringAtZoom: 17,
  animateAddingMarkers: false,
}) : L.layerGroup(); // filet de sécurité : plugin absent (CDN bloqué) → l'app reste utilisable
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> \u00b7 <a href="https://leafletjs.com/">Leaflet</a> \u00b7 contour: <a href="https://geoservices.ign.fr/adminexpress">IGN</a>'
}).addTo(map);
// Important : attacher le cluster APRES la couche de tuiles — markercluster exige un
// maxZoom fini sur la carte (throw "Map has no maxZoom specified" sinon → écran noir).
map.addLayer(clusterGroup);
const zoneStyle = { color: '#ffb020', weight: 3, dashArray: '10 8', fillOpacity: 0.05 };
let zonePoly = null;
let zoneLayer = ZONE ? L.circle([ZONE.lat, ZONE.lng], {
  radius: ZONE.km * 1000,
  color: zoneStyle.color, weight: zoneStyle.weight, dashArray: zoneStyle.dashArray, fillOpacity: zoneStyle.fillOpacity,
}).addTo(map) : null; // projet sans restriction geo : aucun contour affiche
if (PROJET.limite) {
  fetch(PROJET.limite).then((r) => r.json()).then((data) => {
    const f = (data.features || [])[0];
    if (!f || !f.geometry || !f.geometry.coordinates) return;
    zonePoly = f.geometry.coordinates;
    map.removeLayer(zoneLayer);
    zoneLayer = L.polygon(zonePoly.map((ring) => ring.map((c) => [c[1], c[0]])), zoneStyle).addTo(map);
  }).catch(() => { /* le cercle 3 km reste affiché */ });
}

function inRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inZone(lng, lat) {
  if (!PROJET.limite && !PROJET.zoneFallback) return true; // projet sans restriction geographique
  if (!zonePoly) return ZONE ? map.distance([lat, lng], [ZONE.lat, ZONE.lng]) <= ZONE.km * 1000 : true;
  if (!inRing(lng, lat, zonePoly[0])) return false;
  for (let i = 1; i < zonePoly.length; i++) { if (inRing(lng, lat, zonePoly[i])) return false; }
  return true;
}

/* ------------------------------------------------------------
   § 3 — ICÔNES DES MARQUEURS
   ------------------------------------------------------------ */
const stateLabels = { 'bon': 'Bon état', 'moyen': 'Moyen', 'mauvais': 'Mauvais état' };
let markers = [];
let addMode = false;
let didFitView = false;
let allFeatures = []; // arbres charges (assigne dans load()) — declare pour eviter une course avec loadPois()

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
function markerIcon(props) {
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

function productionDots(n) {
  const v = Math.min(Math.max(parseInt(n, 10) || 0, 1), 3);
  return `<span class="prod-dots" title="Rendement : ${v}/3">${'\u25CF'.repeat(v)}${'\u25CB'.repeat(3 - v)}</span>`;
}

function ownerBadge(type) {
  const key = type === 'mairie' ? 'mairie' : 'particulier';
  return `<span class="state-badge owner-${key}">${OWNER_LABELS[key]}</span>`;
}

/* ------------------------------------------------------------
   § 4 — POPUP D'UN ARBRE (CONTENU HTML)
   ------------------------------------------------------------ */
function popupHtml(props, coords) {
  const rows = [];
  const actPending = props.statut === 'attente' && isAdminUser;
  const adminRow = (isAdminUser && props.id) ? `<div class="popup-actions"><button class="mini edit" data-act="edit">✏️ Modifier</button>${props.statut === 'valide' ? `<button class="mini edit" data-act="done">${props.ramasse ? '↩️ À ramasser' : '✔️ Ramassé'}</button>${props.pas_cueillette ? '<button class="mini edit" data-act="reprise">✅ Reprise de la cueillette</button>' : '<button class="mini no" data-act="nopick">🚫 Pas cette année</button>'}<button class="mini edit" data-act="unval">⏳ Remettre en attente</button><button class="mini no" data-act="del">🗑 Supprimer</button>` : ''}</div>` : '';
  const geoLink = coords
    ? `<a class="mini edit" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${coords[1]},${coords[0]}">🧭 Itinéraire</a>`
    : '';
  const shareRow = props.id && props.statut === 'valide'
    ? `<div class="popup-actions"><button class="mini edit" data-share>🔗 Partager l'arbre</button>${geoLink}</div>`
    : '';
  const tech = isAdminUser ? rows : [];
  if (!isAdminUser && props.espece) tech.push(['Esp\u00e8ce', esc(props.espece)]);
  if (props.statut === 'attente') rows.push(['Validation', '\u23f3 En attente \u2014 visible des admins uniquement']);
  if (props.type || props.production) {
    rows.push([
      'Propriétaire',
      `${props.type ? ownerBadge(props.type) : ''}` +
      `${props.type && props.production ? ' ' : ''}` +
      `${props.production ? productionDots(props.production) : ''}`,
    ]);
  }
  if (props.hauteur_m) tech.push(['Hauteur', `${props.hauteur_m} m`]);
  if (props.circonference_cm) tech.push(['Circonférence', `${props.circonference_cm} cm`]);
  if (props.annee_plantation) tech.push(['Planté en', props.annee_plantation]);
  if (props.etat) {
    const key = String(props.etat).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    tech.push(['État', `<span class="state-badge state-${key}">${stateLabels[key] || esc(props.etat)}</span>`]);
  }
  if (props.pas_cueillette) rows.push(['Cueillette', '🚫 Pas cette année']);
  else if (props.ramasse) rows.push(['Cueillette', '✅ Ramassé']);
  if (props.jour) rows.push([
    'Jour',
    `${dayEmoji(props.jour)} ${dayLabel(props.jour)}`,
  ]);
  const mat = [
    props.besoin_echelle ? '🪜 Échelle' : null,
    props.besoin_caisses ? '🧺 Caisses' : null,
    props.besoin_rateau ? '🪮 Râteau' : null,
    props.besoin_bache ? '🥅 Bâche ou filet' : null,
  ].filter(Boolean);
  if (mat.length) rows.push(['Matériel', mat.join(' · ')]);
  if (props.kids_friendly) rows.push(['Famille', '👶 Adapté aux enfants']);
  if (props.acces_pieton) rows.push(['Accès', '🚶 🚷 Piéton uniquement']);
  for (const [k, v] of Object.entries(props)) {
    if (!['nom', 'espece', 'hauteur_m', 'circonference_cm', 'annee_plantation', 'etat', 'notes', 'photo', 'emoji', 'type', 'production', 'kids_friendly', 'acces_pieton', 'statut', 'id', 'jour', 'besoin_echelle', 'besoin_caisses', 'besoin_rateau', 'besoin_bache'].includes(k) && v != null && v !== '') {
      tech.push([esc(k), esc(String(v))]);
    }
  }
  return `<div class="popup">
    <h3>${props.emoji ? esc(props.emoji) : (actPending ? '⏳' : '🫒')} ${esc(props.nom || 'Sans nom')}${actPending ? ' <span class="badge-wait">En attente</span>' : ''}</h3>
    ${isAdminUser && props.espece ? `<div class="species">${esc(props.espece)}</div>` : ''}
    ${props.photo ? `<img src="${esc(props.photo)}" alt="${esc(props.nom || '')}" onerror="this.style.display='none'"/>` : ''}
    ${rows.length ? `<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : ''}
    ${props.notes ? `<div class="notes">${esc(props.notes)}</div>` : ''}
    ${!isAdminUser && tech.length ? `<details class="popup-details"><summary>\u2139\ufe0f Détails</summary><dl>${tech.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></details>` : ''}
    ${props.id && props.statut !== 'attente' && props.jour ? '<div class="part-zone" data-part></div>' : ''}
    ${actPending ? `
      <div class="popup-actions"><button class="mini ok" data-act="ok">\u2705 Valider</button><button class="mini no" data-act="no">\u{1F5D1} Rejeter</button></div>` : ''}
    ${adminRow}
    ${shareRow}
  </div>`;
}

/* ------------------------------------------------------------
   § 5 — FILTRAGE & RENDU DE LA CARTE
   ------------------------------------------------------------ */
function visibleFeatures() {
  const showM = document.getElementById('legend-mairie').classList.contains('active');
  const showP = document.getElementById('legend-particulier').classList.contains('active');
  const op = document.getElementById('btn-filter-open').classList.contains('active');
  return allFeatures.filter((f) => {
    const p = f.properties || {};
    if (p.type === 'mairie' && !showM) return false;
    if (p.type === 'particulier' && !showP) return false;
    if (dayFilter && p.jour !== dayFilter) return false;
    if (op) {
      if (p.statut === 'attente') return false;
      if (p.ramasse || p.pas_cueillette) return false;
    }
    return true;
  });
}

// Branche les boutons d'action du popup d'un arbre (valider/rejeter une proposition,
// éditer, ramassé, pas de cueillette, supprimer, partager, participations).
// Appelé à la création de chaque marqueur ; le HTML du popup est construit à la volée par popupHtml().
function wirePopupActions(marker, f) {
  marker.on('popupopen', () => {
    const el = marker.getPopup().getElement();
    if (!el) return;
    const act = async (kind) => {
      const id = f.properties.id;
      if (kind === 'ok') {
        const { error } = await sb.from('arbres').update({ statut: 'valide' }).eq('id', id);
        if (error) { toast('\u26a0\ufe0f ' + error.message, false); return; }
        toast(`\u2705 « ${esc(f.properties.nom)} » validé \u2014 il appara\u00eet désormais pour tout le monde.`);
      } else {
        const { error } = await sb.from('arbres').delete().eq('id', id);
        if (error) { toast('\u26a0\ufe0f ' + error.message, false); return; }
        toast(`\u{1F5D1} Proposition « ${esc(f.properties.nom)} » rejetée.`);
      }
      marker.closePopup();
      if (typeof loadAdminPanel === 'function' && isAdminUser) loadAdminPanel();
      await load();
    };
    const ok = el.querySelector('[data-act="ok"]');
    const no = el.querySelector('[data-act="no"]');
    if (ok) ok.addEventListener('click', () => act('ok'));
    if (no) no.addEventListener('click', () => act('no'));
    const btnEdit = el.querySelector('[data-act="edit"]');
    if (btnEdit) btnEdit.addEventListener('click', () => { marker.closePopup(); startEdit(f.properties, f.geometry.coordinates); });
    const btnUnval = el.querySelector('[data-act="unval"]');
    if (btnUnval) btnUnval.addEventListener('click', async () => {
      const { error } = await sb.from('arbres').update({ statut: 'attente' }).eq('id', f.properties.id);
      if (error) { toast('⚠️ ' + error.message, false); return; }
      marker.closePopup();
      toast(`⏳ « ${esc(f.properties.nom)} » remis en attente — visible des admins uniquement.`);
      await load();
    });
    const btnDone = el.querySelector('[data-act="done"]');
    if (btnDone) btnDone.addEventListener('click', async () => {
      const v = !f.properties.ramasse;
      const { error } = await sb.from('arbres').update({ ramasse: v }).eq('id', f.properties.id);
      if (error) { toast('⚠️ ' + error.message, false); return; }
      marker.closePopup();
      toast(v ? `✅ « ${esc(f.properties.nom)} » marqué ramassé.` : `↩️ « ${esc(f.properties.nom)} » à nouveau à faire.`);
      await load();
      if (isAdminUser) loadAdminPanel();
      openTreeById(f.properties.id);
    });
    const btnNopick = el.querySelector('[data-act="nopick"]');
    if (btnNopick) btnNopick.addEventListener('click', async () => {
      const { error } = await sb.from('arbres').update({ pas_cueillette: true }).eq('id', f.properties.id);
      if (error) { toast('⚠️ ' + error.message, false); return; }
      marker.closePopup();
      toast(`🚫 « ${esc(f.properties.nom)} » — pas de cueillette cette année.`);
      await load();
      if (isAdminUser) loadAdminPanel();
      openTreeById(f.properties.id);
    });
    const btnReprise = el.querySelector('[data-act="reprise"]');
    if (btnReprise) btnReprise.addEventListener('click', async () => {
      const { error } = await sb.from('arbres').update({ pas_cueillette: false }).eq('id', f.properties.id);
      if (error) { toast('⚠️ ' + error.message, false); return; }
      marker.closePopup();
      toast(`✅ « ${esc(f.properties.nom)} » de nouveau à la cueillette.`);
      await load();
      if (isAdminUser) loadAdminPanel();
      openTreeById(f.properties.id);
    });
    const btnDel = el.querySelector('[data-act="del"]');
    if (btnDel) btnDel.addEventListener('click', async () => {
      const { error } = await sb.from('arbres').delete().eq('id', f.properties.id);
      if (error) { toast('⚠️ ' + error.message, false); return; }
      marker.closePopup();
      toast(`🗑 « ${esc(f.properties.nom)} » supprimé.`);
      await load();
    });
    const pz = el.querySelector('[data-part]');
    if (pz) loadParticipations(f.properties.id, pz, f.properties.jour);
    const sh = el.querySelector('[data-share]');
    if (sh) sh.addEventListener('click', () => {
      const link = appUrl({ arbre: f.properties.id });
      navigator.clipboard.writeText(link)
        .then(() => toast('🔗 Lien copié \u2014 colle-le pour partager cet arbre.'))
        .catch(() => toast(link, false));
    });
  });
}

function render() {
  clusterGroup.clearLayers();
  markers = [];
  const toAdd = [];
  const feats = visibleFeatures();
  feats.forEach((f) => {
    const marker = L.marker([f.geometry.coordinates[1], f.geometry.coordinates[0]], { icon: markerIcon(f.properties || {}) });
    marker.bindPopup(() => popupHtml(f.properties, f.geometry.coordinates), { maxWidth: 280 });
    if (f.properties && f.properties.id) wirePopupActions(marker, f);
    marker.bindTooltip(`${((f.properties || {}).pas_cueillette ? '🚫 ' : '')}${((f.properties || {}).statut === 'attente' ? '⏳ ' : '')}${esc(f.properties.nom || 'Arbre')} ${(f.properties || {}).production ? productionDots(f.properties.production) : ''}`, { direction: 'top', offset: [0, -44] });
    markers.push({ marker, f });
    toAdd.push(marker);
  });
  // Ajout en un seul appel : des centaines de fois plus rapide que marker par marker
  if (clusterGroup.addLayers) clusterGroup.addLayers(toAdd, { chunkedLoading: true });
  else toAdd.forEach((m) => m.addTo(clusterGroup));
  updateLegendCounts();
  updatePendingAlert();
  updateJourSummary();
}

function updateLegendCounts() {
  const cnt = (t) => allFeatures.filter((f) => (f.properties || {}).type === t).length;
  const cp = document.getElementById('legend-particulier');
  if (cp) cp.innerHTML = '<span class="swatch" style="background:#7fb069"></span>Particulier (' + cnt('particulier') + ')';
  const cm = document.getElementById('legend-mairie');
  if (cm) cm.innerHTML = '<span class="swatch" style="background:#4a8fc7"></span>Public (' + cnt('mairie') + ')';
  const lp = document.getElementById('legend-poi');
  const mpt = document.getElementById('map-poi-toggle');
  if (mpt) mpt.style.display = poiMarkers.length ? '' : 'none';
  if (lp) {
    lp.style.display = poiMarkers.length ? '' : 'none';
    lp.innerHTML = '<span class="swatch-poi">🧰</span>Logistique (' + poiMarkers.length + ')';
    lp.classList.toggle('active', poiVisible);
  }
}

function updatePendingAlert() {
  const b = document.getElementById('pending-badge');
  const n = isAdminUser ? allFeatures.filter((f) => (f.properties || {}).statut === 'attente').length : 0;
  if (b) { b.textContent = n ? String(n) : ''; b.style.display = n ? 'inline-flex' : 'none'; }
  const lp = document.getElementById('legend-pending');
  if (lp) lp.style.display = n ? 'flex' : 'none';
}

/* ------------------------------------------------------------
   § 6 — TOAST & CHARGEMENT DES DONNÉES
   ------------------------------------------------------------ */
function toast(html, autohide = true) {
  const el = document.getElementById('toast');
  el.innerHTML = html + '<button type="button" class="toast-close" title="Fermer" aria-label="Fermer">\u2715</button>';
  el.classList.add('visible');
  el.querySelector('.toast-close').addEventListener('click', () => el.classList.remove('visible'));
  if (toast._t) { clearTimeout(toast._t); toast._t = null; }
  if (autohide) toast._t = setTimeout(() => el.classList.remove('visible'), 6000);
}

function rowToFeature(r) {
  const p = {};
  const props = ['id', 'nom', 'type', 'production', 'espece', 'hauteur_m', 'circonference_cm', 'annee_plantation', 'etat', 'photo', 'notes', 'kids_friendly', 'acces_pieton', 'statut', 'jour', 'ramasse', 'besoin_echelle', 'besoin_caisses', 'besoin_rateau', 'besoin_bache', 'pas_cueillette'];
  props.forEach((k) => {
    if (r[k] !== null && r[k] !== undefined && r[k] !== '' && r[k] !== false) {
      p[k] = (k === 'hauteur_m' || k === 'circonference_cm') ? Number(r[k]) : r[k];
    }
  });
  return { type: 'Feature', properties: p, geometry: { type: 'Point', coordinates: [Number(r.lng), Number(r.lat)] } };
}

async function load() {
  const features = [];
  let baseOk = false;
  if (sb) {
    try {
      const { data: rows, error } = await sb.from('arbres').select('*');
      if (!error && Array.isArray(rows)) {
        rows.forEach((r) => features.push(rowToFeature(r)));
        baseOk = true;
      }
    } catch (e) { /* base inaccessible */ }
  }
  if (baseOk && !features.length && PROJET.fallback) {
    baseOk = false; // base joignable mais vide : on affiche la copie de sauvegarde
  }
  if (!baseOk) {
    try {
      const res = await fetch(PROJET.fallback);
      const data = await res.json();
      features.push(...(data.features || []).filter((f) => f.geometry && f.geometry.type === 'Point'));
      if (sb) toast('⚠️ Base vide ou injoignable — affichage de la copie de sauvegarde (lecture seule).', false);
    } catch (e) { /* aucune source disponible */ }
  }

  allFeatures = features;

  if (!didFitView) {
    if (allFeatures.length === 1) {
      map.setView([allFeatures[0].geometry.coordinates[1], allFeatures[0].geometry.coordinates[0]], 16);
    } else if (allFeatures.length > 1) {
      map.fitBounds(L.latLngBounds(allFeatures.map((f) => [f.geometry.coordinates[1], f.geometry.coordinates[0]])).pad(0.25));
    }
    didFitView = true;
  }

  render();
  loadJourSummary();
}

/* ------------------------------------------------------------
   § 7 — INTERACTIONS CARTE (légende, +, localiser, recherche, appui long)
   ------------------------------------------------------------ */
document.getElementById('legend-particulier').addEventListener('click', () => {
  document.getElementById('legend-particulier').classList.toggle('active');
  render();
});
document.getElementById('legend-mairie').addEventListener('click', () => {
  document.getElementById('legend-mairie').classList.toggle('active');
  render();
});
let poiVisible = true;
function togglePoi() {
  poiVisible = !poiVisible;
  const mt = document.getElementById('map-poi-toggle');
  if (mt) mt.classList.toggle('active', poiVisible);
  document.getElementById('legend-poi').classList.toggle('active', poiVisible);
  poiMarkers.forEach((m) => { if (poiVisible) m.addTo(map); else map.removeLayer(m); });
  render();
}
document.getElementById('legend-poi').addEventListener('click', togglePoi);
const mapPoiToggle = document.getElementById('map-poi-toggle');
if (mapPoiToggle) mapPoiToggle.addEventListener('click', togglePoi);

document.getElementById('btn-add').addEventListener('click', () => {
  hideModal();
  toggleAdd(true);
});

document.getElementById('btn-filter-open').addEventListener('click', () => {
  document.getElementById('btn-filter-open').classList.toggle('active');
  render();
});

document.getElementById('btn-locate').addEventListener('click', () => {
  map.locate({ setView: true, maxZoom: 16 });
});
map.on('locationfound', () => toast('📍 Position trouvée.'));
map.on('locationerror', () => toast('⚠️ Localisation impossible (autorisation refusée ?).'));

// --- Recherche d'adresse (Photon / komoot, données © OpenStreetMap) ---
const searchInput = document.getElementById('search-input');
const searchResults = document.getElementById('search-results');
let searchSeq = 0;
let searchTimer = null;
let searchMarker = null;

function closeSearch() {
  searchResults.hidden = true;
  searchResults.innerHTML = '';
}

function clearSearchMarker() {
  if (searchMarker) { map.removeLayer(searchMarker); searchMarker = null; }
}

function searchLabel(p) {
  const main = [p.housenumber, p.street || p.name].filter(Boolean).join(' ') || p.name || p.city || 'Résultat';
  const sub = [p.postcode, p.city || p.district, p.state, p.country].filter(Boolean).join(', ');
  return [main, sub];
}

async function runSearch(q) {
  const seq = ++searchSeq;
  const u = new URL('https://photon.komoot.io/api/');
  u.searchParams.set('q', q);
  u.searchParams.set('lang', 'fr');
  u.searchParams.set('limit', '6');
  u.searchParams.set('lat', PROJET.center[0]);
  u.searchParams.set('lon', PROJET.center[1]);
  try {
    const res = await fetch(u);
    const data = await res.json();
    if (seq !== searchSeq) return; // une requête plus récente est passée
    searchResults.innerHTML = '';
    const feats = (data.features || []).filter((f) => f.geometry && Array.isArray(f.geometry.coordinates));
    if (!feats.length) {
      searchResults.innerHTML = '<button type="button" disabled>Aucun résultat</button>';
    } else {
      feats.forEach((f) => {
        const [main, sub] = searchLabel(f.properties || {});
        const b = document.createElement('button');
        b.type = 'button';
        const sMain = document.createElement('span');
        sMain.className = 'sr-main';
        sMain.textContent = main;
        b.appendChild(sMain);
        if (sub) {
          const sSub = document.createElement('span');
          sSub.className = 'sr-sub';
          sSub.textContent = sub;
          b.appendChild(sSub);
        }
        b.addEventListener('click', () => {
          closeSearch();
          const [lng, lat] = f.geometry.coordinates;
          clearSearchMarker();
          searchMarker = L.marker([lat, lng], {
            icon: L.divIcon({ className: 'search-pin', html: '🔎', iconSize: [24, 24], iconAnchor: [12, 22] }),
          }).addTo(map);
          map.flyTo([lat, lng], 16, { duration: 1.2 });
          searchInput.blur();
        });
        searchResults.appendChild(b);
      });
    }
    searchResults.hidden = false;
  } catch (e) {
    if (seq === searchSeq) {
      searchResults.innerHTML = '<button type="button" disabled>Recherche indisponible</button>';
      searchResults.hidden = false;
    }
  }
}

searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const q = searchInput.value.trim();
  if (q.length < 3) { closeSearch(); clearSearchMarker(); return; }
  searchTimer = setTimeout(() => runSearch(q), 400);
});
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeSearch(); searchInput.blur(); }
});
document.addEventListener('click', (e) => {
  if (e.target && e.target.closest && e.target.closest('#search-wrap')) return;
  closeSearch();
});

const addBadge = document.getElementById('add-badge');
function toggleAdd(on) {
  addMode = on === undefined ? !addMode : on;
  addBadge.classList.toggle('visible', addMode);
  document.getElementById('map').style.cursor = addMode ? 'crosshair' : '';
}
let addModeTarget = 'propose';

function openFormAt() {
  const [lng, lat] = pendingCoords;
  addModeTarget = 'propose';
  setFormMode('propose');
  document.getElementById('coords').textContent = `[${lng.toFixed(6)}, ${lat.toFixed(6)}]`;
  document.getElementById('form-err').classList.remove('visible');
  showStep('form');
}

function beginAddAt(latlng) {
  if (!inZone(latlng.lng, latlng.lat)) {
    toast('⚠️ Hors du territoire de ' + PROJET.nom + ' — les propositions sont limitées à ce territoire.', false);
    return;
  }
  pendingCoords = [latlng.lng, latlng.lat];
  if (isAdminUser) {
    showStep('choice');
    return;
  }
  openFormAt();
}

const btnChoiceArbre = document.getElementById('btn-choice-arbre');
if (btnChoiceArbre) btnChoiceArbre.addEventListener('click', () => openFormAt());

const btnChoicePoi = document.getElementById('btn-choice-poi');
if (btnChoicePoi) btnChoicePoi.addEventListener('click', () => {
  fillPoiType();
  pendingPoi = pendingCoords;
  pendingCoords = null;
  document.getElementById('poi-coords').textContent = `[${pendingPoi[0].toFixed(6)}, ${pendingPoi[1].toFixed(6)}]`;
  document.getElementById('p-type').value = 'eau';
  showStep('poi');
});


const LONG_PRESS_MS = 500;
let pressTimer = null;
let pressStart = null;
let touchPointers = 0;
const mapEl = document.getElementById('map');

function cancelPress() {
  if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
  pressStart = null;
}

mapEl.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  touchPointers++;
  if (touchPointers > 1) { cancelPress(); return; }
  const rect = mapEl.getBoundingClientRect();
  const cp = L.point(e.clientX - rect.left, e.clientY - rect.top);
  pressStart = [e.clientX, e.clientY];
  pressTimer = setTimeout(() => {
    pressTimer = null;
    beginAddAt(map.containerPointToLatLng(cp));
  }, LONG_PRESS_MS);
});
mapEl.addEventListener('pointermove', (e) => {
  if (!pressTimer || !pressStart) return;
  if (Math.hypot(e.clientX - pressStart[0], e.clientY - pressStart[1]) > 10) cancelPress();
});
mapEl.addEventListener('pointerup', (e) => {
  if (touchPointers > 0) touchPointers--;
  cancelPress();
});
mapEl.addEventListener('pointercancel', (e) => {
  if (touchPointers > 0) touchPointers--;
  cancelPress();
});
map.on('contextmenu', (e) => beginAddAt(e.latlng));
addBadge.addEventListener('click', () => {
  toggleAdd(false);
});

/* ------------------------------------------------------------
   § 8 — POINTS LOGISTIQUES (POI)
   ------------------------------------------------------------ */
let poiMarkers = [];

function fillPoiType() {
  const sel = document.getElementById('p-type');
  if (!sel || sel.options.length) return;
  sel.innerHTML = Object.entries(POI).map(([k, v]) => `<option value="${k}">${v.emoji} ${esc(v.label)}</option>`).join('');
}

function poiIcon(p) {
  const info = POI[p.type] || { emoji: '📍' };
  return L.divIcon({
    className: 'tree-marker',
    html: `<div class="poi-pin">${info.emoji}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -16],
  });
}

function poiPopupHtml(p) {
  const info = POI[p.type] || { emoji: '📍', label: p.type };
  return `<div class="popup">
    <h3>${info.emoji} ${esc(info.label)}</h3>
    <dl><dt>Type</dt><dd>Point logistique</dd></dl>
    ${isAdminUser && p.id ? `<div class="popup-actions"><button class="mini no" data-pdel="${p.id}">🗑 Supprimer</button></div>` : ''}
  </div>`;
}

async function loadPois() {
  if (!sb) return;
  let rows = null;
  try {
    const { data, error } = await sb.from('pois').select('*').order('cree_le');
    if (!error) rows = data || [];
  } catch (e) { rows = null; }
  if (!rows) return;
  poiMarkers.forEach((m) => map.removeLayer(m));
  poiMarkers = [];
  rows.forEach((p) => {
    const m = L.marker([Number(p.lat), Number(p.lng)], { icon: poiIcon(p) });
    m.bindPopup(() => poiPopupHtml(p), { maxWidth: 260 });
    m.on('popupopen', () => {
      const el = m.getPopup().getElement();
      if (!el) return;
      const del = el.querySelector('[data-pdel]');
      if (del) del.addEventListener('click', async () => {
        const { error } = await sb.from('pois').delete().eq('id', p.id);
        if (error) { toast('\u26a0\ufe0f ' + error.message, false); return; }
        m.closePopup();
        toast(`🗑 ${esc((POI[p.type] || {}).label || 'Point')} supprimé.`);
        loadPois();
        loadPoisAdmin();
      });
    });
    if (poiVisible) m.addTo(map);
    poiMarkers.push(m);
  });
  render();
}

async function loadPoisAdmin() {
  if (!isAdminUser || !sb) return;
  const list = document.getElementById('poi-list');
  if (!list) return;
  const { data, error } = await sb.from('pois').select('id, type').order('cree_le');
  if (error) { list.innerHTML = '<div class="hint">\u26a0\ufe0f ' + error.message + '</div>'; return; }
  if (!data || !data.length) {
    list.innerHTML = '<div class="hint">Aucun point logistique. Appuie longuement sur la carte (ou bouton ➕ Proposer) pour en placer un.</div>';
    return;
  }
  list.innerHTML = data.map((p) => {
    const info = POI[p.type] || { emoji: '📍', label: p.type };
    return `<div class="poi-row">${info.emoji} ${esc(info.label)} <button type="button" class="mini no" data-pdel="${p.id}">🗑</button></div>`;
  }).join('');
  list.querySelectorAll('[data-pdel]').forEach((b) => {
    b.addEventListener('click', async () => {
      const { error: err } = await sb.from('pois').delete().eq('id', b.dataset.pdel);
      if (err) { toast('\u26a0\ufe0f ' + err.message, false); return; }
      toast('🗑 Point logistique supprimé.');
      loadPoisAdmin();
      loadPois();
    });
  });
}

document.getElementById('btn-poi-confirm').addEventListener('click', async () => {
  if (!pendingPoi) { hideModal(); return; }
  const t = document.getElementById('p-type').value;
  const info = POI[t] || {};
  const { error } = await sb.from('pois').insert({ type: t, lng: pendingPoi[0], lat: pendingPoi[1] });
  pendingPoi = null;
  hideModal();
  if (error) { toast('⚠️ ' + error.message, false); return; }
  toast(`📌 ${esc(info.label || t)} ajouté à la carte.`);
  loadPois();
});

document.getElementById('btn-poi-cancel').addEventListener('click', () => {
  pendingPoi = null;
  hideModal();
});

/* ------------------------------------------------------------
   § 9 — FORMULAIRE (proposition / édition, photo)
   ------------------------------------------------------------ */
function setFormMode(target) {
  document.getElementById('modal-title').textContent = target === 'edit' ? '✏️ Modifier l’arbre' : '🙋 Proposer un arbre';
  document.getElementById('btn-submit-form').textContent = target === 'edit' ? 'Enregistrer' : 'Envoyer la proposition';
  document.getElementById('admin-fields').style.display = target === 'propose' ? 'none' : '';
  const det = document.getElementById('form-details');
  if (det) det.open = target === 'edit' || isAdminUser;
  const pb = document.getElementById('btn-photo');
  pb.textContent = '📷 Prendre / choisir une photo';
  pb.disabled = false;
  document.getElementById('f-photo-file').value = '';
}

function showStep(name) {
  ['form', 'choice', 'login', 'admin', 'poi', 'list', 'help', 'projet'].forEach((s) => {
    document.getElementById(`step-${s}`).classList.toggle('visible', s === name);
  });
  document.getElementById('modal-overlay').classList.add('visible');
}

function hideModal() {
  document.getElementById('modal-overlay').classList.remove('visible');
}

function collectFormValues() {
  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? undefined : n; };
  const val = (id) => document.getElementById(id).value.trim();
  const props = { nom: val('f-nom'), type: document.getElementById('f-type').value };
  props.production = parseInt(document.getElementById('f-production').value, 10) || 2;
  props.etat = document.getElementById('f-etat').value;
  if (val('f-espece')) props.espece = val('f-espece');
  const h = num(val('f-hauteur')); if (h !== undefined) props.hauteur_m = h;
  const c = num(val('f-circonf')); if (c !== undefined) props.circonference_cm = c;
  const a = num(val('f-annee')); if (a !== undefined) props.annee_plantation = a;
  if (val('f-photo')) props.photo = val('f-photo');
  if (val('f-notes')) props.notes = val('f-notes');
  if (document.getElementById('f-kids').checked) props.kids_friendly = true;
  if (document.getElementById('f-pieton').checked) props.acces_pieton = true;
  if (addModeTarget !== 'propose') {
    props.besoin_echelle = document.getElementById('f-echelle').checked;
    props.besoin_caisses = document.getElementById('f-caisses').checked;
    props.besoin_rateau = document.getElementById('f-rateau').checked;
    props.besoin_bache = document.getElementById('f-bache').checked;
  }
  if (addModeTarget !== 'propose') {
    const j = parseInt(document.getElementById('f-jour').value, 10);
    if (joursRows.some((x) => x.numero === j)) props.jour = j;
  }
  return props;
}

let editTreeId = null;

function fillForm(props) {
  document.getElementById('f-nom').value = props.nom || '';
  document.getElementById('f-type').value = props.type === 'mairie' ? 'mairie' : 'particulier';
  document.getElementById('f-production').value = String(props.production || 2);
  document.getElementById('f-espece').value = props.espece || '';
  document.getElementById('f-hauteur').value = props.hauteur_m ?? '';
  document.getElementById('f-circonf').value = props.circonference_cm ?? '';
  document.getElementById('f-annee').value = props.annee_plantation ?? '';
  const etat = String(props.etat || 'bon').toLowerCase();
  document.getElementById('f-etat').value = ['bon', 'moyen', 'mauvais'].includes(etat) ? etat : 'bon';
  document.getElementById('f-photo').value = props.photo || '';
  document.getElementById('f-notes').value = props.notes || '';
  document.getElementById('f-kids').checked = !!props.kids_friendly;
  document.getElementById('f-pieton').checked = !!props.acces_pieton;
  document.getElementById('f-echelle').checked = !!props.besoin_echelle;
  document.getElementById('f-caisses').checked = !!props.besoin_caisses;
  document.getElementById('f-rateau').checked = !!props.besoin_rateau;
  document.getElementById('f-bache').checked = !!props.besoin_bache;
  document.getElementById('f-jour').value = props.jour ? String(props.jour) : '';
}

function startEdit(props, coords) {
  if (!sb || !props.id) return;
  addModeTarget = 'edit';
  editTreeId = props.id;
  fillForm(props);
  toggleAdd(false);
  document.getElementById('coords').textContent = coords ? `[${coords[0].toFixed(6)}, ${coords[1].toFixed(6)}]` : '';
  document.getElementById('form-err').classList.remove('visible');
  setFormMode('edit');
  showStep('form');
}

async function updateFeature(id) {
  const props = collectFormValues();
  if (!props.nom) return;
  editTreeId = id;
  const { error } = await sb.from('arbres').update({
    nom: props.nom,
    type: props.type,
    production: props.production,
    etat: props.etat,
    espece: props.espece || null,
    hauteur_m: props.hauteur_m || null,
    circonference_cm: props.circonference_cm || null,
    annee_plantation: props.annee_plantation || null,
    photo: props.photo || null,
    notes: props.notes || null,
    kids_friendly: !!props.kids_friendly,
    acces_pieton: !!props.acces_pieton,
    besoin_echelle: !!props.besoin_echelle,
    besoin_caisses: !!props.besoin_caisses,
    besoin_rateau: !!props.besoin_rateau,
    besoin_bache: !!props.besoin_bache,
    jour: props.jour || null,
  }).eq('id', id);
  editTreeId = null;
  hideModal();
  if (error) { toast('⚠️ ' + error.message, false); return; }
  toast('✅ Modifications enregistrées.');
  if (isAdminUser) loadAdminPanel();
  await load();
}

async function proposeFeature(props) {
  if (!sb) {
    toast('⚠️ Base de données injoignable — proposition impossible pour le moment.', false);
    return;
  }
  const p = props;
  const [lng, lat] = pendingCoords;
  const { error } = await sb.from('arbres').insert({
    nom: p.nom,
    type: p.type,
    production: p.production,
    etat: p.etat,
    espece: p.espece || null,
    hauteur_m: p.hauteur_m || null,
    circonference_cm: p.circonference_cm || null,
    annee_plantation: p.annee_plantation || null,
    photo: p.photo || null,
    notes: p.notes || null,
    kids_friendly: !!p.kids_friendly,
    acces_pieton: !!p.acces_pieton,
    lng,
    lat,
    statut: 'attente',
  });
  if (error) {
    hideModal();
    const missing = /PGRST205|does not exist|relation/i.test(error.message || '');
    toast(missing
      ? '⚠️ Table non créée : exécute <code>supabase.sql</code> dans le SQL Editor du projet Supabase.'
      : `Échec de l'envoi : ${error.message}`, false);
    return;
  }
  hideModal();
  if (isAdminUser) {
    map.panTo([lat, lng]);
    await load();
    if (typeof loadAdminPanel === 'function') loadAdminPanel();
    toast(`🫒 Proposition « <b>${esc(p.nom)}</b> » enregistrée — visible sur la carte (en pointillés) jusqu'à validation.`, false);
  } else {
    toast(`🙏 Merci ! La proposition « <b>${esc(p.nom)}</b> » attend la validation.`, false);
  }
}

let pendingCoords = null;
let pendingPoi = null;

map.on('click', async (e) => {
  if (addMode) {
    toggleAdd(false);
    beginAddAt(e.latlng);
    return;
  }
});

document.getElementById('tree-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const props = collectFormValues();
  if (!props.nom) {
    const err = document.getElementById('form-err');
    err.textContent = 'Le nom est obligatoire.';
    err.classList.add('visible');
    return;
  }
  if (addModeTarget === 'edit') {
    if (editTreeId) updateFeature(editTreeId);
    return;
  }
  proposeFeature(props);
});

async function photoToBlob(file) {
  const dataUrl = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = dataUrl;
  });
  const max = 1024;
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return await new Promise((res) => canvas.toBlob((b) => res(b), 'image/jpeg', 0.82));
}

document.getElementById('btn-photo').addEventListener('click', () => {
  if (addModeTarget === 'propose') { toast('\u26a0\ufe0f Pour une proposition, colle simplement une URL de photo (l\'envoi de fichier est réservé aux admins).', false); return; }
  document.getElementById('f-photo-file').click();
});

document.getElementById('f-photo-file').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const phErr = document.getElementById('form-err');
  phErr.classList.remove('visible');
  if (!sb) { phErr.textContent = 'Supabase indisponible : colle une URL de photo.'; phErr.classList.add('visible'); return; }
  const btn = document.getElementById('btn-photo');
  btn.textContent = '\u23f3 Traitement\u2026';
  btn.disabled = true;
  try {
    const blob = await photoToBlob(file);
    if (!blob) throw new Error('format de fichier non reconnu');
    const path = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.jpg';
    const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' });
    if (error) throw error;
    const { data: pub } = sb.storage.from('photos').getPublicUrl(path);
    document.getElementById('f-photo').value = pub.publicUrl;
    btn.textContent = '\u{0001F4F7} Photo \u2713';
  } catch (err) {
    btn.textContent = '\u{0001F4F7} Prendre / choisir une photo';
    btn.disabled = false;
    phErr.textContent = 'Envoi de la photo impossible : ' + (err.message || err);
    phErr.classList.add('visible');
    return;
  }
});

document.getElementById('modal-close').addEventListener('click', hideModal);
document.getElementById('modal-overlay').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) hideModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hideModal();
});

/* ------------------------------------------------------------
   § 10 — ADMIN : ÉTAT CONNECTÉ & COMPTES
   ------------------------------------------------------------ */
let isAdminUser = false;
let currentEmail = null;

async function refreshAdminState() {
  isAdminUser = false;
  currentEmail = null;
  try {
    const { data } = await sb.auth.getUser();
    currentEmail = (data && data.user && data.user.email) || null;
    if (currentEmail) {
      const { data: ok, error } = await sb.rpc('is_admin');
      if (!error && ok === true) isAdminUser = true;
    }
  } catch (e) { isAdminUser = false; }
  const b = document.getElementById('btn-admin');
  b.classList.toggle('active', isAdminUser);
  b.title = isAdminUser ? `Espace admin (${pseudoOf(currentEmail)})` : 'Espace admin';
  return isAdminUser;
}

function adminsRow(email, removable) {
  const row = document.createElement('div');
  row.className = 'admin-row';
  row.innerHTML = `<span>\u{1F451} ${pseudoOf(email)}${removable ? '' : ' (toi)'}</span>${removable ? `<button class="mini no" data-e="${email}">\u{1F5D1} Effacer</button>` : ''}`;
  if (removable) {
    row.querySelector('button').addEventListener('click', async () => {
      const { error } = await sb.from('admins').delete().eq('email', email);
      if (error) { toast('\u26a0\ufe0f ' + error.message, false); return; }
      toast(`\u{1F451} ${pseudoOf(email)} n'est plus administrateur.`);
      loadAdminPanel();
    });
  }
  return row;
}

/* ------------------------------------------------------------
   § 11 — PARTICIPATIONS & JOURS DE CUEILLETTE
   ------------------------------------------------------------ */
const APPORT_LABELS = { echelle: '🪜 échelle', caisses: '🧺 caisses', rateau: '🪮 râteau', bache: '🥅 bâche ou filet', filet: '🥅 bâche ou filet', deux: '🪜 🧺' };

async function loadParticipations(id, zone, jour) {
  if (!sb) return;
  zone.innerHTML = '<div class="hint">⏳ Chargement…</div>';
  const { data, error } = await sb.from('participations').select('id, pseudo, nb_personnes, apporte').eq('arbre_id', id).order('cree_le');
  if (error) { zone.innerHTML = '<div class="hint">⚠️ ' + error.message + '</div>'; return; }
  const total = (data || []).reduce((a, r) => a + (r.nb_personnes || 1), 0);
  const jourTxt = jour ? ` 🚚 ${dayEmoji(jour)} ${dayLabel(jour)}` : '';
  const list = (data || []).map((r) => {
    const del = isAdminUser
      ? ` <button type="button" class="mini no part-del" data-pid="${r.id}" title="Retirer ce volontaire">✕</button>`
      : '';
    const ap = String(r.apporte || '').split(',').map((t) => t.trim()).filter(Boolean)
      .map((t) => APPORT_LABELS[t] || esc(t)).join(' + ');
    return `<div class="part-row">· <b>${esc(r.pseudo)}</b> (${r.nb_personnes})${ap ? ` — ${ap}` : ''}${del}</div>`;
  }).join('');
  const me = localStorage.getItem('olivemap_pseudo') || '';
  const mine = me ? (data || []).find((r) => String(r.pseudo || '').toLowerCase() === String(me).toLowerCase()) : null;
  const savedAps = String(localStorage.getItem('olivemap_apporte') || '').split(',').filter(Boolean);
  const savedNb = parseInt(localStorage.getItem('olivemap_nb'), 10) || 1;
  const apChecked = (v) => (savedAps.includes(v) ? 'checked' : '');
  zone.innerHTML = `
    <div class="part-head">👥 ${total} participant${total > 1 ? 's' : ''}${jourTxt}</div>
    ${list ? `<div class="part-list">${list}</div>` : ''}
    ${mine ? `
    <div class="part-form part-me-row">
      <span class="part-me">\u2705 Inscrit via « ${esc(me)} »</span>
      <button type="button" class="mini no" data-part-cancel>\u21a9\ufe0f Je ne viens plus</button>
    </div>` : `
    <div class="part-form">
      ${me ? `<span class="part-me">via « ${esc(me)} »</span>` : `<input data-part-pseudo placeholder="ton pseudo" />`}
      <span class="part-nb" title="Nombre de personnes">👥</span><input data-part-nb type="number" min="1" max="50" value="${savedNb}" title="Nombre de personnes" />
      <button type="button" class="mini ok" data-part-go>\ud83d\ude4b Je viens</button>
    </div>`}
    <div class="part-apports">
      <span>J'apporte :</span>
      <label><input type="checkbox" data-ap value="echelle" ${apChecked('echelle')} /> échelle</label>
      <label><input type="checkbox" data-ap value="caisses" ${apChecked('caisses')} /> caisses</label>
      <label><input type="checkbox" data-ap value="rateau" ${apChecked('rateau')} /> râteau</label>
      <label><input type="checkbox" data-ap value="bache" title="b\u00e2che ou filet" ${apChecked('bache')} /> bâche</label>
    </div>`;
  zone.querySelectorAll('[data-pid]').forEach((b) => {
    b.addEventListener('click', async () => {
      const { error: err } = await sb.from('participations').delete().eq('id', b.dataset.pid);
      if (err) { toast('⚠️ ' + err.message, false); return; }
      toast('❌ Volontaire retiré.');
      loadParticipations(id, zone, jour);
      loadJourSummary();
    });
  });
  const go = zone.querySelector('[data-part-go]');
  if (go) go.addEventListener('click', async () => {
    const pi = zone.querySelector('[data-part-pseudo]');
    const pseudo = (pi ? pi.value : me).trim().toLowerCase();
    if (!pseudo) { toast('\u26a0\ufe0f Indique un pseudo.', false); return; }
    const nb = parseInt(zone.querySelector('[data-part-nb]').value, 10) || 1;
    const ap = Array.from(zone.querySelectorAll('[data-ap]:checked')).map((c) => c.value).join(',');
    localStorage.setItem('olivemap_apporte', ap);
    localStorage.setItem('olivemap_nb', String(nb));
    const { error: err } = await sb.from('participations').insert({ arbre_id: id, pseudo, nb_personnes: nb, apporte: ap || null });
    if (err) { toast('\u26a0\ufe0f ' + err.message, false); return; }
    localStorage.setItem('olivemap_pseudo', pseudo);
    toast(`\ud83d\ude4b ${pseudo} \u00b7 ${nb} inscrit${nb > 1 ? 's' : ''} pour la cueillette !`);
    loadParticipations(id, zone, jour);
    loadJourSummary();
  });
  const cancel = zone.querySelector('[data-part-cancel]');
  if (cancel) cancel.addEventListener('click', async () => {
    const { error: err } = await sb.from('participations').delete().eq('id', mine.id);
    if (err) { toast('\u26a0\ufe0f ' + err.message, false); return; }
    toast('\u274c Participation annulée.');
    loadParticipations(id, zone, jour);
    loadJourSummary();
  });
}

let joursRows = [];
let joursRemoved = [];
let dayFilter = null;
let joursPastOpen = false;

function dayEmoji(n) { return ['🟠', '🔵', '🟢', '🟣', '🔴'][(Number(n) - 1) % 5]; }

function dayLabel(n) {
  const j = joursRows.find((x) => x.numero === Number(n));
  if (j && j.date) return new Date(j.date + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  return 'Jour ' + (j ? jourPos(j) : Number(n));
}

function ordonneJours() {
  return [...joursRows].sort((a, b) => {
    if (a.date && b.date) return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0);
    if (a.date) return -1;
    if (b.date) return 1;
    return a.numero - b.numero;
  });
}

function jourPos(row) { return ordonneJours().indexOf(row) + 1; }

async function loadJours() {
  if (!sb) return;
  const saved = joursRows.filter((j) => j._new).map((j) => ({ numero: j.numero, date: j.date, _new: true }));
  const { data, error } = await sb.from('jours').select('numero, date').order('numero');
  if (!error && Array.isArray(data)) {
    joursRows = data.map((r) => ({ numero: r.numero, date: r.date || null }));
  } else {
    const { data: infoRows } = await sb.from('infos').select('cle, valeur').in('cle', ['jour1', 'jour2']);
    const info = Object.fromEntries((infoRows || []).map((r) => [r.cle, r.valeur]));
    joursRows = [];
    if (info.jour1) joursRows.push({ numero: 1, date: info.jour1.slice(0, 10) });
    if (info.jour2) joursRows.push({ numero: 2, date: info.jour2.slice(0, 10) });
  }
  const dbNums = new Set(joursRows.map((j) => j.numero));
  joursRows = joursRows.concat(saved.filter((j) => !dbNums.has(j.numero)));
}


async function shareMap() {
  const url = appUrl();
  const text = '🫒 Olivemap \u2014 la carte des oliviers de ' + PROJET.nom + ' pour la cueillette collective';
  if (navigator.share) {
    try { await navigator.share({ title: 'Olivmap', text, url }); } catch (e) { /* partage annulé */ }
    return;
  }
  try { await navigator.clipboard.writeText(url); toast('🔗 Lien copié \u2014 colle-le dans ta messagerie.'); }
  catch (e) { toast(url, false); }
}

function renderQr() {
  const box = document.getElementById('qr-box');
  if (!box) return;
  box.innerHTML = '';
  try {
    const q = qrcode(0, 'M');
    q.addData(appUrl());
    q.make();
    box.innerHTML = q.createImgTag(3, 6);
  } catch (e) {
    box.innerHTML = '<div class="hint">\u26a0\ufe0f QR indisponible hors connexion \u2014 recharge la page une fois en ligne.</div>';
  }
}

function treeListItems() {
  const showM = document.getElementById('legend-mairie').classList.contains('active');
  const showP = document.getElementById('legend-particulier').classList.contains('active');
  return allFeatures.filter((f) => {
    const p = f.properties || {};
    if ((p.statut === 'attente') && !isAdminUser) return false;
    if (p.type === 'mairie' && !showM) return false;
    if (p.type === 'particulier' && !showP) return false;
    if (dayFilter && p.jour !== dayFilter) return false;
    return true;
  });
}

function renderTreeView() {
  const box = document.getElementById('list-content');
  if (!box) return;
  const items = treeListItems();
  if (!items.length) { box.innerHTML = '<div class="hint">Aucun arbre \u00e0 afficher.</div>'; return; }
  const byJour = new Map();
  items.forEach((f) => {
    const k = (f.properties || {}).jour || 0;
    if (!byJour.has(k)) byJour.set(k, []);
    byJour.get(k).push(f);
  });
  const order = ordonneJours().map((j) => j.numero).filter((n) => byJour.has(n));
  if (byJour.has(0)) order.push(0);
  box.innerHTML = '';
  order.forEach((n) => {
    const lst = byJour.get(n);
    const done = lst.filter((f) => (f.properties || {}).ramasse).length;
    const g = document.createElement('div');
    g.className = 'list-group';
    const head = n
      ? `${dayEmoji(jourPos(ordonneJours().find((x) => x.numero === n)))} ${dayLabel(n)}`
      : 'Sans jour';
    g.innerHTML = `<div class="list-jour">${head} \u00b7 <span class="list-cnt">\u2705 ${done}/${lst.length}</span></div>`;
    lst.forEach((f) => {
      const p = f.properties || {};
      const row = document.createElement('div');
      row.className = 'list-row' + (p.ramasse ? ' done' : '') + (p.pas_cueillette ? ' skip' : '') + (p.statut === 'attente' ? ' pending' : '');
      row.title = 'Voir cet arbre sur la carte';
      row.innerHTML = `<span class="lr-name">${p.statut === 'attente' ? '\u23f3 ' : ''}${esc(p.nom || 'Arbre')}</span>` +
        `${ownerBadge(p.type) || ''}` +
        `${p.production ? productionDots(p.production) : ''}` +
        `${p.ramasse ? '\u2705' : (p.pas_cueillette ? '🚫' : '\u2b1c')}`;
      if (p.id) row.addEventListener('click', () => { hideModal(); openTreeById(p.id); });
      g.appendChild(row);
    });
    box.appendChild(g);
  });
}

let jourPartic = [];

function jourSupplyFor(rows) {
  const supply = { echelle: 0, caisses: 0, rateau: 0, bache: 0 };
  (rows || []).forEach((r) => String(r.apporte || '').split(',').map((t) => t.trim()).forEach((k) => { if (k in supply) supply[k] += 1; }));
  return supply;
}

function updateJourSummary() {
  const c = document.getElementById('jours-summary');
  if (!c) return;
  if (!joursRows.length) { c.style.display = 'none'; return; }
  const L = { echelle: '\ud83e\ude9c', caisses: '\ud83e\uddfa', rateau: '\ud83e\udeae', bache: '\ud83e\udd45' };
  const valid = allFeatures.map((f) => f.properties || {}).filter((p) => p.id && p.statut !== 'attente');
  const todayIso = new Date().toLocaleDateString('sv-SE');
  const isPast = (j) => j.date && j.date < todayIso;
  const rowHtml = (j) => {
    const pos = jourPos(j);
    const trees = valid.filter((p) => p.jour === j.numero);
    const ids = new Set(trees.map((p) => p.id));
    const parts = jourPartic.filter((r) => ids.has(r.arbre_id));
    const vol = parts.reduce((acc, r) => acc + (Number(r.nb_personnes) || 1), 0);
    const supply = jourSupplyFor(parts);
    const need = { echelle: 0, caisses: 0, rateau: 0, bache: 0 };
    trees.forEach((p) => {
      if (p.ramasse || p.pas_cueillette) return;
      if (p.besoin_echelle) need.echelle += 1;
      if (p.besoin_caisses) need.caisses += 1;
      if (p.besoin_rateau) need.rateau += 1;
      if (p.besoin_bache) need.bache += 1;
    });
    const manq = Object.keys(need)
      .filter((k) => need[k] > supply[k])
      .map((k) => (need[k] - supply[k]) + ' \u00d7 ' + L[k])
      .join(', ');
    let bits = '<b>' + dayLabel(j.numero) + '</b> ' + dayEmoji(pos) + ' \ud83c\udf33 ' + trees.length + ' \u00b7 \ud83d\udc65 ' + vol;
    if (manq) bits += ' \u00b7 <span class="js-lack">\u26a0\ufe0f ' + manq + '</span>';
    return '<div class="js-row' + (dayFilter === j.numero ? ' active' : '') + (isPast(j) ? ' past' : '') + '" data-js="' + j.numero + '" title="Ne montrer que les arbres de ce jour">' + bits + '</div>';
  };
  const all = ordonneJours();
  const upcoming = all.filter((j) => !isPast(j));
  const past = all.filter(isPast);
  const rows = upcoming.map(rowHtml);
  if (past.length) {
    rows.push('<div class="js-row js-past" data-jsp="1">' + (joursPastOpen ? '\u25be' : '\u25b8') + ' Pass\u00e9s (' + past.length + ')</div>');
    if (joursPastOpen) rows.push(...past.map(rowHtml));
  }
  c.innerHTML = rows.join('');
  c.style.display = 'flex';
  c.querySelectorAll('[data-js]').forEach((row) => {
    row.addEventListener('click', () => {
      dayFilter = dayFilter === Number(row.dataset.js) ? null : Number(row.dataset.js);
      render();
      setFooterOpen(false); // un clic sur un jour replie le panneau (on veut voir la carte)
    });
  });
  const pt = c.querySelector('[data-jsp]');
  if (pt) pt.addEventListener('click', () => { joursPastOpen = !joursPastOpen; updateJourSummary(); });
}
/* ------------------------------------------------------------
   § 12 — MENUS, FOOTER, PARTAGE & BASCULE DE PROJET
   ------------------------------------------------------------ */
const appFooter = document.getElementById('app-footer');
function setFooterOpen(v) {
  if (!appFooter) return;
  appFooter.classList.toggle('open', v);
  const ft = document.getElementById('footer-toggle');
  if (ft) ft.textContent = (v ? '\u25be' : '\u25b4') + ' Jours';
  localStorage.setItem('olivemap_footer', v ? '1' : '0');
}
let menusTs = 0; // horodatage du dernier toggle de menu (anti-rebond clicks parasites mobile)
if (appFooter) appFooter.querySelector('#footer-toggle').addEventListener('click', () => { menusTs = Date.now(); setFooterOpen(!appFooter.classList.contains('open')); });
const btnMenu = document.getElementById('btn-menu');
const controlsEl = document.querySelector('.topbar .controls');
if (btnMenu && controlsEl) {
  btnMenu.addEventListener('click', () => { menusTs = Date.now(); controlsEl.classList.toggle('open'); });
  controlsEl.addEventListener('click', (e) => { if (e.target.closest('.btn')) controlsEl.classList.remove('open'); });
}

// Bascule de projet : bouton + liste dans la modal, visibles seulement si le registre contient plusieurs projets
const btnProjet = document.getElementById('btn-projet');
const projetList = document.getElementById('projet-list');
if (btnProjet && projetList && Object.keys(PROJETS).length > 1) {
  btnProjet.style.display = '';
  Object.keys(PROJETS).forEach((id) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = (id === PROJET.id) ? 'primary' : 'ghost';
    b.textContent = ((id === PROJET.id) ? '\u2705 ' : '') + PROJETS[id].nom;
    b.addEventListener('click', () => {
      if (id === PROJET.id) { hideModal(); return; }
      const u = new URL(location.href);
      u.searchParams.set('projet', id);
      location.href = u.href;
    });
    projetList.appendChild(b);
  });
  btnProjet.addEventListener('click', () => showStep('projet'));
}
setFooterOpen(localStorage.getItem('olivemap_footer') === '1');

// Ferme les menus dépliants (header mobile, footer jours) quand on tape ailleurs dans l'app
document.addEventListener('click', (e) => {
  if (Date.now() - menusTs < 500) return; // click retargeté juste après un toggle (dérive du doigt / layout) : on ignore
  if (controlsEl && controlsEl.classList.contains('open') && !controlsEl.contains(e.target) && !(btnMenu && btnMenu.contains(e.target))) {
    controlsEl.classList.remove('open');
  }
  if (appFooter && appFooter.classList.contains('open')) {
    // contient() peut échouer si le handler de la ligne a reconstruit le HTML (élément détaché) :
    // on teste aussi les coordonnées du clic contre le rectangle du footer
    const t = e.target;
    let inFooter = t && appFooter.contains(t);
    if (!inFooter && typeof e.clientX === 'number') {
      const r = appFooter.getBoundingClientRect();
      inFooter = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    }
    if (!inFooter) setFooterOpen(false);
  }
});

document.getElementById('btn-share').addEventListener('click', shareMap);

document.getElementById('btn-share-wa').addEventListener('click', () => {
  const url = appUrl();
  const text = '🫒 Olivemap \u2014 la carte des oliviers de ' + PROJET.nom + ' pour la cueillette collective : ' + url;
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
});

document.getElementById('btn-list').addEventListener('click', () => {
  renderTreeView();
  showStep('list');
});

document.getElementById('btn-help').addEventListener('click', () => {
  showStep('help');
});

document.getElementById('btn-share-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(appUrl()); toast('🔗 Lien copié.'); }
  catch (e) { toast(appUrl(), false); }
});
// Nom du projet dans les textes (intro, FAQ) + titre de l'onglet
document.querySelectorAll('[data-projet-nom]').forEach((el) => { el.textContent = PROJET.nom; });
document.title = 'Olivemap \u2014 ' + PROJET.nom;

(function () {
  const ic = document.getElementById('intro-card');
  if (!ic || localStorage.getItem('olivemap_intro') === '1') return;
  ic.style.display = '';
  document.getElementById('btn-intro-ok').addEventListener('click', () => {
    ic.style.display = 'none';
    localStorage.setItem('olivemap_intro', '1');
  });
})();



/* ------------------------------------------------------------
   § 13 — ADMIN : PANNEAU, JOURS & FEUILLE D'ÉQUIPE
   ------------------------------------------------------------ */
async function loadJourSummary() {
  if (!sb) return;
  const { data } = await sb.from('participations').select('arbre_id, nb_personnes, apporte');
  jourPartic = data || [];
  updateJourSummary();
}

function fillJourSelect() {
  const sel = document.getElementById('f-jour');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">Peu importe</option>' +
    ordonneJours().map((j) => `<option value="${j.numero}">${dayEmoji(jourPos(j))} ${dayLabel(j.numero)}</option>`).join('');
  if ([...sel.options].some((o) => o.value === String(cur))) sel.value = String(cur);
}

function renderJoursAdmin() {
  const list = document.getElementById('jours-list');
  if (!list) return;
  list.innerHTML = '';
  ordonneJours().forEach((j) => {
    const pos = jourPos(j);
    const row = document.createElement('div');
    row.className = 'jour-row';
    row.innerHTML = `<span class="j-name">${dayEmoji(pos)} Jour ${pos}</span>` +
      `<input type="date" value="${j.date || ''}" data-jd="${j.numero}" />` +
      `<button type="button" class="mini no" data-jr="${j.numero}" title="Supprimer ce jour">🗑</button>`;
    row.querySelector('[data-jr]').addEventListener('click', () => {
      joursRows = joursRows.filter((x) => x.numero !== j.numero);
      if (!j._new && !joursRemoved.includes(j.numero)) joursRemoved.push(j.numero);
      renderJoursAdmin();
      fillJourSelect();
    });
    list.appendChild(row);
  });
}

function renderSheetButtons() {
  const c = document.getElementById('sheet-jours');
  if (!c) return;
  c.innerHTML = '';
  if (!joursRows.length) { c.innerHTML = '<div class="hint">Aucun jour de cueillette créé.</div>'; return; }
  joursRows.forEach((j) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mini edit';
    b.textContent = `🖨️ ${dayLabel(j.numero)}`;
    b.addEventListener('click', () => printSheet(j.numero));
    c.appendChild(b);
  });
}

document.getElementById('btn-jour-add').addEventListener('click', () => {
  const n = joursRows.reduce((m, j) => Math.max(m, j.numero), 0) + 1;
  joursRows.push({ numero: n, date: null, _new: true });
  renderJoursAdmin();
  fillJourSelect();
});


async function loadEventBanner() {
  const banner = document.getElementById('event-banner');
  await loadJours();
  fillJourSelect();
  if (!sb) { banner.style.display = 'none'; return; }
  const { data, error } = await sb.from('infos').select('cle, valeur').eq('cle', 'rdv');
  if (error) { banner.style.display = 'none'; return; }
  const info = Object.fromEntries((data || []).map((r) => [r.cle, r.valeur]));
  if (!info.rdv || sessionStorage.getItem('olivemap_banner_ok') === info.rdv) { banner.style.display = 'none'; return; }
  banner.innerHTML =
    '<span class="eb-text">📢 ' + esc(info.rdv).replace(/\n/g, '<br/>') + '</span>' +
    '<button class="eb-close" id="eb-close">✕</button>';
  banner.style.display = 'block';
  document.getElementById('eb-close').addEventListener('click', () => {
    banner.style.display = 'none';
    sessionStorage.setItem('olivemap_banner_ok', info.rdv);
  });
  const iso = new Date().toLocaleDateString('sv-SE');
  const tod = joursRows.find((j) => j.date === iso);
  if (tod && !dayFilter) {
    dayFilter = tod.numero;
    visibleFeatures();
    render();
    toast(`📢 C'est aujourd'hui : ${dayLabel(tod.numero)} — filtre activé.`);
  }
}

async function loadAdminPanel() {
  document.getElementById('admin-info').textContent =
    `Connecté : ${currentEmail ? pseudoOf(currentEmail) : '\u2014'}${isAdminUser ? '' : " \u2014 ton compte n'est pas administrateur"}`;
  const evAdm = document.getElementById('event-admin');
  evAdm.style.display = isAdminUser ? '' : 'none';
  document.getElementById('sheet-admin').style.display = isAdminUser ? '' : 'none';
  document.getElementById('poi-admin').style.display = isAdminUser ? '' : 'none';
  document.getElementById('share-admin').style.display = isAdminUser ? '' : 'none';
  if (isAdminUser) {
    const et = document.getElementById('event-text');
    const { data: infoRows } = await sb.from('infos').select('cle, valeur').eq('cle', 'rdv');
    const info = Object.fromEntries((infoRows || []).map((r) => [r.cle, r.valeur]));
    if (document.activeElement !== et) et.value = info.rdv || '';
    await loadJours();
    renderJoursAdmin();
    fillJourSelect();
      renderSheetButtons();
    loadPoisAdmin();
    renderQr();
  }
  const pl = document.getElementById('pending-list');
  const al = document.getElementById('admins-list');
  pl.innerHTML = '';
  al.innerHTML = '';
  if (!isAdminUser) {
    pl.innerHTML = '<div class="hint">Ton compte n\'est pas dans la liste des administrateurs. Demande \u00e0 un admin existant de l\'ajouter.</div>';
    return;
  }
  const { data: pend, error: pErr } = await sb.from('arbres').select('*').eq('statut', 'attente').order('cree_le');
  if (pErr) {
    pl.innerHTML = '<div class="hint">\u26a0\ufe0f Erreur de lecture des demandes : ' + pErr.message + '</div>';
    toast('\u26a0\ufe0f ' + pErr.message, false);
  } else if (!pend || !pend.length) {
    pl.innerHTML = '<div class="hint">Aucune demande en attente \u{1F389}</div>';
  } else {
    pend.forEach((t) => {
      const card = document.createElement('div');
      card.className = 'pending-card';
      card.title = 'Voir cet arbre sur la carte';
      card.addEventListener('click', (ev) => {
        if (ev.target.closest('button')) return;
        hideModal();
        dayFilter = null;
        render();
        openTreeById(t.id);
      });
      card.innerHTML = `
        <div class="p-name">${esc(t.nom)}</div>
        <div class="p-meta">${OWNER_LABELS[t.type] || t.type} · rendement ${t.production ?? '\u2014'} · proposé le ${t.cree_le ? new Date(t.cree_le).toLocaleDateString('fr-FR') : '\u2014'}</div>
        <div class="p-actions">
          <button class="mini ok" data-id="${t.id}">\u2705 Valider</button>
          <button class="mini no" data-id="${t.id}">\u{1F5D1} Rejeter</button>
        </div>`;
      card.querySelector('.ok').addEventListener('click', async () => {
        const { error } = await sb.from('arbres').update({ statut: 'valide' }).eq('id', t.id);
        if (error) { toast('\u26a0\ufe0f ' + error.message, false); return; }
        toast(`\u2705 « ${esc(t.nom)} » validé \u2014 il appara\u00eet désormais pour tout le monde..`, false);
        loadAdminPanel();
        load();
      });
      card.querySelector('.no').addEventListener('click', async () => {
        const { error } = await sb.from('arbres').delete().eq('id', t.id);
        if (error) { toast('\u26a0\ufe0f ' + error.message, false); return; }
        toast(`\u{1F5D1} Proposition « ${esc(t.nom)} » rejetée.`);
        loadAdminPanel();
      });
      pl.appendChild(card);
    });
  }
  const at = document.getElementById('arbres-table');
  at.innerHTML = '<div class="hint">\u23f3 Chargement\u2026</div>';
  const { data: every, error: tErr } = await sb.from('arbres').select('id, nom, type, production, espece, statut, jour').order('nom');
  if (tErr) { at.innerHTML = '<div class="hint">\u26a0\ufe0f ' + tErr.message + '</div>'; }
  else if (!every || !every.length) { at.innerHTML = '<div class="hint">Aucun arbre en base.</div>'; }
  else {
    const tbl = document.createElement('table');
    tbl.className = 'admin-tbl';
    tbl.innerHTML = `<thead><tr><th>Nom</th><th>Prop.</th><th>Rdt</th><th>Esp\u00e8ce</th><th>Jour</th><th>Statut</th><th>Actions</th></tr></thead><tbody>` +
      every.map((t) => `<tr data-id="${t.id}">
        <td>${esc(t.nom)}</td>
        <td>${OWNER_LABELS[t.type] || t.type || '\u2014'}</td>
        <td>${t.production == null ? '\u2014' : t.production}</td>
        <td>${esc(t.espece || '\u2014')}</td>
        <td>${t.jour ? dayEmoji(t.jour) + ' Jour ' + t.jour : '\u2014'}</td>
        <td>${t.statut === 'valide' ? '\u2705' : '\u23f3'}</td>
        <td><button type="button" class="mini edit" data-td="toggle">${t.statut === 'valide' ? '\u23f3 En attente' : '\u2705 Valider'}</button> <button type="button" class="mini no" data-td="del">\u{0001F5D1}</button></td>
      </tr>`).join('') + '</tbody>';
    at.innerHTML = '';
    at.appendChild(tbl);
    tbl.querySelectorAll('tr[data-id]').forEach((tr) => {
      const id = tr.dataset.id;
      const row = every.find((t) => String(t.id) === id);
      tr.querySelector('[data-td="toggle"]').addEventListener('click', async () => {
        const ns = row.statut === 'valide' ? 'attente' : 'valide';
        const { error } = await sb.from('arbres').update({ statut: ns }).eq('id', id);
        if (error) { toast('\u26a0\ufe0f ' + error.message, false); return; }
        toast(`${ns === 'valide' ? '\u2705' : '\u23f3'} « ${esc(row.nom)} » → ${ns}.`);
        loadAdminPanel();
        load();
      });
      tr.querySelector('[data-td="del"]').addEventListener('click', async () => {
        if (!confirm(`Supprimer « ${esc(row.nom)} » ?`)) return;
        const { error } = await sb.from('arbres').delete().eq('id', id);
        if (error) { toast('\u26a0\ufe0f ' + error.message, false); return; }
        toast(`\u{0001F5D1} « ${esc(row.nom)} » supprimé.`);
        loadAdminPanel();
        load();
      });
    });
  }
  const { data: adms, error: aErr } = await sb.from('admins').select('email').order('email');
  if (aErr) {
    al.innerHTML = '<div class="hint">\u26a0\ufe0f Erreur de lecture des admins : ' + aErr.message + '</div>';
  } else if (!adms || !adms.length) {
    al.innerHTML = '<div class="hint">Aucun admin en base (ajoute-toi via SQL le premier).</div>';
  } else {
    adms.forEach((a) => al.appendChild(adminsRow(a.email, a.email !== currentEmail)));
  }
}

function authErr(message) {
  if (/Invalid login/i.test(message)) return 'Identifiants incorrects.';
  if (/not confirmed/i.test(message)) return "Email non confirmé : vérifie ta bo\u00eete (ou désactive « Confirm email » dans Supabase).";
  if (/rate/i.test(message)) return "Trop d'essais \u2014 attends un instant.";
  return message;
}

function pseudoOf(email) {
  return (email || '').split('@')[0];
}

function readLogin() {
  const pseudo = document.getElementById('a-user').value.trim().toLowerCase();
  return {
    email: pseudo + ADMIN_EMAIL_DOMAIN,
    password: document.getElementById('a-pass').value,
  };
}

document.getElementById('btn-admin').addEventListener('click', async () => {
  if (!sb) { toast('\u26a0\ufe0f Supabase indisponible \u2014 recharges la page.', false); return; }
  await refreshAdminState();
  if (isAdminUser) { showStep('admin'); loadAdminPanel(); }
  else { showStep('login'); }
});

document.getElementById('btn-signin').addEventListener('click', async () => {
  const err = document.getElementById('login-err');
  const { error } = await sb.auth.signInWithPassword(readLogin());
  if (error) { err.textContent = authErr(error.message); err.classList.add('visible'); return; }
  err.classList.remove('visible');
  await refreshAdminState();
  showStep('admin');
  loadAdminPanel();
  await load();
});

document.getElementById('a-user').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('a-pass').focus();
});

document.getElementById('a-pass').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('btn-signin').click();
});

document.getElementById('btn-add-admin').addEventListener('click', async () => {
  const raw = document.getElementById('new-admin-pseudo').value.trim().toLowerCase();
  const v = raw + ADMIN_EMAIL_DOMAIN;
  if (!raw) return;
  if (!/^[a-z0-9._-]+$/.test(raw)) { toast('\u26a0\ufe0f Pseudo invalide : lettres, chiffres, point, tiret.', false); return; }
  const { error } = await sb.from('admins').insert({ email: v });
  if (error) { toast('\u26a0\ufe0f ' + error.message, false); return; }
  document.getElementById('new-admin-pseudo').value = '';
  toast(`\u{1F451} ${raw} est maintenant administrateur (compte syst\u00e8me ${v}).`);
  loadAdminPanel();
});

document.getElementById('btn-signout').addEventListener('click', async () => {
  await sb.auth.signOut();
  await refreshAdminState();
  hideModal();
  toast('\u{1F451} Déconnecté.');
  await load();
});

async function printSheet(day) {
  const trees = allFeatures.map((f) => f.properties || {}).filter((p) => p.id && p.statut === 'valide' && !p.pas_cueillette && p.jour === day);
  const parts = {};
  if (sb && trees.length) {
    const { data } = await sb.from('participations').select('arbre_id, pseudo, nb_personnes, apporte');
    (data || []).forEach((r) => { (parts[r.arbre_id] = parts[r.arbre_id] || []).push(r); });
  }
  const matLbl = { besoin_echelle: '🪜 échelle', besoin_caisses: '🧺 caisses', besoin_rateau: '🪮 râteau', besoin_bache: '🥅 bâche ou filet' };
  const jd = joursRows.find((x) => x.numero === day);
  const dateTxt = jd && jd.date ? new Date(jd.date + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  const el = document.getElementById('print-sheet');
  el.innerHTML =
    `<h1>🫚 Cueillette collective — ${dateTxt || dayLabel(day)}</h1>` +
    (!trees.length ? '<p>Aucun arbre associé à ce jour.</p>'
      : trees.map((p) => {
          const mats = Object.keys(matLbl).filter((k) => p[k]).map((k) => matLbl[k]).join(', ') || '—';
          const vols = (parts[p.id] || []).map((r) => {
            const ap = String(r.apporte || '').split(',').map((t) => APPORT_LABELS[t.trim()] || '').filter(Boolean).join('+');
            return `${esc(r.pseudo)} (${r.nb_personnes || 1}${ap ? ` — ${ap}` : ''})`;
          }).join(', ') || '—';
          return `<section class="ps-tree">
            <h2>${esc(p.nom)} <small>· ${OWNER_LABELS[p.type] || ''}${p.hauteur_m ? ` · ${p.hauteur_m} m` : ''}</small></h2>
            <p><b>Matériel à apporter :</b> ${mats}</p>
            <p><b>Volontaires :</b> ${vols}</p>
            <p class="ps-check">☐ présents    ☐ ramassé  —  notes : ______________________________</p>
          </section>`;
        }).join(''));
  el.style.display = 'block';
  window.print();
  el.style.display = 'none';
}

document.getElementById('btn-save-info').addEventListener('click', async () => {
  if (!isAdminUser) { toast('\u26D4 Réservé aux administrateurs.', false); return; }
  const v = document.getElementById('event-text').value.trim();
  const now = new Date().toISOString();
  const { error: eInf } = await sb.from('infos').upsert([{ cle: 'rdv', valeur: v, maj_le: now }], { onConflict: 'cle' });
  if (eInf) { toast('\u26A0\uFE0F ' + eInf.message, false); return; }
  document.querySelectorAll('#jours-list [data-jd]').forEach((inp) => {
    const j = joursRows.find((x) => x.numero === Number(inp.dataset.jd));
    if (j) j.date = inp.value || null;
  });

  const ordered = ordonneJours();
  const mapping = new Map();
  ordered.forEach((j, i) => mapping.set(j.numero, i + 1));

  for (const n of joursRemoved) {
    const { error: eU } = await sb.from('arbres').update({ jour: null }).eq('jour', n);
    if (eU) { toast('\u26A0\uFE0F ' + eU.message, false); return; }
    const { error: eJ } = await sb.from('jours').delete().eq('numero', n);
    if (eJ) { toast('\u26A0\uFE0F ' + eJ.message, false); return; }
  }
  joursRemoved = [];

  for (const [oldN, newN] of mapping) {
    if (oldN === newN) continue;
    const { error: e1 } = await sb.from('arbres').update({ jour: -oldN }).eq('jour', oldN);
    if (e1) { toast('\u26A0\uFE0F ' + e1.message, false); return; }
  }
  for (const [oldN, newN] of mapping) {
    if (oldN === newN) continue;
    const { error: e2 } = await sb.from('arbres').update({ jour: newN }).eq('jour', -oldN);
    if (e2) { toast('\u26A0\uFE0F ' + e2.message, false); return; }
  }

  const { data: dbJours, error: eR } = await sb.from('jours').select('numero').order('numero');
  if (eR) { toast('\u26A0\uFE0F ' + eR.message, false); return; }
  const existing = new Set((dbJours || []).map((r) => r.numero));
  for (const n of existing) {
    if (!mapping.has(n)) {
      const { error } = await sb.from('jours').delete().eq('numero', n);
      if (error) { toast('\u26A0\uFE0F ' + error.message, false); return; }
    }
  }
  for (const j of ordered) {
    const { error } = await sb.from('jours').upsert({ numero: mapping.get(j.numero), date: j.date });
    if (error) { toast('\u26A0\uFE0F ' + error.message, false); return; }
  }
  joursRows = ordered.map((j) => ({ numero: mapping.get(j.numero), date: j.date }));

  sessionStorage.removeItem('olivemap_banner_ok');
  renderJoursAdmin();
  fillJourSelect();
  renderSheetButtons();
  render();
  toast('📢 Annonce et jours enregistrés.');
});

document.getElementById('btn-refresh-admin').addEventListener('click', loadAdminPanel);

const bootAdmin = sb ? refreshAdminState() : Promise.resolve();

/* ------------------------------------------------------------
   § 14 — DÉMARRAGE (boot, ouverture d'un arbre)
   ------------------------------------------------------------ */
function openTreeById(id) {
  const hit = markers.find((m) => m.f && m.f.properties && m.f.properties.id === id);
  if (!hit) { toast('\u26a0\ufe0f Arbre introuvable (ou pas encore validé).', false); return; }
  const c = hit.f.geometry.coordinates;
  const target = [c[1], c[0]];
  // Zoom d'arrivée : on rapproche si on est trop dézoomé, on ne dézoome jamais sous le niveau actuel
  const zoom = Math.max(map.getZoom(), 17);
  // Durée du vol adaptée à la distance — flyTo suit un arc (léger dézoome puis zoome) quand on est loin
  const dist = map.distance(map.getCenter(), target);
  // Si l'arbre est encore dans un cluster (zoom bas), on vole puis on ouvre le popup à l'arrivée
  // map.hasLayer : le marqueur est réellement affiché (hors cluster) ; clusterGroup.hasLayer
  // renverrait true même quand il est regroupé, et le popup resterait alors silencieusement fermé.
  const openPop = () => {
    if (map.hasLayer(hit.marker)) hit.marker.openPopup();
    else if (clusterGroup.zoomToShowLayer) clusterGroup.zoomToShowLayer(hit.marker, () => hit.marker.openPopup());
    else hit.marker.openPopup();
  };
  if (map.hasLayer(hit.marker)) {
    openPop();
  } else {
    map.flyTo(target, zoom, { duration: Math.min(2.2, 0.6 + dist / 4000) });
    map.once('moveend', openPop);
  }
}

bootAdmin.finally(() => {
  Promise.all([load(), loadEventBanner()]).then(() => loadPois()).then(() => {
    const wantedId = new URLSearchParams(location.search).get('arbre');
    if (wantedId) openTreeById(wantedId);
  });
}).catch(() => {
  toast('⚠️ Impossible de charger <code>' + PROJET.fallback + '</code>. Vérifie le fichier.', false);
});

/* ------------------------------------------------------------
   § 15 — INSTALLATION PWA & SERVICE WORKER
   ------------------------------------------------------------ */
let deferredInstall = null;
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
  if (!isStandalone()) {
    btnInstall.style.display = '';
  }
});

const btnInstall = document.getElementById('btn-install');
if (btnInstall) {
if (!isStandalone()) {
  btnInstall.style.display = '';
}
btnInstall.addEventListener('click', async () => {
  if (deferredInstall) {
    deferredInstall.prompt();
    const { outcome } = await deferredInstall.userChoice;
    if (outcome === 'accepted') toast('📲 Olivemap installé !');
    deferredInstall = null;
    btnInstall.style.display = 'none';
    return;
  }
  if (isIos) {
    toast('📲 Sur iPhone, l’installation passe par Safari : ouvre Olivemap dans <strong>Safari</strong>, touche ⬆️ <strong>Partager</strong> puis « Sur l’écran d’accueil ».', true);
  } else {
    toast('📲 Ce navigateur (par ex. DuckDuckGo) ne permet pas d’installer l’appli. Ouvre Olivemap dans <strong>Chrome</strong> : menu ⋮ → « Installer l’application ».', true);
  }
});

window.addEventListener('appinstalled', () => {
  deferredInstall = null;
  btnInstall.style.display = 'none';
});
}

// Service worker : enregistrement (le fichier sw.js ne s'executait jamais sans cela)
// + demande de pre-cache des geojson du projet actif (le SHELL statique du sw est neutre).
if ('serviceWorker' in navigator) {
  const sendProjetToSw = (sw) => {
    if (sw) sw.postMessage({ type: 'PRECACHE_PROJET', urls: [PROJET.fallback, PROJET.limite].filter(Boolean) });
  };
  navigator.serviceWorker.register('./sw.js').catch(() => {});
  if (navigator.serviceWorker.controller) sendProjetToSw(navigator.serviceWorker.controller);
  else navigator.serviceWorker.addEventListener('controllerchange', () => sendProjetToSw(navigator.serviceWorker.controller));
}
