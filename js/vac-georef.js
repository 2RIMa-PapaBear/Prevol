// Page « ATTERRISSAGE À VUE » d'une VAC SIA géoréférencée par les graduations lat/lon de son cadre.

const RAD = Math.PI / 180;
const M_PAR_DEG = 111320;
const W1252 = new TextDecoder('windows-1252');
const GLYPHES = {
    space: ' ', degree: '°', quoteright: "'", quotesingle: "'", minute: "'", period: '.', comma: ',', hyphen: '-',
    zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};

// Les polices de la partie carte nomment leurs glyphes « MT48 » (= code Windows-1252 48, « 0 ») sans table
// ToUnicode. Le caractère se lit par le code d'origine du glyphe dessiné et la table /Differences de la
// police : l'extraction de texte de pdf.js, elle, déforme ces codes (code 11 → espace, code 32 → blanc…).
export function decodeCar(differences, code, defaut = '') {
    const g = differences?.[code];
    if (!g) return defaut;
    const m = /^MT(\d+)$/.exec(g);
    if (m) return W1252.decode(new Uint8Array([+m[1] & 255]));
    if (GLYPHES[g]) return GLYPHES[g];
    if (/^[A-Za-z]$/.test(g)) return g;
    return defaut;
}

export function lireGraduation(s) {
    const m = /^\s*(\d{1,3})\s*°[^\d]{0,3}?(\d{1,2})\s*['’‘]?[^\d]{0,2}?(?:(\d{1,2}(?:[.,]\d+)?)\s*["”]?)?\s*([NSEW])?\s*$/.exec(s);
    if (!m) return null;
    const deg = +m[1], min = +m[2], sec = m[3] ? parseFloat(m[3].replace(',', '.')) : 0;
    if (min >= 60 || sec >= 60) return null;
    return { deg, min, sec, hemi: m[4] || null, chiffresDeg: m[1].length, val: deg + min / 60 + sec / 3600 };
}

const _mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

export async function lirePage(page, OPS) {
    const vp = page.getViewport({ scale: 1 });
    const ol = await page.getOperatorList();
    const segs = [], cercles = [], formes = [], courbes = [];
    let ctm = vp.transform.slice();
    const pile = [];
    const ap = (x, y) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
    const PEINT = new Map([[OPS.fill, 'f'], [OPS.eoFill, 'f'], [OPS.stroke, 's'], [OPS.closeStroke, 's'],
        [OPS.fillStroke, 'fs'], [OPS.eoFillStroke, 'fs'], [OPS.closeFillStroke, 'fs'], [OPS.closeEOFillStroke, 'fs']]);
    let remplissage = '#000000', pileCouleurs = [], debutFormes = formes.length;
    let trait = { couleur: '#000000', epaisseur: 1, tirets: false }, pileTraits = [], debutSegs = 0, debutCourbes = 0;
    const echelle = () => Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]));
    for (let i = 0; i < ol.fnArray.length; i++) {
        const fn = ol.fnArray[i], a = ol.argsArray[i];
        if (PEINT.has(fn)) {
            for (const f of formes.slice(debutFormes)) { f.peint ??= PEINT.get(fn); f.remplissage ??= remplissage; }
            debutFormes = formes.length;
            if (PEINT.get(fn).includes('s')) {
                for (const sg of segs.slice(debutSegs)) sg.trait ??= trait;
                for (const cb of courbes.slice(debutCourbes)) cb.trait ??= trait;
            }
            debutSegs = segs.length;
            debutCourbes = courbes.length;
        }
        if (fn === OPS.setStrokeRGBColor) trait = { ...trait, couleur: typeof a?.[0] === 'string' ? a[0] : `rgb(${a})` };
        else if (fn === OPS.setStrokeGray) trait = { ...trait, couleur: `gray(${a?.[0]})` };
        else if (fn === OPS.setLineWidth) trait = { ...trait, epaisseur: (a?.[0] || 0) * echelle() };
        else if (fn === OPS.setDash) trait = { ...trait, tirets: Array.isArray(a?.[0]) && a[0].length > 0, motif: Array.isArray(a?.[0]) && a[0].length ? a[0].map(v => v * echelle()) : null };
        else if (fn === OPS.setLineCap) trait = { ...trait, bout: a?.[0] ?? 0 };
        if (fn === OPS.setFillRGBColor) remplissage = typeof a?.[0] === 'string' ? a[0] : `rgb(${a})`;
        else if (fn === OPS.setFillGray) remplissage = `gray(${a?.[0]})`;
        if (fn === OPS.save) { pile.push(ctm); pileCouleurs.push(remplissage); pileTraits.push(trait); }
        else if (fn === OPS.restore) { ctm = pile.pop() || ctm; remplissage = pileCouleurs.pop() ?? remplissage; trait = pileTraits.pop() ?? trait; }
        else if (fn === OPS.transform) ctm = _mul(ctm, a);
        else if (fn === OPS.paintFormXObjectBegin) { pile.push(ctm); if (a?.[0]) ctm = _mul(ctm, a[0]); }
        else if (fn === OPS.paintFormXObjectEnd) ctm = pile.pop() || ctm;
        else if (fn === OPS.constructPath) {
            debutFormes = formes.length;
            debutSegs = segs.length;
            debutCourbes = courbes.length;
            const [ops, c] = a;
            let k = 0, cur = null, debut = null, nCourbes = 0;
            const pts = [];
            // Sous-chemins faits de seuls segments : candidats « barreau de piste » (polygone allongé).
            let sp = [], spCourbe = false;
            let trace = [];
            const finTrace = () => { if (trace.courbe && trace.length > 2) courbes.push({ pts: trace }); trace = []; };
            const bezier = (p0, p1, p2, p3) => {
                for (let i = 1; i <= 8; i++) {
                    const t = i / 8, u = 1 - t;
                    trace.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
                        u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
                }
                trace.courbe = true;
            };
            const finSp = () => { if (sp.length >= 3 && sp.length <= 12 && !spCourbe) formes.push(sp); sp = []; spCourbe = false; };
            for (const op of ops) {
                if (op === OPS.moveTo) { finSp(); finTrace(); cur = debut = ap(c[k], c[k + 1]); k += 2; pts.push(cur); sp.push(cur); trace.push(cur); }
                else if (op === OPS.lineTo) { const n = ap(c[k], c[k + 1]); k += 2; if (cur) segs.push([cur[0], cur[1], n[0], n[1]]); cur = n; sp.push(n); trace.push(n); }
                else if (op === OPS.curveTo) {
                    const p1 = ap(c[k], c[k + 1]), p2 = ap(c[k + 2], c[k + 3]); k += 6;
                    const n = ap(c[k - 2], c[k - 1]);
                    if (cur) bezier(cur, p1, p2, n);
                    cur = n; pts.push(cur); nCourbes++; spCourbe = true;
                }
                else if (op === OPS.curveTo2 || op === OPS.curveTo3) {
                    const p = ap(c[k], c[k + 1]); k += 4;
                    const n = ap(c[k - 2], c[k - 1]);
                    if (cur) bezier(cur, op === OPS.curveTo2 ? cur : p, op === OPS.curveTo2 ? p : n, n);
                    cur = n; pts.push(cur); nCourbes++; spCourbe = true;
                }
                else if (op === OPS.rectangle) {
                    finSp();
                    const [x, y, w, h] = c.slice(k, k + 4); k += 4;
                    const q = [ap(x, y), ap(x + w, y), ap(x + w, y + h), ap(x, y + h)];
                    for (let j = 0; j < 4; j++) segs.push([...q[j], ...q[(j + 1) % 4]]);
                    formes.push(q);
                }
                else if (op === OPS.closePath) { if (cur && debut) segs.push([cur[0], cur[1], debut[0], debut[1]]); cur = debut; }
            }
            finSp();
            finTrace();
            if (nCourbes >= 4 && pts.length >= 4) {
                const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
                const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
                if (w > 1 && w < 25 && Math.abs(w - h) < 0.15 * w) {
                    cercles.push({ x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2, d: w });
                }
            }
        }
    }
    return { segs, cercles, formes, courbes, textes: _textesDessines(ol, OPS, page, vp.transform), W: vp.width, H: vp.height };
}

