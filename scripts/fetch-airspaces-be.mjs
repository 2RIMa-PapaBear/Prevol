#!/usr/bin/env node
// Espaces aériens de l'AIP belge (skeyes) → data/be-airspaces.json, une fois par cycle AIRAC :
//   ENR 2.1 : TMA, CTA (FIR, UIR et UTA écartées : au-dessus du VFR ou sans limite propre) ;
//   AD 2.17 : CTR, ATZ, RMZ et TMZ des aérodromes ;
//   ENR 5.1 : zones P, R et D ;
//   ENR 2.2 : TMA 2 à 4 de Luxembourg, CTR 2 de Kleine-Brogel, zones R 18 ;
//   ENR 5.2 : TRA, TSA, CBA, HTA, LFA (Belgique et Luxembourg) ;
//   ENR 5.5 : sites sportifs (vol à voile, parachutage, ballons, voltige), zones Golf de vol à basse hauteur.
// Même format compact que data/sia-airspaces.json. En Belgique et au Luxembourg, openAIP n'est jamais utilisé.
// Source : le paquet eAIP posé à la main dans « telechargement AIRAC/eAIP_Package/eAIP_Package_MM-AAAA/ ».
//
// Segments « along the … border » : frontières du SIA (data/frontieres.json) quand la paire de pays y est,
// sinon contour Eurostat GISCO de data/territoire-be-lu.json ; sans tracé trouvé, ligne droite et zone marquée
// « fa » (frontière approchée), signalée dans son étiquette.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { paquetBelge, cycleAirac, grilleTableau } from './fetch-freq-be.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));
const NM_DEG = 1 / 60;

const texte = (h) => h.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&').replace(/[‐-―]/g, '-').replace(/\s+/g, ' ').trim();

export function coord(s) {
    const m = String(s).match(/(\d{2})(\d{2})(\d{2}(?:\.\d+)?)\s*([NS])\s*(\d{3})(\d{2})(\d{2}(?:\.\d+)?)\s*([EW])/);
    if (!m) return null;
    const lat = (+m[1] + +m[2] / 60 + +m[3] / 3600) * (m[4] === 'S' ? -1 : 1);
    const lon = (+m[5] + +m[6] / 60 + +m[7] / 3600) * (m[8] === 'W' ? -1 : 1);
    return [+lon.toFixed(5), +lat.toFixed(5)];
}

