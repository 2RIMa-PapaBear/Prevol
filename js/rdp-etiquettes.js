// Références des zones R, P, D (« R 278 », « D 18 A2 ») : au centre de leur zone dès que le texte y tient en
// entier ; sinon juste à côté, reliées à la zone par un trait fin. Les zones de même contour partagent un bloc.
// Module métier, sans DOM : coordonnées écran (carte) ou page (PDF), mêmes unités partout.

// Référence affichée d'une zone : son nom SIA (« R 278 », « D 18 A2 », « R 196 C SUP »), sans le préfixe
// « LF- » des données openAIP. Null pour un nom qui n'est pas celui d'une zone R, P ou D.
export function nomRmzTmz(nom, type) {
    const reste = String(nom || '').toUpperCase().replace(/^LF-/, '').replace(/\b(?:RMZ|TMZ)\b[-\s]*/g, ' ').replace(/\s+/g, ' ').trim();
    return reste ? `${type} ${reste}` : type;
}

export function referenceRdp(nom) {
    const n = String(nom || '').trim().replace(/^LF-/i, '').replace(/\s+/g, ' ');
    const cba = n.match(/^CBA ?(\d+[A-Z]*)\b/i);
    if (cba) return `CBA ${cba[1].toUpperCase()}`;
    const m = n.match(/^([RDP]) ?(\d+)(.*)$/i);
    return m ? `${m[1].toUpperCase()} ${m[2]}${m[3]}`.trim() : null;
}

// Légende SCAN OACI 2026 : zone de faible superficie représentée par une croix (seuil retenu : 0,5 NM).
export const ZONE_FAIBLE_SUPERFICIE_NM = 0.5;
export function plusGrandeDimensionNm(ring) {
    const pts = Array.isArray(ring) ? ring : [];
    let max = 0;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        const [la1, lo1] = pts[i], [la2, lo2] = pts[j];
        const dy = (la2 - la1) * 60, dx = (lo2 - lo1) * 60 * Math.cos((la1 + la2) * Math.PI / 360);
        max = Math.max(max, Math.hypot(dx, dy));
    }
    return max;
}
export const zoneFaibleSuperficie = (ring) => Array.isArray(ring) && ring.length >= 3 && plusGrandeDimensionNm(ring) < ZONE_FAIBLE_SUPERFICIE_NM;

// Légende SCAN OACI 2026, RTBA réellement active (AZBA, NOTAM) : hachures larges sur toute la zone, bord épais ;
// activable de nuit seulement, bord rouge et rose. Inactive : dessinée comme une zone R.
export const RTBA_STYLE = { bordPx: 3, pas: 9, trait: 3, opacite: 0.5, rose: '#F4B6BC', tirets: '12 7' };

