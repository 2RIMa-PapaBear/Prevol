// Altitude adaptée aux zones : sur chaque branche, les portions où l'altitude prévue entre dans une
// zone P, R ou D sont abaissées sous son plancher, sans descendre sous
// la hauteur minimale au-dessus du relief. La branche est coupée par des points aux changements
// d'altitude. Calcul pur, sans DOM : l'application au plan est dans map-route-panel.js.
import { zoneKind } from './route-zones.js';

export const MARGE_PLANCHER_FT = 200;   // altitude visée sous le plancher
export const ANTICIPATION_NM = 1;       // descente terminée avant l'entrée dans la zone
export const PORTION_MIN_NM = 3;        // palier plus court fondu dans son voisin le plus bas
export const BORD_NM = 2;               // pas de point à moins de ça d'un terrain
const PAS_NM = 0.25;

// Zones sous lesquelles passer : interdites, réglementées ou dangereuses (P, R, D), à plancher
// au-dessus du sol (une zone qui part du sol ne se passe pas dessous). Les espaces contrôlés
// (CTR, TMA…) ne changent pas l'altitude.
export function zoneAEviter(seg) {
    if (!(seg?.lo > 0)) return false;
    return ['P', 'R', 'D'].includes(zoneKind(seg.zone));
}

const _bas100 = (v) => Math.floor(v / 100) * 100;

