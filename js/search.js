/* Olivemap — barre de recherche d'adresse (Photon / komoot, données © OpenStreetMap) */

// Initialise la recherche : autocomplétion dès 3 lettres (débouncée 400 ms, 6 résultats),
// orientée sur le centre du projet passé en paramètre. Un clic sur un résultat fait voler
// la carte vers l'adresse avec un marqueur temporaire 🔎.
export function initAddressSearch({ map, center }) {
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
    u.searchParams.set('lat', center[0]);
    u.searchParams.set('lon', center[1]);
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
  // Ferme les suggestions dès qu'on touche en dehors du champ.
  document.addEventListener('click', (e) => {
    if (e.target && e.target.closest && e.target.closest('#search-wrap')) return;
    closeSearch();
  });
}