// Légende SCAN OACI 2026 : RTBA activable de nuit uniquement. L'export SIA n'a pas de champ « nuit » : zone
// dont chaque créneau d'horaire part du coucher du soleil (SS), finit au lever (SR) ou prolonge la nuit après minuit.
const _BORNE = String.raw`(?:S[SR]\s*(?:[+-]\s*\d{1,3})?|\d{4})`;
const _CRENEAU = new RegExp(`(${_BORNE})\\s*-\\s*(${_BORNE})`, 'g');
export function rtbaNuitSeule(horTxt) {
    const t = String(horTxt || '').replace(/SUM\s*:[^#\n]*/gi, '');
    const creneaux = [...t.matchAll(_CRENEAU)].map((m) => [m[1].replace(/\s+/g, ''), m[2].replace(/\s+/g, '')]);
    if (!creneaux.length) return false;
    return creneaux.every(([a, b]) => /^SS/.test(a) || /^SR/.test(b) || (a === '0000' && /^\d{4}$/.test(b) && +b <= 600));
}

const PLAFOND_CARTE_OACI_FT = 11500;
const _ftLimite = (l) => {
    if (!l || !Number.isFinite(+l.value)) return null;
    if (l.unit === 6) return +l.value * 100;
    if (l.unit === 0) return Math.round(+l.value * 3.28084);
    return +l.value;
};
const _texteLimite = (l) => {
    const ft = _ftLimite(l);
    if (ft == null) return null;
    if (ft <= 0) return 'SFC';
    if (l.unit === 6) return `FL ${String(Math.round(+l.value)).padStart(3, '0')}`;
    return l.ref === 'ASFC' ? `${ft} ASFC` : String(ft);
};
// Légende SCAN OACI 2026 : limite double, la plus haute des deux, valeur ASFC puis valeur publiée (« 1500 ASFC/2000 »).
export const texteLimiteDouble = (texte, l2) => (l2 && Number.isFinite(+l2.value) ? `${Math.round(+l2.value)} ASFC/${texte}` : texte);
export function altitudesRdp(plancher, plafond, altitudeMax = null, gestionnaire = null, { plancher2 = null, plafond2 = null } = {}) {
    const haut = _ftLimite(plafond), bas = _ftLimite(plancher);
    if (haut == null) return [];
    const out = [];
    if (Number.isFinite(altitudeMax) && altitudeMax > 0) out.push({ t: `ALT MAX : ${altitudeMax}`, altMax: true });
    const plafondTxt = haut > PLAFOND_CARTE_OACI_FT && plafond.ref !== 'ASFC' ? '+' : texteLimiteDouble(_texteLimite(plafond), plafond2);
    if (bas == null || bas <= 0) out.push({ t: plafondTxt, souligne: true });
    else out.push({ t: plafondTxt, barre: true }, { t: texteLimiteDouble(_texteLimite(plancher), plancher2) });
    if (gestionnaire?.freq) {
        out.push({ t: gestionnaire.freq, freq: true });
        if (gestionnaire.indicatif) out.push({ t: gestionnaire.indicatif, indicatif: true });
    }
    return out;
}

const _dedans = (x, y, pts) => {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const a = pts[i], b = pts[j];
        if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
};
const _distSeg = (x, y, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2));
    return { d: Math.hypot(x - a.x - t * dx, y - a.y - t * dy), x: a.x + t * dx, y: a.y + t * dy };
};
// Point du contour le plus proche de (x, y).
export function plusProcheContour(x, y, pts) {
    let best = null;
    for (let i = 0; i < pts.length; i++) {
        const r = _distSeg(x, y, pts[i], pts[(i + 1) % pts.length]);
        if (!best || r.d < best.d) best = r;
    }
    return best;
}
const _coupe = (a, b, c, d) => {
    const o = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    return ((o(c, d, a) > 0) !== (o(c, d, b) > 0)) && ((o(a, b, c) > 0) !== (o(a, b, d) > 0));
};
const _coins = (r) => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];
// Le contour traverse-t-il le rectangle (bord coupé ou sommet dedans) ?
function _contourDansRect(r, pts) {
    const c = _coins(r);
    for (const p of pts) if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) return true;
    for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        for (let k = 0; k < 4; k++) if (_coupe(a, b, c[k], c[(k + 1) % 4])) return true;
    }
    return false;
}
const _recouvre = (a, b, m = 0) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;
const _aire = (pts) => {
    let s = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a.x * b.y - b.x * a.y; }
    return Math.abs(s) / 2;
};
// Polygone coupé par un rectangle (Sutherland-Hodgman) : sert à mesurer la part visible d'une zone.
function _coupeRect(pts, c) {
    let out = pts;
    const bords = [
        [(p) => p.x >= c.x0, (a, b) => ({ x: c.x0, y: a.y + (b.y - a.y) * (c.x0 - a.x) / (b.x - a.x) })],
        [(p) => p.x <= c.x1, (a, b) => ({ x: c.x1, y: a.y + (b.y - a.y) * (c.x1 - a.x) / (b.x - a.x) })],
        [(p) => p.y >= c.y0, (a, b) => ({ x: a.x + (b.x - a.x) * (c.y0 - a.y) / (b.y - a.y), y: c.y0 })],
        [(p) => p.y <= c.y1, (a, b) => ({ x: a.x + (b.x - a.x) * (c.y1 - a.y) / (b.y - a.y), y: c.y1 })],
    ];
    for (const [dedans, inter] of bords) {
        const src = out;
        out = [];
        for (let i = 0; i < src.length; i++) {
            const a = src[i], b = src[(i + 1) % src.length];
            if (dedans(b)) { if (!dedans(a)) out.push(inter(a, b)); out.push(b); }
            else if (dedans(a)) out.push(inter(a, b));
        }
        if (!out.length) break;
    }
    return out;
}
// Distance d'un rectangle à un contour (0 si le contour le traverse).
function _distRectContour(r, pts) {
    if (_contourDansRect(r, pts)) return 0;
    const c = _coins(r);
    let d = Infinity;
    for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        for (const q of c) d = Math.min(d, _distSeg(q.x, q.y, a, b).d);
        const dx = Math.max(r.x - a.x, 0, a.x - r.x - r.w), dy = Math.max(r.y - a.y, 0, a.y - r.y - r.h);
        d = Math.min(d, Math.hypot(dx, dy));
    }
    return d;
}
const _cmpNom =(a, b) => String(a).localeCompare(String(b), 'fr', { numeric: true });