// Texte tel qu'il est dessiné : chaque glyphe des opérateurs showText, avec son code d'origine,
// positionné par la matrice de texte (une entrée par opérateur showText).
function _textesDessines(ol, OPS, page, ctm0) {
    const textes = [], pile = [], polices = {};
    let ctm = ctm0.slice(), tm = [1, 0, 0, 1, 0, 0], tlm = tm, police = null, taille = 1;
    let ce = 0, me = 0, he = 1, interligne = 0, montee = 0;
    const ligne = (tx, ty) => { tlm = _mul(tlm, [1, 0, 0, 1, tx, ty]); tm = tlm; };
    const afficher = (glyphes) => {
        const f = police || {};
        const echelleL = taille * (f.fontMatrix?.[0] || 0.001);
        let x = 0, x0 = 0, s = '';
        // Un grand saut (plus d'un cadratin) sépare deux étiquettes dessinées par le même opérateur.
        for (const g of glyphes || []) {
            if (typeof g === 'number') {
                const dx = -g * taille / 1000 * he;
                if (Math.abs(dx) > taille) { emettre(s, x0, x); s = ''; x0 = x + dx; }
                x += dx;
                continue;
            }
            if (!g) continue;
            s += decodeCar(f.differences, g.originalCharCode, g.unicode || '');
            x += (g.width * echelleL + ce + (g.isSpace ? me : 0)) * he;
        }
        emettre(s, x0, x);
        tm = _mul(tm, [1, 0, 0, 1, x, 0]);
    };
    const emettre = (s, x0, x1) => {
        const M = _mul(ctm, _mul(tm, [1, 0, 0, 1, x0, 0]));
        if (s.trim()) {
            const t = {
                s, x: M[2] * montee + M[4], y: M[3] * montee + M[5], w: (x1 - x0) * Math.hypot(M[0], M[1]),
                h: taille * Math.hypot(M[2], M[3]), rot: Math.round(Math.atan2(-M[1], M[0]) / RAD),
            };
            // Texte dessiné glyphe par glyphe : le morceau qui prolonge le précédent sur la même ligne s'y ajoute.
            const p = textes[textes.length - 1];
            const ecart = p && p.rot === t.rot && t.rot === 0 && Math.abs(p.y - t.y) < 0.3 * t.h ? t.x - (p.x + p.w) : null;
            if (ecart != null && ecart > -0.3 * t.h && ecart < 0.6 * t.h) {
                p.s += (ecart > 0.15 * t.h ? ' ' : '') + s;
                p.w = t.x + t.w - p.x;
            } else textes.push(t);
        }
    };
    // La police et les réglages de texte font partie de l'état graphique, sauvé et restauré avec la matrice.
    const sauver = () => pile.push({ ctm, police, taille, ce, me, he, interligne, montee });
    const restaurer = () => { const e = pile.pop(); if (e) ({ ctm, police, taille, ce, me, he, interligne, montee } = e); };
    for (let i = 0; i < ol.fnArray.length; i++) {
        const fn = ol.fnArray[i], a = ol.argsArray[i];
        if (fn === OPS.save) sauver();
        else if (fn === OPS.restore) restaurer();
        else if (fn === OPS.transform) ctm = _mul(ctm, a);
        else if (fn === OPS.paintFormXObjectBegin) { sauver(); if (a?.[0]) ctm = _mul(ctm, a[0]); }
        else if (fn === OPS.paintFormXObjectEnd) restaurer();
        else if (fn === OPS.beginText) { tm = tlm = [1, 0, 0, 1, 0, 0]; }
        else if (fn === OPS.setFont) {
            const nom = a[0];
            if (!(nom in polices)) { try { polices[nom] = page.commonObjs.get(nom); } catch { polices[nom] = null; } }
            police = polices[nom];
            taille = a[1];
        }
        else if (fn === OPS.setTextMatrix) { tm = tlm = (Array.isArray(a[0]) ? a[0] : a).slice(0, 6); }
        else if (fn === OPS.moveText) ligne(a[0], a[1]);
        else if (fn === OPS.setLeadingMoveText) { interligne = -a[1]; ligne(a[0], a[1]); }
        else if (fn === OPS.nextLine) ligne(0, -interligne);
        else if (fn === OPS.setLeading) interligne = a[0];
        else if (fn === OPS.setCharSpacing) ce = a[0];
        else if (fn === OPS.setWordSpacing) me = a[0];
        else if (fn === OPS.setHScale) he = a[0] / 100;
        else if (fn === OPS.setTextRise) montee = a[0];
        else if (fn === OPS.showText) afficher(a[0]);
        else if (fn === OPS.nextLineShowText) { ligne(0, -interligne); afficher(a[0]); }
        else if (fn === OPS.nextLineSetSpacingShowText) { me = a[0]; ce = a[1]; ligne(0, -interligne); afficher(a[2]); }
    }
    return textes;
}

function _moindresCarres(A, b) {
    const n = A[0].length;
    const M = Array.from({ length: n }, () => new Array(n + 1).fill(0));
    for (let i = 0; i < A.length; i++) {
        for (let j = 0; j < n; j++) {
            for (let k = 0; k < n; k++) M[j][k] += A[i][j] * A[i][k];
            M[j][n] += A[i][j] * b[i];
        }
    }
    for (let i = 0; i < n; i++) {
        let p = i;
        for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
        [M[i], M[p]] = [M[p], M[i]];
        if (Math.abs(M[i][i]) < 1e-12) return null;
        for (let r = 0; r < n; r++) {
            if (r === i) continue;
            const f = M[r][i] / M[i][i];
            for (let k = i; k <= n; k++) M[r][k] -= f * M[i][k];
        }
    }
    return M.map((r, i) => r[n] / r[i]);
}

function _traits(segs) {
    return {
        H: segs.filter(s => Math.abs(s[3] - s[1]) < 0.15)
            .map(s => ({ y: (s[1] + s[3]) / 2, x0: Math.min(s[0], s[2]), x1: Math.max(s[0], s[2]) })),
        V: segs.filter(s => Math.abs(s[2] - s[0]) < 0.15)
            .map(s => ({ x: (s[0] + s[2]) / 2, y0: Math.min(s[1], s[3]), y1: Math.max(s[1], s[3]) })),
    };
}

