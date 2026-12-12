/* Olivemap — configuration des projets
 * Un projet = une entite (village, association, entreprise...) :
 * sa propre base Supabase, son territoire (limite geojson + bbox, optionnels) et ses geojson.
 * Le projet actif est choisi via l'URL ?projet=<id> (defaut : DEFAULT_PROJET, memorise en localStorage).
 * Guide complet : README.md, section "Plusieurs projets (?projet=)".
 */
const PROJETS = {
  claret: {
    id: 'claret',
    nom: 'Claret',
    supabaseUrl: 'https://xubbwsvgvtmzrqnkdhug.supabase.co',
    publishableKey: 'sb_publishable_kYKGqGknRPqJyJemHVVNLw_jYRT_N4R',
    center: [43.8619, 3.9047],
    zoom: 16,
    zoneFallback: { lat: 43.8619, lng: 3.9047, km: 3 }, // cercle de secours tant que la limite n'est pas chargee
    limite: 'limite-claret.geojson', // contour affiche + validation des propositions
    fallback: 'arbres.geojson',      // copie hors-ligne des arbres
    adminDomain: '@olivemap.claret',
  },
  demo: {
    id: 'demo',
    nom: 'Démo',
    supabaseUrl: 'https://npdnjebyxvzdzdrjwxgy.supabase.co',
    publishableKey: 'sb_publishable_K0JgwV8UutUwXh_rCCBTww_pL80cR82',
    center: [43.6112, 3.8777], // Montpellier (vue de depart, pas de restriction geo)
    zoom: 13,
    zoneFallback: null, // pas de zone de secours : projet sans restriction geographique
    limite: null,       // pas de contour ni de validation geo des propositions
    fallback: 'arbres-demo.geojson',
    adminDomain: '@olivemap.demo',
  },
};
const DEFAULT_PROJET = 'claret';