// zones : [{ nom, pts: [{x,y}] }] ; vue : { x0, y0, x1, y1 } ; occupes : [{ x, y, w, h }] ;
// mesure(lignes) → { w, h } du bloc de texte ; marge : écart minimal avec les autres textes et symboles.
// Retour : [{ lignes, x, y, w, h, dedans, trait: { x1, y1, x2, y2 } | null }] (x, y : coin haut gauche du bloc).
// cadre : partie visible de la carte (par défaut, vue) ; seules les zones visibles au moins à visibleMin
// (50 % de leur surface) reçoivent leur référence. bande : épaisseur de la bande hachurée, à l'intérieur de
// chaque zone ; aucune référence ne touche le contour ni la bande d'une zone R, P, D, la sienne comme les autres.
export function placerEtiquettesRdp(zones, { vue, cadre = vue, occupes = [], mesure, evites = [], marge = 2, ecarts = [10, 16, 24, 36], visibleMin = 0.5, bande = 0, penetration = bande + 3 } = {}) {
    const dansVue = (r) => r.x >= vue.x0 && r.y >= vue.y0 && r.x + r.w <= vue.x1 && r.y + r.h <= vue.y1;
    // Zones visibles, avec leur emprise.
    const zs = [], traits = [];
    for (const z of zones || []) {
        if (!z?.nom || !Array.isArray(z.pts) || z.pts.length < 3) continue;
        let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
        for (const p of z.pts) { bx0 = Math.min(bx0, p.x); by0 = Math.min(by0, p.y); bx1 = Math.max(bx1, p.x); by1 = Math.max(by1, p.y); }
        if (bx1 < vue.x0 || bx0 > vue.x1 || by1 < vue.y0 || by0 > vue.y1) continue;
        traits.push({ pts: z.pts, bb: { x0: bx0, y0: by0, x1: bx1, y1: by1 } });
        const aire = _aire(z.pts);
        const visible = aire > 0 ? _aire(_coupeRect(z.pts, cadre)) : 0;
        if (!(aire > 0) || visible < visibleMin * aire) continue;
        zs.push({ ...z, bb: { x0: bx0, y0: by0, x1: bx1, y1: by1 }, aire });
    }
    // Points de chaque zone (dans la vue), du plus central au moins central.
    const centres = (z, n = 24) => {
        const x0 = Math.max(z.bb.x0, vue.x0), x1 = Math.min(z.bb.x1, vue.x1);
        const y0 = Math.max(z.bb.y0, vue.y0), y1 = Math.min(z.bb.y1, vue.y1);
        const out = [];
        if (x1 <= x0 || y1 <= y0) return out;
        const sx = (x1 - x0) / n, sy = (y1 - y0) / n;
        for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
            const x = x0 + i * sx, y = y0 + j * sy;
            if (!_dedans(x, y, z.pts)) continue;
            const bord = plusProcheContour(x, y, z.pts).d;
            const vueBord = Math.min(x - vue.x0, vue.x1 - x, y - vue.y0, vue.y1 - y);
            out.push({ x, y, s: Math.min(bord, vueBord + 0.5 * bord) });
        }
        return out.sort((a, b) => b.s - a.s);
    };
    for (const z of zs) { z.cands = centres(z); z.pole = z.cands[0] || { x: (z.bb.x0 + z.bb.x1) / 2, y: (z.bb.y0 + z.bb.y1) / 2 }; }
    const memeContour = (a, b) => ['x0', 'y0', 'x1', 'y1'].every((k) => Math.abs(a.bb[k] - b.bb[k]) <= 2)
        && Math.abs(a.aire - b.aire) <= 0.02 * Math.max(a.aire, b.aire);
    const groupes = [];
    for (const z of zs.sort((a, b) => a.aire - b.aire)) {
        const g = groupes.find((gr) => memeContour(gr.zones[0], z));
        if (g) { if (!g.zones.some((o) => o.nom === z.nom)) g.zones.push(z); } else groupes.push({ zones: [z] });
    }
    const prises = occupes.map((o) => ({ ...o }));
    let eviter = false;
    const libre = (r) => !prises.some((p) => _recouvre(r, p, marge)) && !(eviter && evites.some((p) => _recouvre(r, p, marge)));
    // Contours et bandes hachurées de toutes les zones R, P, D affichées (même sans référence) : à distance.
    const loinDesTraits = (r) => traits.every((t) => {
        const m = bande + marge;
        if (r.x > t.bb.x1 + m || r.x + r.w < t.bb.x0 - m || r.y > t.bb.y1 + m || r.y + r.h < t.bb.y0 - m) return true;
        const d = _distRectContour(r, t.pts);
        return d >= (_dedans(r.x, r.y, t.pts) ? m : marge);
    });
    const res = [];
    for (const g of groupes) {
        const ref = g.zones[0]; // la plus petite : le bloc doit tenir dans toutes
        const blocs = [...g.zones].sort((a, b) => _cmpNom(a.nom, b.nom))
            .flatMap((z) => (Array.isArray(z.lignes) && z.lignes.length ? z.lignes : [{ t: z.nom }]));
        const lignes = blocs.map((l) => l.t);
        const { w, h } = mesure(lignes, blocs);
        const chercher = () => {
            let pose = null;
            const tientDansZones = (r, ecart) => g.zones.every((z) => _coins(r).every((p) => _dedans(p.x, p.y, z.pts))
                && _distRectContour(r, z.pts) >= ecart);
            let secours = null;
            const sCentre = (ref.cands[0]?.s ?? 0) * 0.5;
            for (const c of ref.cands) {
                const r = { x: c.x - w / 2, y: c.y - h / 2, w, h };
                if (secours && c.s < sCentre) break;
                if (!dansVue(r) || !tientDansZones(r, marge) || !libre(r)) continue;
                if (c.s >= sCentre && tientDansZones(r, bande + marge) && loinDesTraits(r)) { pose = r; break; }
                secours ??= r;
            }
            pose ??= secours;
            if (pose) pose = { ...pose, dedans: true, trait: null };
            // 2) Hors zone, au plus près du contour : points pris tout le long de la limite (partie visible), étiquette
            //    posée contre chacun d'eux (à droite, à gauche, dessus, dessous, en diagonale), à des écarts croissants.
            //    Les positions sont essayées de la plus proche à la plus éloignée : la première libre l'emporte.
            if (!pose) {
                const pts = ref.pts, n = pts.length;
                let perim = 0;
                for (let i = 0; i < n; i++) perim += Math.hypot(pts[(i + 1) % n].x - pts[i].x, pts[(i + 1) % n].y - pts[i].y);
                const pas = Math.max(perim / 160, Math.min(w, h) / 3, 1);
                const echant = [];
                for (let i = 0; i < n; i++) {
                    const a = pts[i], b = pts[(i + 1) % n], l = Math.hypot(b.x - a.x, b.y - a.y);
                    const k = Math.max(1, Math.ceil(l / pas));
                    for (let j = 0; j < k; j++) {
                        const p = { x: a.x + (b.x - a.x) * j / k, y: a.y + (b.y - a.y) * j / k };
                        if (p.x >= vue.x0 && p.x <= vue.x1 && p.y >= vue.y0 && p.y <= vue.y1) echant.push(p);
                    }
                }
                const cands = [];
                for (const p of echant) {
                    for (const d of ecarts) {
                        for (const [x, y] of [
                            [p.x + d, p.y - h / 2], [p.x - d - w, p.y - h / 2], [p.x - w / 2, p.y - d - h], [p.x - w / 2, p.y + d],
                            [p.x + d, p.y - d - h], [p.x - d - w, p.y - d - h], [p.x + d, p.y + d], [p.x - d - w, p.y + d],
                        ]) {
                            // Estimation : distance de l'extrémité du soulignement la plus proche au point du contour.
                            const e = Math.min(Math.hypot(x - p.x, y + h - p.y), Math.hypot(x + w - p.x, y + h - p.y));
                            cands.push({ x, y, e });
                        }
                    }
                }
                cands.sort((a, b) => a.e - b.e);
                for (const c of cands) {
                    const r = { x: c.x, y: c.y, w, h };
                    if (!dansVue(r) || !libre(r) || !loinDesTraits(r)) continue;
                    if (g.zones.some((z) => _contourDansRect(r, z.pts) || _coins(r).some((p) => _dedans(p.x, p.y, z.pts)))) continue;
                    // Trait de rappel : de l'extrémité du soulignement la plus proche jusqu'au contour.
                    let trait = null;
                    for (const b of [{ x: r.x, y: r.y + r.h }, { x: r.x + r.w, y: r.y + r.h }]) {
                        const q = plusProcheContour(b.x, b.y, ref.pts);
                        if (!trait || q.d < trait.d) trait = { x1: b.x, y1: b.y, x2: q.x, y2: q.y, d: q.d };
                    }
                    const ux = (trait.x2 - trait.x1) / (trait.d || 1), uy = (trait.y2 - trait.y1) / (trait.d || 1);
                    for (const k of [penetration, penetration / 2]) {
                        const x = trait.x2 + ux * k, y = trait.y2 + uy * k;
                        if (_dedans(x, y, ref.pts)) { trait.x2 = x; trait.y2 = y; break; }
                    }
                    pose = { ...r, dedans: false, trait: { x1: trait.x1, y1: trait.y1, x2: trait.x2, y2: trait.y2 } };
                    break;
                }
            }
            return pose;
        };
        eviter = evites.length > 0;
        let pose = chercher();
        if (!pose && eviter) { eviter = false; pose = chercher(); }
        if (!pose) continue; // aucune place libre : pas d'étiquette plutôt qu'un texte sur un autre
        prises.push({ x: pose.x, y: pose.y, w: pose.w, h: pose.h });
        if (pose.trait) {
            const t = pose.trait;
            prises.push({ x: Math.min(t.x1, t.x2), y: Math.min(t.y1, t.y2), w: Math.abs(t.x2 - t.x1) || 1, h: Math.abs(t.y2 - t.y1) || 1 });
        }
        res.push({ lignes, blocs, ...pose });
    }
    return res;
}

