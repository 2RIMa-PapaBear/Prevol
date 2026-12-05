// Liste « Zones le long du tracé » : les espaces traversés dans l'ordre du vol, avec ce qu'il faut faire
// (contact obligatoire, rester dessous, vérifier l'activité). Calcul pur, sans DOM : l'affichage est dans
// route-zones-ui.js. Entrée : les groupes de computeRouteAirspaces (airspace-profile.js).
import { isRdpZone } from './airspace-profile.js';

// Plancher au-dessus de l'altitude prévue, mais à moins de cette marge : zone signalée « restez dessous ».
export const PLANCHER_PROCHE_FT = 1000;

export function zoneKind(name) {
    const n = String(name || '').trim().toUpperCase();
    if (/^SIV\b/.test(n)) return 'SIV';
    if (/^CTR\b/.test(n)) return 'CTR';
    if (/^TMA\b/.test(n)) return 'TMA';
    if (/^CTA\b/.test(n)) return 'CTA';
    if (/^ATZ\b/.test(n)) return 'ATZ';
    if (/^RMZ\b/.test(n)) return 'RMZ';
    if (/^TMZ\b/.test(n)) return 'TMZ';
    if (isRdpZone(n)) {
        const l = n.replace(/^LF-?/, '').trim()[0];
        return l === 'P' ? 'P' : l === 'D' ? 'D' : 'R';
    }
    return 'AUTRE';
}

// Ce que la zone demande au pilote VFR, selon son type et sa classe.
//  interdit  : zone P, classe A ;
//  contact   : clairance (classes B, C, D) ou contact radio obligatoire (ATZ, RMZ) ;
//  activite  : zone R ou D, à vérifier (horaires, NOTAM, AZBA) ;
//  transpondeur : TMZ ;
//  conseille : SIV, classe E et autres espaces contrôlés sans clairance VFR ;
//  info      : le reste.
export function zoneAction(kind, cls) {
    if (kind === 'P') return 'interdit';
    if (kind === 'R' || kind === 'D') return 'activite';
    if (kind === 'TMZ') return 'transpondeur';
    if (kind === 'ATZ' || kind === 'RMZ') return 'contact';
    if (kind === 'SIV') return 'conseille';
    // Classes B, C et D : clairance ATC obligatoire pour y pénétrer en VFR (SERA.6001) ; « contact » reste
    // pour les RMZ et ATZ. Une CTR de classe inconnue est traitée comme contrôlée, par prudence.
    if (kind === 'CTR' || kind === 'TMA' || kind === 'CTA') {
        if (cls === 'A') return 'interdit';
        if (cls === 'B' || cls === 'C' || cls === 'D') return 'clairance';
        if (cls === 'E') return 'conseille';
        return kind === 'CTR' ? 'clairance' : 'conseille';
    }
    return 'info';
}

// Altitude prévue mini et maxi sur [fa, fb], échantillonnée (montée et descente comprises).
function _altRange(altAt, fa, fb) {
    let min = Infinity, max = -Infinity;
    const n = Math.max(4, Math.ceil((fb - fa) * 200));
    for (let i = 0; i <= n; i++) {
        const a = altAt(fa + (fb - fa) * i / n);
        if (!Number.isFinite(a)) continue;
        min = Math.min(min, a); max = Math.max(max, a);
    }
    return Number.isFinite(min) ? { min, max } : null;
}

// Position verticale de la route par rapport à la zone :
//  traverse : la route passe dans la tranche [lo, up] ;
//  dessous  : la zone est au-dessus de la route (plancher > altitude maxi prévue ; limites comprises dans la zone) ;
//  dessus   : la zone est sous la route (plafond < altitude mini prévue).
export function verticalRelation(lo, up, alt) {
    if (!alt) return { rel: 'traverse', margeFt: null };
    if (Number.isFinite(lo) && lo > alt.max) return { rel: 'dessous', margeFt: lo - alt.max };
    if (Number.isFinite(up) && up < alt.min) return { rel: 'dessus', margeFt: alt.min - up };
    return { rel: 'traverse', margeFt: null };
}

