// Saisie sur le log de nav PDF : calculs sans DOM (testés sous Node).
// - détection du passage aux points du plan à partir des positions GPS ;
// - heures proposées (HRA au passage, HEA = heure réelle précédente + temps de branche) ;
// - conversion des tracés au stylet au format des annotations « Ink » de pdf.js.
import { distanceNm } from './geo.js';

export function distNm(a, b) { return distanceNm(a.lat, a.lon, b.lat, b.lon); }

// Heure locale « HH:MM » d'un instant en ms (fuseau de l'appareil) : c'est l'heure que le pilote
// lit à sa montre et inscrit sur le log (HEA, HRA, départ, arrivée).
export function heureLocale(ms) {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// « HH:MM » ou « HHMM » ou « HMM » → minutes depuis minuit, sinon null.
export function lireHeure(txt) {
    const m = String(txt ?? '').trim().match(/^(\d{1,2})[:h.]?(\d{2})$/i);
    if (!m) return null;
    const h = +m[1], mn = +m[2];
    return (h < 24 && mn < 60) ? h * 60 + mn : null;
}

export function ajouterMinutes(hhmm, min) {
    const base = lireHeure(hhmm);
    if (base == null || !Number.isFinite(min)) return '';
    const t = ((base + Math.round(min)) % 1440 + 1440) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

// Suivi des passages, dans l'ordre du plan. Un point est « passé » au plus près de lui,
// à condition d'être entré dans son rayon de capture. On le date dès que l'avion s'en
// éloigne de nouveau (rayon quitté, ou distance remontée de `marge` NM). Un point jamais
// approché est sauté dès que l'avion entre dans le rayon du suivant : pas d'heure inventée.
export function creerSuiviPassages(points, { rayonNm = 2, margeNm = 0.5 } = {}) {
    const pts = (points || []).filter(p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon));
    let idx = 0;
    let best = null;
    const emettre = (out) => {
        out.push({ champ: pts[idx].champ, t: best.t, code: pts[idx].code || '' });
        idx++; best = null;
    };
    return {
        get index() { return idx; },
        get termine() { return idx >= pts.length; },
        reprendre(i) { idx = Math.max(0, Math.min(pts.length, i | 0)); best = null; },
        ajouter(fix) {
            const out = [];
            if (!fix || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lon) || idx >= pts.length) return out;
            for (let garde = 0; garde < pts.length && idx < pts.length; garde++) {
                const d = distNm(fix, pts[idx]);
                if (d <= rayonNm) {
                    if (!best || d < best.d) best = { d, t: fix.t };
                    else if (d > best.d + margeNm) { emettre(out); continue; }
                    break;
                }
                if (best) { emettre(out); continue; }
                const suivant = pts[idx + 1];
                if (suivant && distNm(fix, suivant) <= rayonNm) { idx++; continue; }
                break;
            }
            return out;
        },
    };
}

// HEA remplies d'office : heure de décollage (saisie, sinon détectée par le GPS) + temps prévus
// des branches, de proche en proche. Dès qu'une HRA est remplie, la suite repart de cette heure
// réelle : les HEA suivantes se corrigent seules. Une HEA tapée à la main prime et sert de base.
// Sans heure de décollage, rien n'est calculé.
export function calculerHea(lignes, valeurs, propositions = {}) {
    const out = {};
    const v = valeurs || {};
    const dep = lireHeure(v.hrDep) != null ? v.hrDep : (lireHeure(propositions?.hrDep) != null ? propositions.hrDep : null);
    let base = dep;
    for (const l of lignes || []) {
        let hea = null;
        if (l.champHea && lireHeure(v[l.champHea]) != null) hea = v[l.champHea];
        else if (base != null && Number.isFinite(l.tavMin)) hea = ajouterMinutes(base, l.tavMin);
        if (hea && l.champHea && !v[l.champHea]) out[l.champHea] = hea;
        const reel = l.champHra ? v[l.champHra] : null;
        base = lireHeure(reel) != null ? reel : hea;
    }
    return out;
}

// Trait au stylet (suite de points PDF [x0, y0, x1, y1…]) → objet attendu par
// l'enregistrement de pdf.js 4.10 (annotationType 15 = Ink ; `lines` : 4 NaN puis x, y
// par point pour un segment droit ; `points` : liste InkList).
export const PDFJS_INK = 15;
export function encreVersAnnotation(traits, pageIndex, { couleur = [30, 64, 175], epaisseur = 1.5 } = {}) {
    const valides = (traits || []).filter(t => Array.isArray(t) && t.length >= 2);
    if (!valides.length) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    const lines = [], points = [];
    for (const t of valides) {
        const pts = t.length === 2 ? [t[0], t[1], t[0] + 0.01, t[1] + 0.01] : t;
        const ln = [];
        for (let i = 0; i + 1 < pts.length; i += 2) {
            ln.push(NaN, NaN, NaN, NaN, pts[i], pts[i + 1]);
            x1 = Math.min(x1, pts[i]); x2 = Math.max(x2, pts[i]);
            y1 = Math.min(y1, pts[i + 1]); y2 = Math.max(y2, pts[i + 1]);
        }
        lines.push(ln);
        points.push(pts.slice());
    }
    const m = epaisseur;
    return {
        annotationType: PDFJS_INK, pageIndex,
        rect: [x1 - m, y1 - m, x2 + m, y2 + m],
        color: couleur, thickness: epaisseur, opacity: 1, rotation: 0,
        paths: { lines, points },
    };
}

export async function pageDuLog(pdf) {
    for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const annots = await page.getAnnotations().catch(() => []);
        if (annots.some(a => a.fieldType === 'Tx' && a.fieldName)) return n;
    }
    return 1;
}