// Point à `nm` milles nautiques de `c` au relèvement vrai `deg` (approximation plane, suffisante sous 30 NM).
function decale(c, nm, deg) {
    const r = deg * Math.PI / 180;
    const dLat = nm * NM_DEG * Math.cos(r);
    const dLon = nm * NM_DEG * Math.sin(r) / Math.cos(c[1] * Math.PI / 180);
    return [+(c[0] + dLon).toFixed(5), +(c[1] + dLat).toFixed(5)];
}
const cap = (c, p) => {
    const dx = (p[0] - c[0]) * Math.cos(c[1] * Math.PI / 180), dy = p[1] - c[1];
    return (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
};
export function cercle(c, nm, n = 72) {
    const pts = [];
    for (let i = 0; i < n; i++) pts.push(decale(c, nm, i * 360 / n));
    pts.push(pts[0]);
    return pts;
}
export function arc(debut, centre, nm, fin, horaire) {
    let a0 = cap(centre, debut), a1 = cap(centre, fin);
    let balayage = horaire ? (a1 - a0 + 360) % 360 : -((a0 - a1 + 360) % 360);
    if (Math.abs(balayage) < 1e-6) balayage = horaire ? 360 : -360;
    const n = Math.max(4, Math.ceil(Math.abs(balayage) / 5));
    const pts = [];
    for (let i = 1; i < n; i++) pts.push(decale(centre, nm, a0 + balayage * i / n));
    return pts;
}

// Reste d'un morceau non lu : arc ou cercle d'une autre tournure, ou texte après un sommet.
const tournureInconnue = (reste, tete) => /\barc\b|\bcircle\b/i.test(reste) || !!tete;
// Texte des limites latérales → anneau [lon, lat] fermé, et liste des segments frontière (indices dans l'anneau).
export function limitesLaterales(txt) {
    const t = String(txt).replace(/\(\d\)/g, ' ').replace(/\s+/g, ' ').trim();
    // « A circle, 3 NM radius, centred on P », « A circle radius 2.5 NM centered on P » (« at » aussi)
    const c = t.match(/^A circle,?\s*(?:radius\s*)?([\d.]+)\s*(NM|KM|M)\s*(?:radius)?,?\s*cent(?:red|ered) (?:on|at)\s*([^.]+)/i);
    if (c) {
        const centre = coord(c[3]);
        const r = +c[1] * (/KM/i.test(c[2]) ? 1 / 1.852 : /^M$/i.test(c[2]) ? 1 / 1852 : 1);
        return centre ? { anneau: cercle(centre, r), frontieres: [] } : null;
    }
    // Tiret oublié entre deux sommets (« 0055454E 504519N », TMA 1 de Maastricht) : rétabli.
    const morceaux = t.replace(/\.$/, '').replace(/\s+-\s+(?=and traced\b)/gi, ' ').replace(/(traced\s+\S+\s+to)\s+-\s+/gi, '$1 ').replace(/([EW])\s*-(?=\d{6})/g, '$1 - ').replace(/(\d[EW])\s+(?=\d{6}(?:\.\d+)?\s*[NS]\b)/g, '$1 - ').split(/\s+-\s+/);
    const anneau = [];
    const frontieres = [];
    const km = (v, u) => +v * (/KM/i.test(u) ? 1 / 1.852 : 1);
    // Arc dont le point d'arrivée est le morceau suivant : « P then a clockwise arc radius 2.5 NM centered on C - Q ».
    let arcEnAttente = null;
    for (const m of morceaux) {
        const a = m.match(/arc of circle,?\s*([\d.]+)\s*(NM|KM)\s*radius,?\s*cent(?:red|ered) (?:on|at)\s*(?:position\s+)?(\S+\s*\S+)\s*and traced\s*(anti-?clockwise|counter-?clockwise|clockwise)\s*to\s*(\S+\s*\S+)/i);
        if (a) {
            const centre = coord(a[3]), fin = coord(a[5]);
            if (!centre || !fin || !anneau.length || arcEnAttente) return null;
            anneau.push(...arc(anneau[anneau.length - 1], centre, km(a[1], a[2]), fin, !/anti|counter/i.test(a[4])), fin);
            continue;
        }
        // Sommet en tête du morceau (suivi éventuellement d'un arc ou d'une frontière).
        const tete = m.match(/^\s*(\d{6}(?:\.\d+)?\s*[NS]\s*\d{7}(?:\.\d+)?\s*[EW])/i);
        let reste = m;
        if (tete) {
            const p = coord(tete[1]);
            if (arcEnAttente) {
                anneau.push(...arc(anneau[anneau.length - 1], arcEnAttente.centre, arcEnAttente.r, p, arcEnAttente.horaire));
                arcEnAttente = null;
            }
            anneau.push(p);
            reste = m.slice(tete[0].length);
        }
        if (!reste.trim()) continue;
        const suite = reste.match(/then an? (anti-?clockwise|counter-?clockwise|clockwise) arc,? radius ([\d.]+)\s*(NM|KM),? cent(?:red|ered) (?:on|at)\s*(\S+\s*\S+)\s*$/i);
        if (suite && anneau.length && !arcEnAttente) {
            const centre = coord(suite[4]);
            if (!centre) return null;
            arcEnAttente = { centre, r: km(suite[2], suite[3]), horaire: !/anti|counter/i.test(suite[1]) };
            continue;
        }
        const b = reste.match(/along (?:the )?([A-Za-z]+-[A-Za-z]+) border|along border ([A-Za-z]+[_-][A-Za-z]+)/i);
        if (b && anneau.length) { frontieres.push({ apres: anneau.length - 1, nom: (b[1] || b[2]).replace('_', '-') }); continue; }
        if (/^\s*along the coast ?line\s*$/i.test(reste)) continue;
        if (/FIR boundary/i.test(reste)) return null;
        // Arc, cercle ou texte d'une tournure non reconnue : la zone est refusée plutôt que d'en prendre un centre
        // pour un sommet (CTR d'Anvers, « centred at »).
        if (tournureInconnue(reste, tete)) return null;
        const p = coord(reste);
        if (p) { anneau.push(p); continue; }
    }
    if (arcEnAttente) return null;
    if (anneau.length < 3) return null;
    const [x0, y0] = anneau[0], [x1, y1] = anneau[anneau.length - 1];
    if (x0 !== x1 || y0 !== y1) anneau.push(anneau[0]);
    return { anneau, frontieres };
}

// « FL 195 / 4 500 FT AMSL », « UNL / GND », « 2 500 FT AMSL », « 1 500 FT AGL » → [valeur, unité(1 ft, 6 FL), sol?]
export function niveau(s) {
    const t = String(s || '').toUpperCase().replace(/\(.*?\)/g, ' ').replace(/(\d)\s+(?=\d{3}\b)/g, '$1').trim();
    if (/^(GND|SFC)/.test(t)) return [0, 1];
    if (/^UNL/.test(t)) return [999, 6];
    // « FL 0 95 » (espace parasite de l'AIP) = FL 95
    let m = t.match(/^FL\s*(\d[\d ]*\d|\d)/);
    if (m) return [+m[1].replace(/ /g, ''), 6];
    m = t.match(/^(\d+)\s*(FT|M)?\s*(AMSL|MSL|ALT|AGL|ASFC|SFC|GND)?/);
    if (!m) return null;
    const ft = /^M$/.test(m[2] || '') ? Math.round(+m[1] / 0.3048) : +m[1];
    return /AGL|ASFC/.test(m[3] || '') ? [ft, 1, 1] : [ft, 1];
}
export function limitesVerticales(s) {
    const [haut, bas] = String(s || '').split(/\s*\/\s*/);
    return { up: niveau(haut), lo: bas !== undefined ? niveau(bas) : [0, 1] };
}

const NOMBRES = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5, SIX: 6, SEVEN: 7, EIGHT: 8, NINE: 9, TEN: 10, ELEVEN: 11, TWELVE: 12 };
// « BRUSSELS TMA EIGHT » → « BRUSSELS TMA 8 », « EBR04 - ELSENBORN 01 » → « EB-R04 ELSENBORN 01 » (noms d'openAIP,
// pour que le dédoublonnage de js/airspaces.js reconnaisse la même zone).
export function nomZone(brut) {
    // Sans accents, comme openAIP (« LIEGE TMA 1 », « CHIEVRES CTR ») : le dédoublonnage compare les noms.
    let n = String(brut).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/Œ/g, 'OE').replace(/œ/g, 'oe')
        .replace(/\(\d\)/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
    n = n.replace(/\b(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE)\b(\s+([A-Z])\b)?/g,
        (_, mot, __, lettre) => `${NOMBRES[mot]}${lettre || ''}`);
    n = n.replace(/^EB([PRD])(\d+[A-Z]?)(?:\s*-\s*|\s+)/, 'EB-$1$2 ');
    n = n.replace(/^((?:TRA\/TSA|TRA|TSA|CBA|ELTSA|HTA|LFA)(?:\d+[A-Z]{0,2}| [A-Z]{1,3}\d?))\s+(?!-)/, '$1 - ');
    return n;
}
const ZONE_ENR52 = /^(?:TRA|TSA|CBA|HTA|LFA|ELTSA)/;
export const typeSport = (nature) => /parachut/i.test(nature || '') ? TYPE.PJE : /glid/i.test(nature || '') ? TYPE.PLANEUR : TYPE.D;
const TYPE = { CTR: 4, TMA: 5, CTA: 34, TMZ: 11, RMZ: 12, R: 15, D: 2, P: 3, PJE: 1, PLANEUR: 14, ATZ: 6 };
function typeDe(nom) {
    const m = nom.match(/^EB-([PRD])\d/);
    if (m) return TYPE[m[1]];
    for (const k of ['CTR', 'TMA', 'CTA', 'RMZ', 'TMZ']) if (new RegExp(`\\b${k}\\b`).test(nom)) return TYPE[k];
    return null;
}
function horaire(txt) {
    const t = String(txt || '').trim();
    if (!t) return { hor: null, horTxt: null };
    if (/^(PERM|H24)\b/i.test(t)) return { hor: 'H24', horTxt: null };
    if (/^(NOTAM|ACT(IVATED)? BY NOTAM)/i.test(t)) return { hor: 'NOTAM', horTxt: t };
    return { hor: 'HX', horTxt: t };
}