// groups : sortie de computeRouteAirspaces. opts :
//  totalNm  : longueur de la route, pour les distances ;
//  altAt    : (frac) → altitude prévue en ft (absente : toutes les zones sont « traverse ») ;
//  freqOf   : (seg, kind, group) → fréquence, si le segment n'en porte pas ;
//  legs     : [{ from, to, f0, f1 }] pour regrouper les zones par branche.
// Retour : { items, passees, resume, branches }. items : zones à retenir, triées par entrée sur le tracé.
// passees : zones survolées ou passées dessous avec de la marge, seulement comptées.
export function buildRouteZoneList(groups, opts = {}) {
    const totalNm = Number.isFinite(opts.totalNm) ? opts.totalNm : null;
    const altAt = typeof opts.altAt === 'function' ? opts.altAt : null;
    const all = [];
    for (const g of Array.isArray(groups) ? groups : []) {
        for (const s of g.segs || []) {
            const zone = String(s.zone || g.name || '').trim();
            if (!zone) continue;
            const kind = zoneKind(zone);
            const lo = Number.isFinite(s.lo) ? s.lo : (Number.isFinite(g.lo) ? g.lo : 0);
            const up = Number.isFinite(s.up) ? s.up : g.up;
            const alt = altAt ? _altRange(altAt, s.fa, s.fb) : null;
            const { rel, margeFt } = verticalRelation(lo, up, alt);
            let freq = s.freq || null;
            if (!freq && typeof opts.freqOf === 'function') freq = opts.freqOf(s, kind, g) || null;
            if (!freq && kind === 'SIV') freq = g.freq || null;
            all.push({
                zone, kind, cls: s.cls || null, action: zoneAction(kind, s.cls || null),
                lo, up, rel, margeFt,
                fa: s.fa, fb: s.fb,
                nmIn: totalNm != null ? s.fa * totalNm : null,
                nmOut: totalNm != null ? s.fb * totalNm : null,
                altMinFt: alt ? alt.min : null, altMaxFt: alt ? alt.max : null,
                freq, service: g.name || null,
                hor: s.hor || null, act: s.act || null,
            });
        }
    }
    // Même zone découpée en plusieurs morceaux par le tracé : une ligne par passage, en gardant l'ordre.
    all.sort((a, b) => a.fa - b.fa || _rang(a) - _rang(b) || a.zone.localeCompare(b.zone));
    const retenue = (z) => z.rel === 'traverse' || (z.rel === 'dessous' && z.margeFt <= PLANCHER_PROCHE_FT);
    const items = all.filter(retenue);
    const passees = all.filter(z => !retenue(z));
    const resume = {
        contacts: items.filter(z => z.rel === 'traverse' && z.action === 'contact').length,
        clairances: items.filter(z => z.rel === 'traverse' && z.action === 'clairance').length,
        interdits: items.filter(z => z.rel === 'traverse' && z.action === 'interdit').length,
        planchers: items.filter(z => z.rel === 'dessous').length,
        activites: items.filter(z => z.rel === 'traverse' && z.action === 'activite').length,
        passees: passees.length,
    };
    const branches = Array.isArray(opts.legs) && opts.legs.length
        ? opts.legs.map(l => ({ ...l, items: items.filter(z => z.fa >= l.f0 - 1e-6 && z.fa < l.f1 - 1e-6) }))
        : null;
    if (branches) {
        // Une zone qui commence pile à l'arrivée appartient à la dernière branche.
        const last = branches[branches.length - 1];
        for (const z of items) if (!branches.some(b => b.items.includes(z))) last.items.push(z);
    }
    return { items, passees, resume, branches };
}

// À position égale : ce qui se contacte d'abord (CTR, ATZ), puis les zones à surveiller, le SIV en dernier.
const RANG = { CTR: 0, ATZ: 1, RMZ: 2, TMZ: 3, P: 4, R: 5, D: 6, TMA: 7, CTA: 8, AUTRE: 9, SIV: 10 };
function _rang(z) { return RANG[z.kind] ?? 9; }

// Bornes [f0, f1] des branches à partir des distances (nm) de chaque branche.
export function legFractions(legs) {
    const tot = legs.reduce((s, l) => s + (Number.isFinite(l.nm) ? l.nm : 0), 0);
    if (!(tot > 0)) return null;
    let acc = 0;
    return legs.map(l => {
        const f0 = acc / tot;
        acc += Number.isFinite(l.nm) ? l.nm : 0;
        return { ...l, f0, f1: acc / tot };
    });
}

// Altitude prévue le long de la route : palier de chaque branche, montée et descente à 300 ft/NM
// depuis et vers chaque terrain où l'avion touche le sol (même pente que plannedAltitudeAt).
// sols : [{ frac, elevFt }] — départ, posés et touch-and-go intermédiaires, arrivée.
const CLIMB_FT_PER_NM = 300;
export function altitudeProfile(legsFrac, { totalNm, sols = [] }) {
    return (frac) => {
        const leg = legsFrac.find(l => frac >= l.f0 && frac <= l.f1) || legsFrac[legsFrac.length - 1];
        let alt = leg.altFt;
        for (const s of sols) {
            alt = Math.min(alt, (s.elevFt || 0) + Math.abs(frac - s.frac) * totalNm * CLIMB_FT_PER_NM);
        }
        return alt;
    };
}

// Zone P active en permanence : horaire publié « H24 », ou pas d'horaire. Une zone P activable par NOTAM
// (horaire « NOTAM », ex. P 48) ne s'allume que sur NOTAM, comme les zones R et D.
export function zonePPermanente(hor) {
    const h = String(hor ?? '').trim().toUpperCase();
    return !h || /\bH24\b/.test(h);
}

function _dansAnneau(lat, lon, ring) {
    let dedans = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [lai, loi] = ring[i], [laj, loj] = ring[j];
        if (((lai > lat) !== (laj > lat)) && lon < (loj - loi) * (lat - lai) / (laj - lai) + loi) dedans = !dedans;
    }
    return dedans;
}
function _cote(a, b, c) {
    return (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
}
function _segmentsSeCoupent(a, b, c, d) {
    const d1 = _cote(c, d, a), d2 = _cote(c, d, b), d3 = _cote(a, b, c), d4 = _cote(a, b, d);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0)) && d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0;
}

// La route (points [lat, lon]) traverse-t-elle la zone (anneau [lat, lon]) ? Un point de la route dans la
// zone, ou un tronçon qui coupe sa limite, suffit : c'est la sélection latérale du profil d'élévation.
export function routeTraverseAnneau(routePts, ring) {
    if (!Array.isArray(routePts) || !routePts.length || !Array.isArray(ring) || ring.length < 3) return false;
    if (routePts.some(([lat, lon]) => _dansAnneau(lat, lon, ring))) return true;
    for (let i = 1; i < routePts.length; i++) {
        for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
            if (_segmentsSeCoupent(routePts[i - 1], routePts[i], ring[j], ring[k])) return true;
        }
    }
    return false;
}