export function choisirPlaceEchelle(places, { chiffres = [], autres = [], marge = 1 } = {}) {
    const compte = (r, boites) => boites.filter((b) => _recouvre(r, b, marge)).length;
    let choix = null, mini = null;
    for (const r of places) {
        const s = [compte(r, chiffres), compte(r, autres)];
        if (!mini || s[0] < mini[0] || (s[0] === mini[0] && s[1] < mini[1])) { mini = s; choix = r; }
        if (!s[0] && !s[1]) break;
    }
    return choix;
}

const _DECALAGES_ETIQUETTE = [];
for (let dx = -96; dx <= 96; dx += 8) for (let dy = -45; dy <= 45; dy += 5) _DECALAGES_ETIQUETTE.push([dx, dy]);
_DECALAGES_ETIQUETTE.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

export function placerEtiquetteEspace({ cx, cy, contour, essais, borner, boite, libre, evites = [], marge = 0.5 }) {
    const position = (x0, y0) => { const [x, y] = borner(x0, y0); return { x, y, rect: boite(x, y) }; };
    const sansChiffre = (p) => !evites.some((e) => _recouvre(p.rect, e, marge));
    let defaut = null;
    for (const [dx, dy] of essais) {
        const p = position(cx + dx, cy + dy);
        if (libre(p.rect)) { defaut = p; break; }
    }
    if (!defaut || sansChiffre(defaut)) return defaut;
    for (const [dx, dy] of _DECALAGES_ETIQUETTE) {
        const p = position(defaut.x + dx, defaut.y + dy);
        if (_dedans(p.x, p.y, contour) && sansChiffre(p) && libre(p.rect)) return p;
    }
    return defaut;
}