// legs : [{ f0, f1, altFt }] (fractions de la route) ; totalNm ; segs : segments de computeRouteAirspaces ;
// solAt(frac) → altitude mini du relief et des obstacles sous la route (ft), ou null ;
// hauteurMiniFt : hauteur légale au-dessus du relief.
// Retour : { branches: [{ idx, morceaux: [{ fa, fb, altFt, zones }] }], conflits: [{ idx, zone, fa, fb, plafondFt, solMiniFt }] }.
// Une branche sans changement a un seul morceau à son altitude d'origine.
export function planZoneAltitudes({ legs, totalNm, segs, solAt = null, hauteurMiniFt = 500 }) {
    const evites = (segs || []).filter(zoneAEviter);
    const branches = [];
    const conflits = [];
    if (!(totalNm > 0)) return { branches, conflits };
    legs.forEach((leg, idx) => {
        const croisiere = leg.altFt;
        const longNm = (leg.f1 - leg.f0) * totalNm;
        const n = Math.max(2, Math.ceil(longNm / PAS_NM));
        // Altitude visée en chaque point : croisière, ou plancher - marge de la zone la plus basse traversée.
        const F = [], cible = [], limite = [];
        for (let k = 0; k <= n; k++) {
            const f = leg.f0 + (leg.f1 - leg.f0) * k / n;
            // On descend zone après zone : passer sous une zone peut faire entrer dans une autre, plus basse
            // (sous la TMA à 2 000 ft, on tombe dans la R à 1 500–2 000 ft qu'on survolait en croisière).
            let alt = croisiere, nom = null;
            const ici = evites.filter(s => f >= s.fa && f <= s.fb);
            for (let tour = 0; tour < 20; tour++) {
                // Zone gênante : plancher pas assez au-dessus, plafond pas assez en dessous.
                const s = ici.find(z => z.lo < alt + MARGE_PLANCHER_FT && z.up > alt - MARGE_PLANCHER_FT);
                if (!s) break;
                alt = _bas100(s.lo - MARGE_PLANCHER_FT);
                nom = s.zone;
            }
            F.push(f); cible.push(alt); limite.push(nom);
        }
        // Descente terminée ANTICIPATION_NM avant l'entrée, remontée une demi-distance après la sortie.
        const avant = Math.ceil(ANTICIPATION_NM / PAS_NM), apres = Math.ceil(ANTICIPATION_NM / 2 / PAS_NM);
        const prof = F.map((_, k) => {
            let a = cible[k], nom = limite[k];
            for (let j = Math.max(0, k - apres); j <= Math.min(n, k + avant); j++) {
                if (cible[j] < a) { a = cible[j]; nom = limite[j]; }
            }
            return { a, nom };
        });
        // Paliers d'altitude constante.
        let paliers = [];
        for (let k = 0; k <= n; k++) {
            const der = paliers[paliers.length - 1];
            if (der && der.altFt === prof[k].a) { der.fb = F[k]; if (prof[k].nom) der.zones.add(prof[k].nom); }
            else {
                if (der) der.fb = F[k];
                paliers.push({ fa: F[k], fb: F[k], altFt: prof[k].a, zones: new Set(prof[k].nom ? [prof[k].nom] : []) });
            }
        }
        // Paliers trop courts (ou collés à un terrain) fondus dans le voisin le plus bas : toujours du côté sûr.
        const court = (p, i) => {
            const nm = (p.fb - p.fa) * totalNm;
            if (i === 0 || i === paliers.length - 1) return nm < BORD_NM;
            return nm < PORTION_MIN_NM;
        };
        for (let garde = 0; paliers.length > 1 && garde < 200; garde++) {
            const i = paliers.findIndex(court);
            if (i < 0) break;
            const g = paliers[i - 1], d = paliers[i + 1];
            const v = !g ? d : !d ? g : (g.altFt <= d.altFt ? g : d);
            const lo = Math.min(v.altFt, paliers[i].altFt);
            const a = v === g ? g : paliers[i], b = v === g ? paliers[i] : d;
            const fusion = { fa: a.fa, fb: b.fb, altFt: lo, zones: new Set([...a.zones, ...b.zones]) };
            paliers.splice(v === g ? i - 1 : i, 2, fusion);
        }
        // Relief : un palier abaissé ne descend pas sous le sol + hauteur mini ; sinon conflit, croisière gardée.
        // Relief inconnu (pas de profil, aucun point lisible) : aucune descente proposée (audit du 06/12/2026, P2-16).
        const morceaux = paliers.map(p => {
            const out = { fa: p.fa, fb: p.fb, altFt: p.altFt, zones: [...p.zones] };
            if (p.altFt >= croisiere) return out;
            const reliefInconnu = () => {
                conflits.push({ idx, zones: out.zones, fa: p.fa, fb: p.fb, plafondFt: p.altFt, solMiniFt: null, reliefInconnu: true });
                return { fa: p.fa, fb: p.fb, altFt: croisiere, zones: [] };
            };
            if (typeof solAt !== 'function') return reliefInconnu();
            let solMax = null;
            const m = Math.max(2, Math.ceil((p.fb - p.fa) * totalNm / PAS_NM));
            for (let k = 0; k <= m; k++) {
                const sol = solAt(p.fa + (p.fb - p.fa) * k / m);
                if (Number.isFinite(sol) && (solMax == null || sol > solMax)) solMax = sol;
            }
            if (solMax == null) return reliefInconnu();
            const mini = Math.ceil((solMax + hauteurMiniFt) / 100) * 100;
            if (p.altFt >= mini) return out;
            conflits.push({ idx, zones: out.zones, fa: p.fa, fb: p.fb, plafondFt: p.altFt, solMiniFt: mini });
            return { fa: p.fa, fb: p.fb, altFt: croisiere, zones: [] };
        });
        // Deux morceaux voisins à la même altitude n'en font qu'un.
        const nets = [];
        for (const m of morceaux) {
            const der = nets[nets.length - 1];
            if (der && der.altFt === m.altFt) { der.fb = m.fb; der.zones.push(...m.zones); } else nets.push({ ...m, zones: [...m.zones] });
        }
        branches.push({ idx, morceaux: nets.length ? nets : [{ fa: leg.f0, fb: leg.f1, altFt: croisiere, zones: [] }] });
    });
    return { branches, conflits };
}

// Nouvelle route : les points de coupure insérés dans chaque branche, et l'altitude de chaque tronçon.
// route : codes [dep, …, arr] ; coords : [{ lat, lon }] alignés sur route ; legs avec f0, f1.
// nomPoint(altFt, descente) → nom du point libre. Retour : { route, alts, points: [{ code?, nom, lat, lon, insereApres }] }.
export function appliquerMorceaux(route, coords, legs, branches, nomPoint) {
    const out = [route[0]];
    const alts = [];
    const points = [];
    branches.forEach((b, i) => {
        const leg = legs[i];
        const a = coords[i], c = coords[i + 1];
        b.morceaux.forEach((m, k) => {
            alts.push(m.altFt);
            if (k === b.morceaux.length - 1) return;
            const t = (m.fb - leg.f0) / (leg.f1 - leg.f0);
            const suivant = b.morceaux[k + 1];
            const p = {
                nom: nomPoint(suivant.altFt, suivant.altFt < m.altFt),
                lat: a.lat + (c.lat - a.lat) * t, lon: a.lon + (c.lon - a.lon) * t,
            };
            points.push(p);
            out.push(p);
        });
        out.push(route[i + 1]);
    });
    return { route: out, alts, points };
}