function _etiquettes(textes, arp) {
    const lat = [], lon = [];
    const horiz = textes.filter(t => Math.abs(t.rot) <= 2);
    const RE_SUITE = /^\s*\d{1,2}([.,]\d+)?\s*['’‘"”]?\s*[NSEW]?\s*$/;
    const utilises = new Set();
    for (const t of horiz) {
        if (!/^\s*\d{1,3}\s*°/.test(t.s) && !/^\s*\d{2,3}\s*$/.test(t.s)) continue;
        utilises.add(t);
        let s = t.s, der = t, x1 = t.x + t.w, suites = 0;
        for (let k = 0; k < 2; k++) {
            const suiv = horiz
                .filter(u => u !== der && u !== t && RE_SUITE.test(u.s) && (
                    (Math.abs(u.x - t.x) < 10 && u.y > der.y + 1 && u.y - der.y < 12)
                    || (Math.abs(u.y - der.y) < 1.5 && u.x > der.x + der.w - 1 && u.x - (der.x + der.w) < 14)))
                .sort((a, b) => (a.y - b.y) || (a.x - b.x))[0];
            if (!suiv) break;
            utilises.add(suiv);
            s += ' ' + suiv.s;
            der = suiv;
            x1 = Math.max(x1, suiv.x + suiv.w);
            suites++;
        }
        const avecDegre = /°/.test(s);
        if (!avecDegre && !(suites && /['’‘]/.test(s))) continue;
        const g = lireGraduation(avecDegre ? s : s.replace(/^\s*(\d{2,3})/, '$1°'));
        if (!g) continue;
        const estLat = g.chiffresDeg === 2 && g.deg >= 41 && g.deg <= 52 && g.hemi !== 'E' && g.hemi !== 'W';
        const estLon = !estLat && g.deg <= 10 && (avecDegre || g.chiffresDeg === 3);
        const bloc = { x0: t.x, x1, y0: t.y - t.h, y1: der.y };
        if (estLat) lat.push({ v: g.val, bloc });
        else if (estLon) lon.push({ v: (g.hemi === 'W' || (!g.hemi && arp.lon < 0) ? -1 : 1) * g.val, bloc });
    }
    // Minutes seules (« 44' », le degré n'est écrit qu'une fois) : alignées en ligne → longitudes,
    // en colonne → latitudes ; le degré est celui qui place la valeur au plus près de l'ARP.
    const seules = horiz.filter(t => !utilises.has(t) && /^\s*\d{1,2}\s*['’‘]\s*$/.test(t.s) && parseInt(t.s) < 60);
    const auPlusPres = (min, ref) => {
        const sg = ref < 0 ? -1 : 1, d0 = Math.floor(Math.abs(ref));
        return [d0 - 1, d0, d0 + 1].map(dg => sg * (dg + min / 60)).sort((a, b) => Math.abs(a - ref) - Math.abs(b - ref))[0];
    };
    for (const t of seules) {
        const bloc = { x0: t.x, x1: t.x + t.w, y0: t.y - t.h, y1: t.y };
        const min = parseInt(t.s);
        // Les PDF répètent souvent un texte au même endroit : seuls comptent les voisins distincts.
        if (seules.some(u => Math.abs(u.y - t.y) < 1.5 && Math.abs(u.x - t.x) > 5)) lon.push({ v: auPlusPres(min, arp.lon), bloc, seule: true });
        else if (seules.some(u => Math.abs(u.x - t.x) < 3 && Math.abs(u.y - t.y) > 5)) lat.push({ v: auPlusPres(min, arp.lat), bloc, seule: true });
    }
    return { lat, lon };
}

export function resoudrePage(d, arp) {
    const e = _etiquettes(d.textes, arp);
    return _resoudreEtiquettes(d, arp, e.lat.filter(x => !x.seule), e.lon.filter(x => !x.seule));
}

// Plusieurs cadres gradués sur la page (carte et plan de piste, ou encart de situation, à deux échelles) :
// chaque rangée de longitudes ferme un cadre avec les latitudes situées au-dessus d'elle, jusqu'à la
// rangée précédente. Seul le plus grand cadre, la carte elle-même, est retenu.
export function resoudreParCadre(d, arp) {
    const e = _etiquettes(d.textes, arp);
    const lat = e.lat.filter(x => !x.seule), lon = e.lon.filter(x => !x.seule);
    const rangees = [];
    for (const l of [...lon].sort((a, b) => a.bloc.y1 - b.bloc.y1)) {
        const r = rangees.find(g => Math.abs(g.y - l.bloc.y1) < 4);
        if (r) r.lon.push(l); else rangees.push({ y: l.bloc.y1, lon: [l] });
    }
    if (rangees.length < 2) return null;
    const aire = (r) => (r.cadre[2] - r.cadre[0]) * (r.cadre[3] - r.cadre[1]);
    return rangees.map((r, i) => {
        const haut = i ? rangees[i - 1].y : -Infinity;
        return _resoudreEtiquettes(d, arp, lat.filter(x => x.bloc.y1 < r.y && x.bloc.y0 > haut), r.lon);
    }).filter(Boolean).sort((a, b) => aire(b) - aire(a))[0] || null;
}

function _resoudreEtiquettes(d, arp, lat, lon) {
    const { H, V } = _traits(d.segs);
    if (!lat.length || !lon.length || lat.length + lon.length < 3) return null;

    const cadresV = V.filter(v => v.y1 - v.y0 > 80);
    const cadresH = H.filter(h => h.x1 - h.x0 > 80);
    const touche = (pos, lo, hi, cadres, axe) => cadres.some(fr => axe === 'x'
        ? Math.abs(pos - fr.x) < 0.8 && lo >= fr.y0 - 1 && hi <= fr.y1 + 1
        : Math.abs(pos - fr.y) < 0.8 && lo >= fr.x0 - 1 && hi <= fr.x1 + 1);
    const ecart = (a0, a1, b0, b1) => Math.max(0, a0 - b1, b0 - a1);
    const rattacher = (strict) => {
        const pts = [];
        for (const { v, bloc } of lat) {
            const yc = (bloc.y0 + bloc.y1) / 2;
            let best = null;
            for (const h of H) {
                const L = h.x1 - h.x0;
                if (L < 2 || L > 16 || ecart(h.x0, h.x1, bloc.x0, bloc.x1) > 15) continue;
                if (strict && !touche(h.x0, h.y, h.y, cadresV, 'x') && !touche(h.x1, h.y, h.y, cadresV, 'x')) continue;
                const dy = Math.abs(h.y - yc);
                if (dy > 12) continue;
                const sc = dy - L * 0.6;
                if (!best || sc < best.sc) best = { sc, x: (h.x0 + h.x1) / 2, y: h.y };
            }
            if (best) pts.push({ type: 'lat', v, x: best.x, y: best.y });
        }
        for (const { v, bloc } of lon) {
            const xc = (bloc.x0 + bloc.x1) / 2;
            let best = null;
            for (const s of V) {
                const L = s.y1 - s.y0;
                if (L < 2 || L > 16 || ecart(s.y0, s.y1, bloc.y0, bloc.y1) > 15) continue;
                if (strict && !touche(s.y0, s.x, s.x, cadresH, 'y') && !touche(s.y1, s.x, s.x, cadresH, 'y')) continue;
                const dx = Math.abs(s.x - xc);
                if (dx > 20) continue;
                const sc = dx - L * 0.6;
                if (!best || sc < best.sc) best = { sc, x: s.x, y: (s.y0 + s.y1) / 2 };
            }
            if (best) pts.push({ type: 'lon', v, x: best.x, y: best.y });
        }
        const uniques = [];
        for (const p of pts) {
            if (!uniques.some(u => u.type === p.type && Math.abs(u.x - p.x) < 0.5 && Math.abs(u.y - p.y) < 0.5)) uniques.push(p);
        }
        return uniques;
    };
    // Les étiquettes bordent la carte : elles délimitent le cadre même quand leur trait n'est pas retrouvé.
    const etiquettes = [...lat.map(x => ({ ...x, type: 'lat' })), ...lon.map(x => ({ ...x, type: 'lon' }))];
    const strict = _calculer(rattacher(true), d, arp, etiquettes);
    if (strict?.arpDansCadre && strict.rms < 30) return strict;
    const souple = _calculer(rattacher(false), d, arp, etiquettes);
    const ok = [strict, souple].filter(r => r?.arpDansCadre).sort((a, b) => a.rms - b.rms);
    return ok[0] || strict || souple;
}

function _calculer(uniques, d, arp, etiquettes = []) {
    const lat0 = arp.lat, lon0 = arp.lon, cs = Math.cos(lat0 * RAD);
    const ajuster = (P) => {
        if (!P.some(p => p.type === 'lat') || !P.some(p => p.type === 'lon') || P.length < 3) return null;
        const A = [], b = [];
        for (const p of P) {
            if (p.type === 'lon') { A.push([p.x, p.y, 1, 0]); b.push((p.v - lon0) * cs * M_PAR_DEG); }
            else { A.push([-p.y, p.x, 0, 1]); b.push((p.v - lat0) * M_PAR_DEG); }
        }
        // A priori faible « carte orientée nord » : lève l'indétermination quand les graduations
        // ne bordent que deux côtés du cadre ; les mesures l'emportent dès qu'elles voient une rotation.
        const sol = _moindresCarres([...A, [0, 50, 0, 0]], [...b, 0]);
        if (!sol) return null;
        const res = A.map((r, i) => r.reduce((s, x, j) => s + x * sol[j], 0) - b[i]);
        return { sol, res, rms: Math.sqrt(res.reduce((s, x) => s + x * x, 0) / res.length) };
    };
    let P = uniques, f = ajuster(P);
    if (!f) return null;
    while (f.rms > 60 && P.length > 4) {
        let pire = 0;
        f.res.forEach((r, i) => { if (Math.abs(r) > Math.abs(f.res[pire])) pire = i; });
        const f2 = ajuster(P.filter((_, i) => i !== pire));
        if (!f2) break;
        P = P.filter((_, i) => i !== pire);
        f = f2;
    }
    const [p, q, c, e] = f.sol;
    const mParPt = Math.hypot(p, q);
    if (!(mParPt > 0.5 && mParPt < 1000) || f.rms > 150) return null;
    const versLatLon = (x, y) => {
        const E = p * x + q * y + c, N = q * x - p * y + e;
        return [lat0 + N / M_PAR_DEG, lon0 + E / (cs * M_PAR_DEG)];
    };
    const versPoint = (la, lo) => {
        const E = (lo - lon0) * cs * M_PAR_DEG - c, N = (la - lat0) * M_PAR_DEG - e;
        const den = p * p + q * q;
        return [(p * E + q * N) / den, (q * E - p * N) / den];
    };
    const xs = P.map(u => u.x), ys = P.map(u => u.y);
    // Étiquettes à leur place d'après l'ajustement (à 20 pt près), y compris celles sans trait retrouvé.
    for (const { type, v, bloc } of etiquettes) {
        const x = (bloc.x0 + bloc.x1) / 2, y = (bloc.y0 + bloc.y1) / 2;
        const ecartPt = type === 'lat' ? versPoint(v, arp.lon)[1] - y : versPoint(arp.lat, v)[0] - x;
        if (Math.abs(ecartPt) < 20) { xs.push(x); ys.push(y); }
    }
    const cadre = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const arpPt = versPoint(arp.lat, arp.lon);
    let symbole = null;
    for (const cc of d.cercles) {
        const dd = Math.hypot(cc.x - arpPt[0], cc.y - arpPt[1]);
        if (dd < 15 && (!symbole || dd < symbole.dd)) symbole = { x: cc.x, y: cc.y, dd };
    }
    return {
        mParPt, rotDeg: Math.atan2(q, p) / RAD, rms: f.rms, nPoints: P.length,
        versLatLon, versPoint, cadre, arpPt,
        arpDansCadre: _dansCadre(arpPt, cadre, d),
        ecartSymboleM: symbole ? symbole.dd * mParPt : null,
    };
}

function _dansCadre([x, y], [x0, y0, x1, y1], d) {
    const mx = Math.max(30, 0.4 * (x1 - x0)), my = Math.max(30, 0.4 * (y1 - y0));
    return x > Math.max(0, x0 - mx) && x < Math.min(d.W, x1 + mx) && y > Math.max(0, y0 - my) && y < Math.min(d.H, y1 + my);
}

export function estPageAtt(textes) {
    const tout = textes.map(t => t.s).join(' ');
    return /ATT[^A-Za-z0-9]?[A-Za-z]?0\d?\b/.test(tout) || /T{1,2}E\w{0,3}ISS\w{0,2}\W?GE/i.test(tout)
        || /AGE\W{1,2}A\W{1,2}VUE/.test(tout) || /Visual\W?\w?landing/i.test(tout);
}

// Titre seulement : les pages ATT citent les pages APP dans leurs notes.
function _estPageApp(textes) {
    const tout = textes.filter(t => t.y < 60).map(t => t.s).join(' ');
    return /APP[^A-Za-z0-9]?[a-z]?0\d\b/.test(tout) || /APPRO\w{0,2}\W?\w?\W{0,3}A\W{0,3}[VF]U/i.test(tout) || /Visual\s*approach/i.test(tout);
}

const UNITES_M = { m: 1, km: 1000, nm: 1852 };

// Symbole ARP : cercle traversé par une croix de même taille.
export function croixArp(d) {
    const H = d.segs.filter(s => Math.abs(s[3] - s[1]) < 0.15);
    const V = d.segs.filter(s => Math.abs(s[2] - s[0]) < 0.15);
    const croix = [];
    for (const c of d.cercles) {
        const traverse = (s, axe) => axe === 'h'
            ? Math.abs(s[1] - c.y) < 0.3 * c.d && Math.min(s[0], s[2]) <= c.x && Math.max(s[0], s[2]) >= c.x && Math.abs(Math.abs(s[2] - s[0]) - c.d) < 0.5 * c.d
            : Math.abs(s[0] - c.x) < 0.3 * c.d && Math.min(s[1], s[3]) <= c.y && Math.max(s[1], s[3]) >= c.y && Math.abs(Math.abs(s[3] - s[1]) - c.d) < 0.5 * c.d;
        if (H.some(s => traverse(s, 'h')) && V.some(s => traverse(s, 'v'))
            && !croix.some(k => Math.hypot(k.x - c.x, k.y - c.y) < 1)) croix.push(c);
    }
    return croix;
}

// Échelles graphiques « 0 … 500 m » : mètres par point, mesurés entre les traits sous les deux valeurs.
export function echellesGraphiques(d) {
    const V = d.segs.filter(s => Math.abs(s[2] - s[0]) < 0.15);
    const horiz = d.textes.filter(t => Math.abs(t.rot) <= 2);
    const centreX = (t) => {
        const xc = t.x + t.w / 2;
        const trait = V.filter(s => Math.abs(s[0] - xc) < 6 && Math.max(s[1], s[3]) > t.y - t.h - 10 && Math.min(s[1], s[3]) < t.y + 10)
            .sort((a, b) => Math.abs(a[0] - xc) - Math.abs(b[0] - xc))[0];
        return trait ? trait[0] : xc;
    };
    const echelles = [];
    for (const u of horiz) {
        const m = /^\s*(\d+(?:[.,]\d+)?)\s*(m|km|NM)\s*$/i.exec(u.s);
        if (!m) continue;
        const metres = parseFloat(m[1].replace(',', '.')) * UNITES_M[m[2].toLowerCase()];
        const zero = horiz.filter(z => /^\s*0\s*$/.test(z.s) && Math.abs(z.y - u.y) < 2 && z.x < u.x && u.x - z.x < 400)
            .sort((a, b) => b.x - a.x)[0];
        if (!zero || !(metres > 0)) continue;
        const dx = centreX(u) - centreX(zero);
        if (dx >= 10) echelles.push({ mParPt: metres / dx, x: (zero.x + u.x) / 2, y: u.y });
    }
    return echelles;
}

// Secours sans graduations lisibles : échelle graphique + symbole ARP.
export function resoudreParEchelle(d, arp) {
    const croix = croixArp(d);
    if (croix.length !== 1) return null;
    const sym = croix[0];
    const echelles = echellesGraphiques(d);
    if (!echelles.length) return null;
    // Deux échelles différentes : carte et détail de piste sur la même page, le symbole peut être dans le détail.
    if (echelles.some(e => Math.abs(e.mParPt / echelles[0].mParPt - 1) > 0.1)) return null;
    const mParPt = echelles.sort((a, b) => Math.hypot(a.x - sym.x, a.y - sym.y) - Math.hypot(b.x - sym.x, b.y - sym.y))[0].mParPt;
    if (mParPt < 4 || mParPt > 130) return null;
    const cs = Math.cos(arp.lat * RAD);
    const versLatLon = (x, y) => [arp.lat - (y - sym.y) * mParPt / M_PAR_DEG, arp.lon + (x - sym.x) * mParPt / (cs * M_PAR_DEG)];
    const versPoint = (la, lo) => [sym.x + (lo - arp.lon) * cs * M_PAR_DEG / mParPt, sym.y - (la - arp.lat) * M_PAR_DEG / mParPt];
    return { mParPt, rotDeg: 0, rms: null, versLatLon, versPoint, arpPt: [sym.x, sym.y], arpDansCadre: true, ecartSymboleM: 0, parEchelle: true };
}

// Série régulière de traits courts alignés sur un bord (un trait par graduation) : { pos[], pas, k[] }.
function _peignes(traits, cle, posDe) {
    const groupes = new Map();
    for (const t of traits) {
        for (const bout of cle(t)) {
            const g = Math.round(bout * 2) / 2;
            if (!groupes.has(g)) groupes.set(g, []);
            groupes.get(g).push(posDe(t));
        }
    }
    const res = [];
    for (const [bord, liste] of groupes) {
        const pos = [...new Set(liste.map(p => Math.round(p * 100) / 100))].sort((a, b) => a - b);
        if (pos.length < 5) continue;
        const ecarts = pos.slice(1).map((p, i) => p - pos[i]).filter(e => e > 3).sort((a, b) => a - b);
        if (ecarts.length < 4) continue;
        const pas0 = ecarts[Math.floor(ecarts.length / 2)];
        const k = pos.map(p => Math.round((p - pos[0]) / pas0));
        const n = pos.length, sk = k.reduce((s, x) => s + x, 0), sp = pos.reduce((s, x) => s + x, 0);
        const skk = k.reduce((s, x) => s + x * x, 0), skp = k.reduce((s, x, i) => s + x * pos[i], 0);
        const pas = (n * skp - sk * sp) / (n * skk - sk * sk);
        const p0 = (sp - pas * sk) / n;
        const garde = pos.map((p, i) => Math.abs(p - (p0 + k[i] * pas)) < 0.12 * pas);
        const nGarde = garde.filter(Boolean).length;
        if (nGarde < 5 || nGarde < 0.7 * n || pos[n - 1] - pos[0] < 150) continue;
        res.push({ bord, pas, p0, pos: pos.filter((_, i) => garde[i]), k: k.filter((_, i) => garde[i]) });
    }
    return res.sort((a, b) => b.pos.length - a.pos.length);
}

// Graduations lues comme un peigne : l'espacement donne l'échelle, une étiquette lisible (ou à défaut
// le symbole ARP) donne la valeur d'un trait, et chaque trait du peigne devient un point d'ajustement.
export function resoudreParPeigne(d, arp) {
    const { H, V } = _traits(d.segs);
    const courtsH = H.filter(h => h.x1 - h.x0 >= 2 && h.x1 - h.x0 <= 16);
    const courtsV = V.filter(v => v.y1 - v.y0 >= 2 && v.y1 - v.y0 <= 16);
    const pLat = _peignes(courtsH, h => [h.x0, h.x1], h => h.y)[0];
    const pLon = _peignes(courtsV, v => [v.y0, v.y1], v => v.x)[0];
    if (!pLat || !pLon) return null;
    const cs = Math.cos(arp.lat * RAD);
    const { lat, lon } = _etiquettes(d.textes, arp);
    const croix = croixArp(d);
    const echelles = echellesGraphiques(d);
    // Unité d'un pas : minute, demi-minute, 10″… choisie d'après les étiquettes, sinon l'échelle graphique.
    const UNITES = [1, 0.5, 2, 1 / 6, 1 / 3, 5, 0.25];
    const ancrer = (peigne, etiq, sens, val0, unite) => {
        const votes = new Map();
        for (const { v, bloc } of etiq) {
            const c = sens === 'lat' ? (bloc.y0 + bloc.y1) / 2 : (bloc.x0 + bloc.x1) / 2;
            let best = null;
            peigne.pos.forEach((p, i) => { const dd = Math.abs(p - c); if (dd < 12 && (!best || dd < best.dd)) best = { dd, k: peigne.k[i] }; });
            if (!best) continue;
            const v0 = sens === 'lat' ? v + best.k * unite / 60 : v - best.k * unite / 60;
            const cleV = Math.round(v0 * 600000);
            votes.set(cleV, (votes.get(cleV) || 0) + 1);
        }
        const tri = [...votes].sort((a, b) => b[1] - a[1]);
        if (tri.length && (tri.length === 1 || tri[0][1] > tri[1][1])) return { v0: tri[0][0] / 600000, n: tri[0][1] };
        if (val0 == null) return null;
        const pasDeg = unite / 60;
        const v0 = Math.round(val0 / pasDeg) * pasDeg;
        return Math.abs(v0 - val0) < 0.3 * pasDeg ? { v0, n: 0 } : null;
    };
    let meilleur = null;
    for (const unite of UNITES) {
        const mLat = 1852 * unite / pLat.pas, mLon = 1852 * unite * cs / pLon.pas;
        if (Math.abs(mLat / mLon - 1) > 0.06) continue;
        const mParPt = (mLat + mLon) / 2;
        if (mParPt < 2 || mParPt > 200) continue;
        const ech = echelles.length ? echelles.some(e => Math.abs(e.mParPt / mParPt - 1) < 0.1) : null;
        const sym = croix.length === 1 ? croix[0] : null;
        const lat0 = sym ? arp.lat + (sym.y - pLat.p0) * mParPt / M_PAR_DEG : null;
        const lon0 = sym ? arp.lon - (sym.x - pLon.p0) * mParPt / (cs * M_PAR_DEG) : null;
        const aLat = ancrer(pLat, lat, 'lat', lat0, unite);
        const aLon = ancrer(pLon, lon, 'lon', lon0, unite);
        if (!aLat || !aLon) continue;
        const score = aLat.n + aLon.n + (ech ? 3 : ech === false ? -5 : 0);
        const standard = [10000, 12500, 20000, 25000, 50000, 100000, 250000].some(n => Math.abs(mParPt / (n * 0.0254 / 72) - 1) < 0.02);
        if (aLat.n + aLon.n === 0 && !ech && !standard) continue;
        if (!meilleur || score > meilleur.score) meilleur = { score, unite, aLat, aLon };
    }
    if (!meilleur) return null;
    const { unite, aLat, aLon } = meilleur;
    const pts = [
        ...pLat.pos.map((p, i) => ({ type: 'lat', v: aLat.v0 - pLat.k[i] * unite / 60, x: pLat.bord, y: p })),
        ...pLon.pos.map((p, i) => ({ type: 'lon', v: aLon.v0 + pLon.k[i] * unite / 60, x: p, y: pLon.bord })),
    ];
    const r = _calculer(pts, d, arp);
    return r && r.rms < 30 ? { ...r, parPeigne: true } : null;
}

// Barreaux : polygones allongés, axe = plus long côté ; extrémités sur l'axe médian.
export function barreaux(formes) {
    const res = [];
    for (const p of formes) {
        let u = null, lmax = 0;
        for (let i = 0; i < p.length; i++) {
            const a = p[i], b = p[(i + 1) % p.length];
            const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
            if (l > lmax) { lmax = l; u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }
        }
        if (!u || lmax < 12) continue;
        const le = p.map(q => q[0] * u[0] + q[1] * u[1]), tr = p.map(q => -q[0] * u[1] + q[1] * u[0]);
        const l0 = Math.min(...le), l1 = Math.max(...le), t0 = Math.min(...tr), t1 = Math.max(...tr);
        const L = l1 - l0, w = t1 - t0;
        if (L < 12 || w < 0.4 || w > L / 4) continue;
        const tm = (t0 + t1) / 2;
        const pt = (l) => [l * u[0] - tm * u[1], l * u[1] + tm * u[0]];
        if (res.some(r => Math.abs(r.L - L) < 0.5 && Math.hypot(r.A[0] - pt(l0)[0], r.A[1] - pt(l0)[1]) < 0.5)) continue;
        res.push({ A: pt(l0), B: pt(l1), L, w });
    }
    return res;
}

const _capDeg = (A, B) => (Math.atan2(B[0] - A[0], A[1] - B[1]) / RAD + 360) % 360;

// Piste dessinée ↔ seuils SIA : la longueur donne l'échelle, les extrémités la position. Un barreau aligné
// n'est retenu que confirmé par l'échelle graphique, le symbole ARP ou une deuxième piste au bon endroit.
export function resoudreParPiste(d, arp, pistes) {
    const valides = (pistes || []).filter(r => [r.t1?.lat, r.t1?.lon, r.t2?.lat, r.t2?.lon].every(Number.isFinite));
    if (!valides.length) return null;
    const echelles = echellesGraphiques(d);
    const croix = croixArp(d);
    const barres = barreaux(d.formes);
    const cs = Math.cos(arp.lat * RAD);
    const enM = (a, b) => Math.hypot((b.lat - a.lat) * M_PAR_DEG, (b.lon - a.lon) * M_PAR_DEG * cs);
    let meilleur = null;
    for (const r of valides) {
        const lenM = enM(r.t1, r.t2);
        if (lenM < 200) continue;
        const cap = _capDeg([r.t1.lon * cs, -r.t1.lat], [r.t2.lon * cs, -r.t2.lat]);
        for (const b of barres) {
            const capB = _capDeg(b.A, b.B);
            const ecartCap = Math.abs(((capB - cap) % 360 + 540) % 360 - 180);
            if (Math.min(ecartCap, 180 - ecartCap) > 2) continue;
            const mParPt = lenM / b.L;
            if (mParPt < 2 || mParPt > 200) continue;
            const [A, B] = ecartCap < 90 ? [b.A, b.B] : [b.B, b.A];
            const pts = [
                { type: 'lat', v: r.t1.lat, x: A[0], y: A[1] }, { type: 'lon', v: r.t1.lon, x: A[0], y: A[1] },
                { type: 'lat', v: r.t2.lat, x: B[0], y: B[1] }, { type: 'lon', v: r.t2.lon, x: B[0], y: B[1] },
            ];
            const res = _calculer(pts, d, arp);
            if (!res) continue;
            // Échelles du même ordre de grandeur que la piste : toutes doivent concorder (carte et détail
            // de piste à des échelles voisines rendraient le symbole ambigu) ; les autres sont ignorées.
            const proches = echelles.filter(e => e.mParPt / res.mParPt > 1 / 3 && e.mParPt / res.mParPt < 3);
            if (proches.some(e => Math.abs(e.mParPt / res.mParPt - 1) > 0.08)) continue;
            let preuves = 0;
            const quoi = [];
            if (proches.length) { preuves++; quoi.push('echelle'); }
            if (croix.some(c => Math.hypot(c.x - res.arpPt[0], c.y - res.arpPt[1]) * res.mParPt < 60)) { preuves++; quoi.push('croix'); }
            for (const r2 of valides) {
                if (r2 === r) continue;
                const a2 = res.versPoint(r2.t1.lat, r2.t1.lon), b2 = res.versPoint(r2.t2.lat, r2.t2.lon);
                const ok2 = barres.some(x => (Math.hypot(x.A[0] - a2[0], x.A[1] - a2[1]) < 3 && Math.hypot(x.B[0] - b2[0], x.B[1] - b2[1]) < 3)
                    || (Math.hypot(x.A[0] - b2[0], x.A[1] - b2[1]) < 3 && Math.hypot(x.B[0] - a2[0], x.B[1] - a2[1]) < 3));
                if (ok2) { preuves++; quoi.push('piste2'); break; }
            }
            if (!quoi.includes('croix') && !(quoi.length >= 2 && !croix.length)) continue;
            if (!meilleur || preuves > meilleur.preuves || (preuves === meilleur.preuves && b.L > meilleur.L)) {
                meilleur = { preuves, L: b.L, res, quoi };
            }
        }
    }
    // rms null : aucun résidu mesuré (calage par la piste), pas un calage parfait (audit du 06/12/2026).
    return meilleur ? { ...meilleur.res, arpDansCadre: true, rms: null, parPiste: true, preuves: meilleur.quoi } : null;
}

// Points VFR : étiquette (« AS ») près d'un symbole triangle. Ceux hors du cadre sont dessinés au bord
// avec une flèche : ils ne servent qu'à confirmer un calage, pas à le calculer.
export function pointsVfr(d, vrps) {
    const triangles = _triangles(d).map(t => [t.x, t.y]);
    const res = [];
    for (const v of vrps || []) {
        const nom = String(v.name || '').split('-').pop().trim();
        if (!/^[A-Z0-9]{1,4}$/.test(nom)) continue;
        for (const t of d.textes) {
            if (t.s.trim() !== nom || Math.abs(t.rot) > 2) continue;
            const tx = t.x + t.w / 2, ty = t.y - t.h / 2;
            const tri = triangles.filter(q => Math.hypot(q[0] - tx, q[1] - ty) < 25)
                .sort((a, b) => Math.hypot(a[0] - tx, a[1] - ty) - Math.hypot(b[0] - tx, b[1] - ty))[0];
            if (tri && !res.some(r => r.v === v && Math.hypot(r.x - tri[0], r.y - tri[1]) < 1)) res.push({ v, x: tri[0], y: tri[1] });
        }
    }
    return res;
}

function _triangles(d) {
    const res = [];
    for (const f of d.formes) {
        const p = f.length === 4 && Math.hypot(f[3][0] - f[0][0], f[3][1] - f[0][1]) < 0.3 ? f.slice(0, 3) : f;
        if (p.length !== 3) continue;
        const c = p.map((a, i) => Math.hypot(p[(i + 1) % 3][0] - a[0], p[(i + 1) % 3][1] - a[1]));
        if (Math.min(...c) < 3 || Math.max(...c) > 12 || Math.max(...c) / Math.min(...c) > 1.3) continue;
        const x = (p[0][0] + p[1][0] + p[2][0]) / 3, y = (p[0][1] + p[1][1] + p[2][1]) / 3;
        if (!res.some(t => Math.hypot(t.x - x, t.y - y) < 1)) res.push({ x, y, cote: Math.max(...c) });
    }
    return res;
}

const _vfrConfirmes = (r, vfr) => vfr.filter(p => {
    const q = r.versPoint?.(p.v.lat, p.v.lon);
    return q && Math.hypot(q[0] - p.x, q[1] - p.y) * r.mParPt < 150;
}).length;

const _ECHELLES_CARTE = [25000, 50000, 100000].map(n => n * 0.0254 / 72);

// Symbole ARP sur la piste dessinée : le symbole donne la position, la longueur de la piste l'échelle,
// qui doit être celle d'une carte (1/25 000, 1/50 000, 1/100 000) et non d'un détail de piste.
export function resoudreParCroixPiste(d, arp, pistes) {
    const croix = croixArp(d);
    if (croix.length !== 1) return null;
    const sym = croix[0];
    const echelles = echellesGraphiques(d);
    const cs = Math.cos(arp.lat * RAD);
    const barres = barreaux(d.formes);
    let meilleur = null;
    for (const r of pistes || []) {
        if (![r.t1?.lat, r.t1?.lon, r.t2?.lat, r.t2?.lon].every(Number.isFinite)) continue;
        const lenM = Math.hypot((r.t2.lat - r.t1.lat) * M_PAR_DEG, (r.t2.lon - r.t1.lon) * M_PAR_DEG * cs);
        if (lenM < 200) continue;
        const cap = _capDeg([r.t1.lon * cs, -r.t1.lat], [r.t2.lon * cs, -r.t2.lat]) % 180;
        for (const b of barres) {
            const e = Math.abs(_capDeg(b.A, b.B) % 180 - cap);
            if (Math.min(e, 180 - e) > 2) continue;
            const mParPt = lenM / b.L;
            const milieu = [(b.A[0] + b.B[0]) / 2, (b.A[1] + b.B[1]) / 2];
            if (Math.hypot(milieu[0] - sym.x, milieu[1] - sym.y) * mParPt > lenM) continue;
            // Échelles du même ordre de grandeur (même carte ou détail de piste) : toutes doivent concorder.
            // Une échelle bien plus petite est celle d'une carte de situation en encart, ignorée.
            const proches = echelles.filter(e => e.mParPt / mParPt > 1 / 3 && e.mParPt / mParPt < 3);
            if (proches.length ? proches.some(e => Math.abs(e.mParPt / mParPt - 1) > 0.03)
                : !_ECHELLES_CARTE.some(m => Math.abs(mParPt / m - 1) < 0.02)) continue;
            if (!meilleur || b.L > meilleur.L) meilleur = { L: b.L, mParPt };
        }
    }
    if (!meilleur) return null;
    const { mParPt } = meilleur;
    const versLatLon = (x, y) => [arp.lat - (y - sym.y) * mParPt / M_PAR_DEG, arp.lon + (x - sym.x) * mParPt / (cs * M_PAR_DEG)];
    const versPoint = (la, lo) => [sym.x + (lo - arp.lon) * cs * M_PAR_DEG / mParPt, sym.y - (la - arp.lat) * M_PAR_DEG / mParPt];
    return { mParPt, rotDeg: 0, rms: null, versLatLon, versPoint, arpPt: [sym.x, sym.y], arpDansCadre: true, ecartSymboleM: 0, parCroixPiste: true };
}

// Décalage qui pose la piste dessinée sur les seuils SIA : un barreau de même cap (à 3°) et de même
// longueur (à 5 %) que la piste, le plus proche. Sert aux cartes dont le symbole ARP et les graduations
// concordent mais où la piste est dessinée à côté de la piste réelle (LFFU : 100 m au nord, 120 m à l'est).
export function decalagePiste(r, d, pistes) {
    const cs = Math.cos((r.versLatLon(d.W / 2, d.H / 2)[0]) * RAD);
    // Plusieurs pistes reconnues (LFMV : 17/35 et 17R/35L) : moyenne des décalages de chacune.
    const parPiste = [];
    for (const p of (pistes || []).filter(x => [x.t1?.lat, x.t1?.lon, x.t2?.lat, x.t2?.lon].every(Number.isFinite))) {
        let meilleur = null;
        const lenM = Math.hypot((p.t2.lat - p.t1.lat) * M_PAR_DEG, (p.t2.lon - p.t1.lon) * M_PAR_DEG * cs);
        const capP = Math.atan2((p.t2.lon - p.t1.lon) * cs, p.t2.lat - p.t1.lat);
        for (const b of barreaux(d.formes)) {
            const A = r.versLatLon(...b.A), B = r.versLatLon(...b.B);
            const L = Math.hypot((B[0] - A[0]) * M_PAR_DEG, (B[1] - A[1]) * M_PAR_DEG * cs);
            if (Math.abs(L / lenM - 1) > 0.05) continue;
            let dc = Math.abs(Math.atan2((B[1] - A[1]) * cs, B[0] - A[0]) - capP) / RAD % 180;
            if (Math.min(dc, 180 - dc) > 1.5) continue;
            // Largeur publiée connue : un barreau bien plus large ou plus étroit n'est pas la piste
            // (LFFU : bande de 95 m pour une piste de 60 m, écartée aussi par son cap ; LFMV : piste de
            // 45 m dessinée sur 71 m avec ses accotements).
            if (p.wid > 0 && Math.abs(b.w * r.mParPt / p.wid - 1) > 0.6) continue;
            for (const [a, c] of [[A, B], [B, A]]) {
                const dN = ((p.t1.lat - a[0]) + (p.t2.lat - c[0])) / 2 * M_PAR_DEG;
                const dE = ((p.t1.lon - a[1]) + (p.t2.lon - c[1])) / 2 * M_PAR_DEG * cs;
                const ecart = Math.hypot(dN, dE);
                if (!meilleur || ecart < meilleur.ecartM) meilleur = { nordM: dN, estM: dE, ecartM: ecart };
            }
        }
        if (meilleur) parPiste.push(meilleur);
    }
    if (!parPiste.length) return null;
    const nordM = parPiste.reduce((s, x) => s + x.nordM, 0) / parPiste.length;
    const estM = parPiste.reduce((s, x) => s + x.estM, 0) / parPiste.length;
    return { nordM, estM, ecartM: Math.hypot(nordM, estM), nPistes: parPiste.length };
}

export const SEUIL_RECALE_PISTE_M = 50;

// Contrôle du calage : un tracé de même cap (à 1,5°) et de même longueur (à 5 %) qu'une piste, posé sur ses
// seuils SIA. Plus large que decalagePiste : un bord de piste suffit (simple trait, à une demi-largeur de
// l'axe), car il s'agit de vérifier, pas de déplacer. Le symbole ARP ne suffit pas : à LFCT il est au bon
// endroit alors que la piste est dessinée à 151 m.
export function pisteSurSeuils(r, d, pistes) {
    const cs = Math.cos((r.versLatLon(d.W / 2, d.H / 2)[0]) * RAD);
    const axes = [...barreaux(d.formes).map(b => ({ a: b.A, b: b.B, bord: false })),
        ...d.segs.map(s => ({ a: [s[0], s[1]], b: [s[2], s[3]], bord: true }))]
        .map(t => ({ A: r.versLatLon(...t.a), B: r.versLatLon(...t.b), bord: t.bord }));
    return (pistes || []).filter(p => [p.t1?.lat, p.t1?.lon, p.t2?.lat, p.t2?.lon].every(Number.isFinite)).some(p => {
        const lenM = Math.hypot((p.t2.lat - p.t1.lat) * M_PAR_DEG, (p.t2.lon - p.t1.lon) * M_PAR_DEG * cs);
        const capP = Math.atan2((p.t2.lon - p.t1.lon) * cs, p.t2.lat - p.t1.lat);
        return axes.some(({ A, B, bord }) => {
            const L = Math.hypot((B[0] - A[0]) * M_PAR_DEG, (B[1] - A[1]) * M_PAR_DEG * cs);
            if (Math.abs(L / lenM - 1) > 0.05) return false;
            const dc = Math.abs(Math.atan2((B[1] - A[1]) * cs, B[0] - A[0]) - capP) / RAD % 180;
            if (Math.min(dc, 180 - dc) > 1.5) return false;
            const dN = (p.t1.lat + p.t2.lat - A[0] - B[0]) / 2 * M_PAR_DEG;
            const dE = (p.t1.lon + p.t2.lon - A[1] - B[1]) / 2 * M_PAR_DEG * cs;
            return Math.hypot(dN, dE) <= SEUIL_RECALE_PISTE_M + (bord ? (p.wid || 0) / 2 : 0);
        });
    });
}
export const MAX_RECALE_PISTE_M = 400;

export async function georeferencerVac(pdf, OPS, arp, pistes = [], vrps = [], { surPiste = 'auto' } = {}) {
    if (!pdf || !OPS || !Number.isFinite(arp?.lat) || !Number.isFinite(arp?.lon)) return null;
    // Rang 3 : graduations confirmées par un repère indépendant (symbole ARP au bon endroit ou échelle
    // graphique de même valeur). Rang 2 : graduations seules, ajustement net, ou piste dessinée confirmée.
    // Rang 1 : échelle + symbole ARP, en dernier recours (le symbole peut être dans un détail de piste).
    const candidats = [], pages = [];
    const evaluer = (r, p, d = p.d) => {
        const { no, att, croix, echelles, vfr } = p;
        {
            if (!r?.arpDansCadre || Math.abs(r.rotDeg) > 1.5) return;
            r.nVfr = _vfrConfirmes(r, vfr);
            // Points VFR seuls : confirmation plus faible que le symbole ARP (rang 2, devant les graduations seules).
            let rang = 1, confirme = true, bonus = 0;
            if (r.parPiste) { rang = 2; bonus = 5; }
            else if (r.parCroixPiste) rang = r.nVfr ? 2 : 1;
            else if (!r.parEchelle) {
                const dCroix = Math.min(Infinity, ...croix.map(c => Math.hypot(c.x - r.arpPt[0], c.y - r.arpPt[1]) * r.mParPt));
                // Cercle ARP : environ 1,5 pt de dessin, au moins 30 m.
                const symbole = dCroix < 60 || (r.ecartSymboleM != null && r.ecartSymboleM < Math.max(30, 1.5 * r.mParPt));
                const echelle = echelles.some(e => Math.abs(e.mParPt / r.mParPt - 1) < 0.08);
                // Échelle seule alors qu'un symbole ARP est ailleurs : le cadrillage peut être décalé du fond
                // de carte, un calage par la piste et le symbole passe devant.
                if (symbole) rang = 3;
                else if (echelle) rang = croix.length ? 2 : 3;
                else if (r.nVfr) { rang = 2; bonus = 5; }
                else if (!r.parPeigne && r.rms < 15 && r.nPoints >= 4) { rang = 2; confirme = false; }
                else return;
            }
            const carte = !r.parPiste && !r.parCroixPiste && !r.parEchelle && confirme && rang >= 2
                && r.rms < Math.max(30, 1.5 * r.mParPt);
            candidats.push({ no, att, d, r, rang, confirme, carte, score: (att ? 100 : 0) + rang * 10 + bonus - (r.rms ?? 0) / 100 });
        }
    };
    for (let no = 1; no <= pdf.numPages; no++) {
        const page = await pdf.getPage(no);
        const d = await lirePage(page, OPS);
        // Titre « Approche à vue » prioritaire : certaines pages APP portent « Visual landing ».
        if (_estPageApp(d.textes)) continue;
        const p = { no, d, att: estPageAtt(d.textes), croix: croixArp(d), echelles: echellesGraphiques(d), vfr: pointsVfr(d, vrps) };
        pages.push(p);
        for (const r of [resoudrePage(d, arp), resoudreParCadre(d, arp), resoudreParPeigne(d, arp), resoudreParPiste(d, arp, pistes),
            resoudreParEchelle(d, arp), resoudreParCroixPiste(d, arp, pistes)]) evaluer(r, p);
    }
    // Le plus grand cadre de la page : un calage par la piste ou le symbole ARP à une échelle bien plus
    // grande que celle de la carte graduée et confirmée de la même page est celui du plan de piste.
    for (const c of candidats) {
        if (!c.r.parPiste && !c.r.parCroixPiste && !c.r.parEchelle) continue;
        if (candidats.some(g => g.no === c.no && g.carte && g.r.mParPt > 2 * c.r.mParPt)) c.score -= 30;
    }
    const choix = candidats.sort((a, b) => b.score - a.score)[0];
    if (!choix) return null;
    const { no, d, r, att, confirme } = choix;
    const centre = r.versLatLon(d.W / 2, d.H / 2);
    // Calage sur la piste : l'échelle reste celle du calage retenu, la carte est seulement déplacée pour
    // que la piste dessinée tombe sur les seuils SIA. Beaucoup de cartes au 1/25 000 ont leur dessin
    // décalé d'environ 100 m au nord et 115 m à l'est de leurs graduations et du symbole ARP (LFFU, LFAR,
    // LFJT, LFCO…), l'ordre de grandeur d'un écart NTF / WGS 84. 'auto' : appliqué de 50 à 400 m d'écart ;
    // au-delà, c'est un autre rectangle pris pour la piste (LFPH, LFFN, LFCZ). true l'impose, false l'interdit.
    let recalePiste = surPiste ? decalagePiste(r, d, pistes) : null;
    if (surPiste === 'auto' && !(recalePiste?.ecartM > SEUIL_RECALE_PISTE_M && recalePiste.ecartM <= MAX_RECALE_PISTE_M)) recalePiste = null;
    // false : aucune piste dessinée retrouvée sur les seuils SIA, le calage est signalé approximatif.
    const pisteVerifiee = !!(recalePiste || r.parPiste || r.parCroixPiste) || pisteSurSeuils(r, d, pistes);
    if (recalePiste) {
        centre[0] += recalePiste.nordM / M_PAR_DEG;
        centre[1] += recalePiste.estM / (M_PAR_DEG * Math.cos(centre[0] * RAD));
    }
    const demiLat = d.H / 2 * r.mParPt / M_PAR_DEG;
    const demiLon = d.W / 2 * r.mParPt / (M_PAR_DEG * Math.cos(centre[0] * RAD));
    return {
        page: no,
        largeurPt: d.W,
        hauteurPt: d.H,
        centre,
        mParPt: r.mParPt,
        rotDeg: r.rotDeg,
        ecartSymboleM: r.ecartSymboleM,
        methode: r.parEchelle ? 'echelle' : r.parPeigne ? 'peigne' : r.parPiste ? 'piste' : r.parCroixPiste ? 'croix-piste' : 'graduations',
        pointsVfr: r.nVfr,
        nPoints: r.nPoints ?? null,
        rms: r.rms ?? null,
        confirme,
        pageAtt: att,
        preuves: r.preuves,
        recalePiste,
        pisteVerifiee,
        bounds: [[centre[0] - demiLat, centre[1] - demiLon], [centre[0] + demiLat, centre[1] + demiLon]],
    };
}