// ENR 2.1 et ENR 5.1 : un tableau par espace, son nom dans la légende (caption).
function zonesTableaux(html, section) {
    const out = [];
    for (const [tableau] of html.matchAll(/<table[\s\S]*?<\/table>/gi)) {
        const legende = texte(tableau.match(/<caption[\s\S]*?<\/caption>/i)?.[0] || '');
        if (!legende) continue;
        const nom = nomZone(legende.replace(/\s*\(\d\)\s*/g, ' '));
        let ty = section === 'ENR 5.2' ? (ZONE_ENR52.test(nom) ? TYPE.R : null) : section === 'ENR 5.5' ? TYPE.D : typeDe(nom);
        if (!ty) continue;
        const t = texte(tableau.replace(/<caption[\s\S]*?<\/caption>/i, ''));
        // « Part of Maastricht TMA 1 within the Brussels FIR. For complete description … see AIP the
        // Netherlands » : espace d'un pays voisin dont l'AIP belge ne décrit qu'un morceau. Le garder ferait
        // disparaître le reste avec son double openAIP ; openAIP le donne entier.
        if (/\bPart of\b.{0,60}\bwithin the Brussels FIR\b/i.test(t) || /^PART OF MAASTRICHT\b/.test(nom)) { out.push({ nom, etranger: true, section }); continue; }
        let lat, vert, cl = '', act = null, hor = { hor: null, horTxt: null };
        if (section === 'ENR 5.1' || section === 'ENR 5.2' || section === 'ENR 5.5') {
            // Colonnes du tableau : limites latérales, verticales, nature, horaire ; les lignes suivantes sont
            // les notes. Les renvois « (1) » sont retirés.
            const [ligne] = grilleTableau(tableau);
            if (!ligne || ligne.length < 4) continue;
            const net = (s) => String(s || '').replace(/\(\s*\d\s*\)/g, ' ').replace(/\s+/g, ' ').trim();
            lat = net(ligne[0]); vert = net(ligne[1]);
            act = net(ligne[2]) || null;
            hor = horaire(net(ligne[3]));
            if (section === 'ENR 5.5') ty = typeSport(act);
        } else {
            lat = t.match(/Lateral limits\s*(.*?)\s*Vertical limits/i)?.[1];
            vert = t.match(/Vertical limits\s*(.*?)\s*(?:Airspace class|Type of restriction|Remarks|Time of activity)/i)?.[1]?.replace(/\(incl\)/gi, '');
            cl = (t.match(/Airspace class\s*([A-G])\b/i)?.[1] || '').toUpperCase();
        }
        out.push({ nom, ty, lat, vert, cl, act, ...hor, section });
    }
    return out;
}

