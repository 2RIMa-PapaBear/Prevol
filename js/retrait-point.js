// Retrait d'un point de la route : si les deux branches qu'il sépare n'ont pas la même altitude,
// le pilote choisit celle que garde la branche réunie (sans choix, leg-altitudes prendrait la plus basse).
import { state } from './core.js';
import { legAltitudesFor, setLegAltitudes } from './leg-altitudes.js';
import { choisirIntegre } from './confirm-modal.js';

// appliquer() retire effectivement le point (champ des points, puis recalcul). Résout false si annulé.
// indexRoute : rang du point dans state.route, quand il y figure plusieurs fois (aller-retour).
export async function retirerPoint(code, appliquer, indexRoute = null) {
    const route = (Array.isArray(state.route) ? state.route : []).map(c => String(c).toUpperCase());
    const cible = String(code || '').toUpperCase();
    const i = Number.isInteger(indexRoute) && route[indexRoute] === cible ? indexRoute : route.indexOf(cible);
    const stock = (i > 0 && i < route.length - 1) ? legAltitudesFor(route) : null;
    const avant = stock?.alts[i - 1] ?? null, apres = stock?.alts[i] ?? null;
    if (!stock || avant === apres) { appliquer(); return true; }
    const isFr = state.lang === 'fr';
    const lib = (v) => (v == null ? (isFr ? 'Croisière' : 'Cruise') : `${Math.round(v).toLocaleString(isFr ? 'fr-FR' : 'en-US')} ft`);
    const choix = await choisirIntegre({
        titre: isFr ? `Retirer ${code}` : `Remove ${code}`,
        message: isFr
            ? `${route[i - 1]} → ${code} est à ${lib(avant)}, ${code} → ${route[i + 1]} à ${lib(apres)}. Quelle altitude garder pour ${route[i - 1]} → ${route[i + 1]} ?`
            : `${route[i - 1]} → ${code} is at ${lib(avant)}, ${code} → ${route[i + 1]} at ${lib(apres)}. Which altitude for ${route[i - 1]} → ${route[i + 1]}?`,
        choix: [{ label: lib(avant), value: avant ?? 0 }, { label: lib(apres), value: apres ?? 0 }],
    });
    if (choix === undefined) return false;
    const alts = [...stock.alts.slice(0, i - 1), choix || null, ...stock.alts.slice(i + 1)];
    setLegAltitudes(route.filter((_, k) => k !== i), alts);
    appliquer();
    return true;
}