// AD 2.17 : « 1 Designation Kortrijk RMZ / TMZ Lateral limits … 2 Vertical limits … 3 Airspace classification G ».
function zonesAd217(html, code) {
    const t = texte(html);
    const i = t.indexOf('AD 2.17'), j = t.indexOf('AD 2.18', i);
    if (i < 0) return [];
    const s = t.slice(i, j > i ? j : undefined);
    const out = [];
    for (const m of s.matchAll(/Designation\s+(.*?)\s+Lateral limits\s+(.*?)\s+\d?\s*Vertical limits\s+(.*?)\s+\d?\s*Airspace classification\s+([A-G])?/gi)) {
        const designation = m[1].replace(/\(\d\)/g, ' ').trim();
        const types = ['CTR', 'ATZ', 'RMZ', 'TMZ'].filter(k => new RegExp(`\\b${k}\\b`, 'i').test(designation));
        if (!types.length) continue;
        // « Kortrijk RMZ / TMZ » : une zone par type, comme le SIA (RMZ et TMZ séparées).
        const base = designation.replace(/\b(CTR|ATZ|RMZ|TMZ)\b/gi, '').replace(/[/\s]+$/g, '').replace(/\s*\/\s*/g, ' ').trim();
        for (const k of types) out.push({ nom: nomZone(`${base} ${k}`), ty: TYPE[k], lat: m[2], vert: m[3], cl: (m[4] || '').toUpperCase(), act: null, hor: null, horTxt: null, section: `AD 2.17 ${code}` });
    }
    return out;
}

const cle = (n) => String(n || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^EB([PRD])0*(\d)/, 'EB$1$2');
const PAYS_MOTS = { BELGIAN: 'BE', BELGIUM: 'BE', DUTCH: 'NL', NETHERLANDS: 'NL', FRENCH: 'FR', FRANCE: 'FR', GERMAN: 'DE', GERMANY: 'DE', LUXEMBOURG: 'LU' };
export function paysFrontiere(nom) {
    const p = String(nom || '').toUpperCase().split(/[-_ ]+/).map(m => PAYS_MOTS[m]).filter(Boolean);
    return p.length === 2 ? p.sort().join('-') : null;
}

export function chargerFrontieres(racine = ROOT) {
    const lignes = [];
    const fr = path.join(racine, 'data', 'frontieres.json');
    if (fs.existsSync(fr)) {
        for (const it of JSON.parse(fs.readFileSync(fr, 'utf8')).items || []) {
            lignes.push({ paire: [...it.pays].sort().join('-'), pts: it.c.map(([la, lo]) => [lo, la]), ferme: false, sia: true });
        }
    }
    const te = path.join(racine, 'data', 'territoire-be-lu.json');
    if (fs.existsSync(te)) {
        for (const it of JSON.parse(fs.readFileSync(te, 'utf8')).items || []) {
            if (!it.mer) lignes.push({ pays: it.pays, pts: it.c, ferme: true, sia: false });
        }
    }
    return lignes;
}
const d2 = (a, b) => (a[0] - b[0]) ** 2 + ((a[1] - b[1]) * 1.55) ** 2;
const TOLERANCE_SIA = 0.008 ** 2;
const TOLERANCE_GISCO = 0.03 ** 2;
function distSegment(p, a, b) {
    const ax = a[0], ay = a[1] * 1.55, bx = b[0], by = b[1] * 1.55, px = p[0], py = p[1] * 1.55;
    const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
    return (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2;
}
export function suivreLigne(debut, fin, ligne, tol) {
    const pts = ligne.pts;
    const nSeg = pts.length - 1;
    const pres = (p) => {
        let best = 0, dmin = Infinity;
        for (let k = 0; k < nSeg; k++) { const d = distSegment(p, pts[k], pts[k + 1]); if (d < dmin) { dmin = d; best = k; } }
        return [best, dmin];
    };
    const [i, di] = pres(debut), [j, dj] = pres(fin);
    if (di > tol || dj > tol) return null;
    if (i === j) return [];
    if (!ligne.ferme) {
        const out = [];
        if (i < j) for (let k = i + 1; k <= j; k++) out.push(pts[k]);
        else for (let k = i; k > j; k--) out.push(pts[k]);
        return out;
    }
    const avant = [], arriere = [];
    for (let k = (i + 1) % nSeg; ; k = (k + 1) % nSeg) { avant.push(pts[k]); if (k === j) break; }
    for (let k = i; ; k = (k - 1 + nSeg) % nSeg) { arriere.push(pts[k]); if (k === (j + 1) % nSeg) break; }
    const longueur = (l) => [debut, ...l, fin].reduce((s, p, k, t) => s + (k ? Math.sqrt(d2(p, t[k - 1])) : 0), 0);
    return longueur(avant) <= longueur(arriere) ? avant : arriere;
}
export function cheminFrontiere(debut, fin, nom, lignes) {
    const paire = paysFrontiere(nom);
    if (!paire) return null;
    const direct = Math.sqrt(d2(debut, fin));
    const plausible = (c) => c && [debut, ...c, fin].reduce((s, p, k, a) => s + (k ? Math.sqrt(d2(p, a[k - 1])) : 0), 0) <= direct * 4 + 0.01;
    for (const l of lignes.filter(l => l.sia && l.paire === paire)) {
        const c = suivreLigne(debut, fin, l, TOLERANCE_SIA);
        if (plausible(c)) return c;
    }
    for (const pays of paire.split('-').filter(p => p === 'BE' || p === 'LU')) {
        for (const l of lignes.filter(l => !l.sia && l.pays === pays)) {
            const c = suivreLigne(debut, fin, l, TOLERANCE_GISCO);
            if (plausible(c)) return c;
        }
    }
    return null;
}

function construire(z, lignes) {
    const lim = limitesLaterales(z.lat);
    if (!lim) return { erreur: 'limites latérales illisibles' };
    let anneau = lim.anneau;
    let fa = 0;
    if (lim.frontieres.length) {
        const nouveau = [];
        const fr = new Map(lim.frontieres.map(f => [f.apres, f]));
        for (let k = 0; k < anneau.length; k++) {
            nouveau.push(anneau[k]);
            if (fr.has(k) && k + 1 < anneau.length) {
                const chemin = cheminFrontiere(anneau[k], anneau[k + 1], fr.get(k).nom, lignes);
                if (chemin) nouveau.push(...chemin);
                else fa = 1;
            }
        }
        anneau = nouveau;
    }
    const { up, lo } = limitesVerticales(z.vert);
    if (!up) return { erreur: `limites verticales illisibles : ${z.vert}` };
    return {
        item: {
            i: `be-${cle(z.nom)}`, n: z.nom, ty: z.ty, lo, up, f: null, act: z.act, hor: z.hor, cl: z.cl,
            horTxt: z.horTxt, ...(fa ? { fa: 1 } : {}), src: 'AIP-BE', g: { t: 1, c: [anneau] },
        },
    };
}

function main() {
    const racine = paquetBelge(args.paquet);
    const dir = path.join(racine, 'eAIP_Main', 'html', 'eAIP');
    const lire = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
    const enr21 = lire('EB-ENR-2.1-en-GB.html');
    const airac = cycleAirac(enr21);
    const brutes = [...zonesTableaux(enr21, 'ENR 2.1'), ...zonesTableaux(lire('EB-ENR-5.1-en-GB.html'), 'ENR 5.1'),
        ...zonesTableaux(lire('EB-ENR-5.2-en-GB.html'), 'ENR 5.2'),
        ...zonesTableaux(lire('EB-ENR-2.2-en-GB.html'), 'ENR 2.2'),
        ...zonesTableaux(lire('EB-ENR-5.5-en-GB.html'), 'ENR 5.5')];
    for (const f of fs.readdirSync(dir).filter(f => /^EB-AD-2\.E[BL][A-Z]{2}-en-GB\.html$/.test(f)).sort()) {
        brutes.push(...zonesAd217(lire(f), f.slice(8, 12)));
    }
    const lignes = chargerFrontieres();
    const motsNom = (n) => String(n || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean).sort().join(' ');
    const fichierSia = path.join(ROOT, 'data', 'sia-airspaces.json');
    const nomsSia = new Set(fs.existsSync(fichierSia) ? JSON.parse(fs.readFileSync(fichierSia, 'utf8')).items.map(z => motsNom(z.n)) : []);
    const items = [], erreurs = [], etrangers = [], parLeSia = [];
    const vus = new Set();
    for (const z of brutes) {
        if (vus.has(z.nom)) continue;
        vus.add(z.nom);
        if (z.etranger) { etrangers.push(z.nom); continue; }
        if (z.section === 'ENR 2.2' && nomsSia.has(motsNom(z.nom))) { parLeSia.push(z.nom); continue; }
        // Espace en plusieurs morceaux (« Part 1: … Part 2: … ») : un espace par morceau, même nom.
        const parties = z.lat.split(/\bPart \d+\s*:\s*/i).map(s => s.trim()).filter(Boolean);
        parties.forEach((lat, k) => {
            const r = construire({ ...z, lat }, lignes);
            if (r.item && parties.length > 1) r.item.i += `-${k + 1}`;
            if (r.item) items.push(r.item); else erreurs.push(`${z.nom}${parties.length > 1 ? ` partie ${k + 1}` : ''} (${z.section}) : ${r.erreur}`);
        });
    }
    const sortie = { generatedAt: new Date().toISOString(), airac, source: `AIP Belgique (skeyes) ENR 2.1, ENR 2.2, ENR 5.1, ENR 5.2, ENR 5.5, AD 2.17, ${path.basename(racine)}`, count: items.length, items };
    fs.writeFileSync(path.join(ROOT, 'data', 'be-airspaces.json'), JSON.stringify(sortie) + '\n');
    const parType = {};
    for (const it of items) parType[it.ty] = (parType[it.ty] || 0) + 1;
    console.log(`${items.length} espaces belges · AIRAC ${airac} → data/be-airspaces.json`, parType);
    const approchees = items.filter(i => i.fa).map(i => i.n);
    if (approchees.length) console.log(`Frontière approchée (ligne droite) : ${approchees.join(', ')}`);
    if (etrangers.length) console.log(`Espaces voisins laissés à openAIP (partie en FIR de Bruxelles seule) : ${etrangers.join(', ')}`);
    if (parLeSia.length) console.log(`Déjà décrits par le SIA (France) : ${parLeSia.join(', ')}`);
    if (erreurs.length) console.log(`Non repris (${erreurs.length}) :\n  ${erreurs.join('\n  ')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
