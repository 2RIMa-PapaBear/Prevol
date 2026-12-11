import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TOLERANCE_PT = 4;
const MIN_VRP_CONFIRMES = 3;

export function trianglesVac(d) {
    return d.formes.map(f => {
        const p = f.length === 4 && Math.hypot(f[3][0] - f[0][0], f[3][1] - f[0][1]) < 0.3 ? f.slice(0, 3) : f;
        if (p.length !== 3) return null;
        const c = p.map((a, i) => Math.hypot(p[(i + 1) % 3][0] - a[0], p[(i + 1) % 3][1] - a[1]));
        if (Math.min(...c) < 3 || Math.max(...c) > 14 || Math.max(...c) / Math.min(...c) > 1.3) return null;
        return { x: (p[0][0] + p[1][0] + p[2][0]) / 3, y: (p[0][1] + p[1][1] + p[2][1]) / 3, peint: f.peint, couleur: f.remplissage };
    }).filter(Boolean);
}

const _sombre = (c) => {
    const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(c || '') || /gray\(([\d.]+)\)/.exec(c || '');
    if (!m) return false;
    return m.length === 2 ? +m[1] < 0.5 : (+m[1] + +m[2] + +m[3]) < 400;
};

export function symboleProche(T, q, rayon = 6) {
    const t = T.map(t => ({ t, e: Math.hypot(t.x - q[0], t.y - q[1]) })).filter(o => o.e < rayon).sort((a, b) => a.e - b.e)[0]?.t;
    return t ? T.filter(u => Math.hypot(u.x - t.x, u.y - t.y) < TOLERANCE_PT) : [];
}

export function symboleTriangles(groupe) {
    if (!groupe.length) return null;
    return groupe.some(t => t.peint !== 's' && _sombre(t.couleur)) ? 'obligatoire' : 'sur-demande';
}

const _sommeRgb = (c) => { const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(c || ''); return m ? +m[1] + +m[2] + +m[3] : 765; };

const _styleCheminement = (t) => t && _sommeRgb(t.couleur) < 250 && t.epaisseur > 1.1 && t.epaisseur < 1.9;

export function traitsCheminement(d) {
    return d.segs.filter(sg => _styleCheminement(sg.trait) && Math.hypot(sg[2] - sg[0], sg[3] - sg[1]) > 2);
}

export function flechesVac(d) {
    const res = [];
    for (const f of d.formes) {
        if (!f.peint?.includes('f') || _sommeRgb(f.remplissage) >= 250) continue;
        const p = Math.hypot(f.at(-1)[0] - f[0][0], f.at(-1)[1] - f[0][1]) < 0.3 ? f.slice(0, -1) : f;
        if (p.length !== 4) continue;
        const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
        const taille = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
        if (taille < 4 || taille > 14) continue;
        const croix = p.map((q, i) => {
            const a = p[(i + 3) % 4], b = p[(i + 1) % 4];
            return (q[0] - a[0]) * (b[1] - q[1]) - (q[1] - a[1]) * (b[0] - q[0]);
        });
        const positifs = croix.filter(c => c > 0).length;
        if (positifs !== 1 && positifs !== 3) continue;
        const k = croix.findIndex(c => (positifs === 1) === (c > 0));
        const encoche = p[k], pointe = p[(k + 2) % 4];
        const L = Math.hypot(pointe[0] - encoche[0], pointe[1] - encoche[1]);
        if (L < 2) continue;
        res.push({ x: xs.reduce((s, v) => s + v, 0) / 4, y: ys.reduce((s, v) => s + v, 0) / 4, dx: (pointe[0] - encoche[0]) / L, dy: (pointe[1] - encoche[1]) / L });
    }
    return res;
}

export function sensLien(a, b, fleches, via = []) {
    const trace = [[a.x, a.y], ...via, [b.x, b.y]];
    let somme = 0;
    for (const f of fleches) {
        for (let i = 0; i + 1 < trace.length; i++) {
            const s = [...trace[i], ...trace[i + 1]];
            const L = Math.hypot(s[2] - s[0], s[3] - s[1]);
            if (L < 0.5 || _distSeg(f.x, f.y, s) > 3.5) continue;
            const cos = (f.dx * (s[2] - s[0]) + f.dy * (s[3] - s[1])) / L;
            if (Math.abs(cos) > 0.85) { somme += Math.sign(cos); break; }
        }
    }
    return Math.sign(somme);
}

export function courbesCheminement(d) {
    return (d.courbes || []).filter(cb => _styleCheminement(cb.trait)
        && Math.hypot(cb.pts.at(-1)[0] - cb.pts[0][0], cb.pts.at(-1)[1] - cb.pts[0][1]) > 20);
}

export function liensCourbes(noeuds, courbes) {
    const proche = (q) => {
        let mieux = null;
        for (const n of noeuds) {
            const dist = Math.hypot(n.x - q[0], n.y - q[1]);
            if (dist < (n.terrain ? 18 : 12) && (!mieux || dist < mieux.dist)) mieux = { n, dist };
        }
        return mieux?.n;
    };
    const res = [];
    for (const cb of courbes) {
        let a = proche(cb.pts[0]), b = proche(cb.pts.at(-1)), via = cb.pts.slice(1, -1);
        if (!a || !b || a === b || (a.terrain && b.terrain)) continue;
        if (a.terrain) { [a, b] = [b, a]; via = via.reverse(); }
        res.push({ a, b, tirets: !!cb.trait.tirets, via: via.filter((_, i) => i % 2 === 1), viaPage: via });
    }
    return res;
}

function _distSeg(px, py, s) {
    const dx = s[2] - s[0], dy = s[3] - s[1], l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - s[0]) * dx + (py - s[1]) * dy) / l2));
    return Math.hypot(px - s[0] - t * dx, py - s[1] - t * dy);
}

const _angle = (dx, dy) => { const a = Math.atan2(dy, dx) * 180 / Math.PI; return ((a % 180) + 180) % 180; };

export function relie(a, b, traits, { margeA = 7, margeB = 7, ecartB = 0, couverture = 0.55 } = {}) {
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < margeA + margeB + 6) return null;
    const ang = _angle(b.x - a.x, b.y - a.y);
    const utiles = traits.filter(sg => {
        const d = Math.abs(_angle(sg[2] - sg[0], sg[3] - sg[1]) - ang);
        return Math.min(d, 180 - d) < 10;
    });
    let n = 0, ok = 0, tirets = 0;
    for (let s = margeA; s <= L - margeB; s += 1) {
        const t = s / L, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
        n++;
        const sg = utiles.find(g => _distSeg(x, y, g) < 2 + ecartB * t);
        if (sg) { ok++; if (sg.trait.tirets) tirets++; }
    }
    if (!n || ok / n < couverture) return null;
    return { tirets: tirets > ok / 2 };
}

export function cheminementsPage(noeuds, traits) {
    const res = [];
    for (let i = 0; i < noeuds.length; i++) {
        for (let j = i + 1; j < noeuds.length; j++) {
            let a = noeuds[i], b = noeuds[j];
            if (a.terrain && b.terrain) continue;
            if (a.terrain) [a, b] = [b, a];
            const L = Math.hypot(b.x - a.x, b.y - a.y);
            const entre = noeuds.some(c => c !== a && c !== b && (() => {
                const t = ((c.x - a.x) * (b.x - a.x) + (c.y - a.y) * (b.y - a.y)) / (L * L);
                return t > 0.08 && t < 0.92 && _distSeg(c.x, c.y, [a.x, a.y, b.x, b.y]) < 10;
            })());
            if (entre) continue;
            const r = relie(a, b, traits, b.terrain ? { margeB: 14, ecartB: 5 } : {});
            if (r) res.push({ a, b, tirets: r.tirets });
        }
    }
    return res;
}

export async function lireVacs(ROOT, points, { terrains, vrps, journal = () => {} }) {
    const pdfjs = await import(pathToFileURL(path.join(ROOT, 'vendor/pdfjs-4.10.38.min.js')).href);
    pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(ROOT, 'vendor/pdfjs-worker-4.10.38.min.js')).href;
    const G = await import(pathToFileURL(path.join(ROOT, 'js/vac-georef.js')).href);
    const dossier = path.join(ROOT, 'data/vac-sia');
    if (!fs.existsSync(dossier)) return { statuts: {}, cheminements: {} };
    const lus = {}, cheminements = {};
    const codes = fs.readdirSync(dossier).filter(f => /^[A-Z0-9]{4}\.pdf$/.test(f)).map(f => f.slice(0, 4)).sort();
    for (const code of codes) {
        const ad = terrains[code];
        if (!ad) continue;
        const siens = vrps.filter(v => v.name.split('-')[0] === code.slice(2) && !v.name.includes('-H-')
            && Math.abs(v.lat - ad.lat) < 0.6 && Math.abs(v.lon - ad.lon) < 0.8);
        const candidats = [...points.filter(p => Math.abs(p.lat - ad.lat) < 0.6 && Math.abs(p.lon - ad.lon) < 0.8),
            ...siens.map(v => ({ lat: v.lat, lon: v.lon }))];
        if (!candidats.length) continue;
        const proches = vrps.filter(v => Math.abs(v.lat - ad.lat) < 0.6 && Math.abs(v.lon - ad.lon) < 0.8);
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(path.join(dossier, `${code}.pdf`))), isEvalSupported: false, fontExtraProperties: true, disableFontFace: true, verbosity: 0 }).promise;
        try {
            for (let no = 1; no <= pdf.numPages; no++) {
                let d;
                try { d = await G.lirePage(await pdf.getPage(no), pdfjs.OPS); } catch { continue; }
                const T = trianglesVac(d);
                if (T.length < 2) continue;
                const dedans = (q, marge = 0) => q && q[0] >= marge && q[1] >= marge && q[0] <= d.W - marge && q[1] <= d.H - marge;
                const pres = (q) => T.filter(t => Math.hypot(t.x - q[0], t.y - q[1]) < TOLERANCE_PT);
                let calage = null;
                for (const f of [G.resoudrePage, G.resoudreParCadre, G.resoudreParPeigne, G.resoudreParEchelle]) {
                    let r;
                    try { r = f(d, ad); } catch { continue; }
                    if (!r?.versPoint || Math.abs(r.rotDeg || 0) > 1.5) continue;
                    const n = proches.filter(v => { const q = r.versPoint(v.lat, v.lon); return dedans(q) && pres(q).length; }).length;
                    if (!calage || n > calage.n) calage = { r, n };
                }
                if (!calage || calage.n < MIN_VRP_CONFIRMES) continue;
                for (const p of candidats) {
                    const q = calage.r.versPoint(p.lat, p.lon);
                    if (!dedans(q, 5)) continue;
                    const s = symboleTriangles(symboleProche(T, q));
                    if (s) (lus[`${p.lat},${p.lon}`] ??= []).push({ s, vac: code });
                }
                const noeuds = siens.map(v => {
                    const q = calage.r.versPoint(v.lat, v.lon);
                    if (!dedans(q, 3)) return null;
                    const t = T.map(t => ({ t, e: Math.hypot(t.x - q[0], t.y - q[1]) })).filter(o => o.e < 6).sort((x, y) => x.e - y.e)[0]?.t;
                    return t ? { x: t.x, y: t.y, v } : null;
                }).filter(Boolean);
                const qa = calage.r.versPoint(ad.lat, ad.lon);
                if (dedans(qa)) noeuds.push({ x: qa[0], y: qa[1], terrain: true });
                if (noeuds.filter(n => !n.terrain).length < 2) continue;
                const liens = [...cheminementsPage(noeuds, traitsCheminement(d)), ...liensCourbes(noeuds, courbesCheminement(d))];
                const fleches = flechesVac(d);
                if (liens.length) (cheminements[code] ??= []).push(...liens.map(l => ({ a: l.a.v, b: l.b.terrain ? null : l.b.v, tirets: l.tirets, page: no, trace: [l.a.x, l.a.y, l.b.x, l.b.y].map(Math.round),
                    via: l.via?.map(q => calage.r.versLatLon(q[0], q[1])), sens: sensLien(l.a, l.b, fleches, l.viaPage) })));
            }
        } finally {
            await pdf.destroy();
        }
        journal(code);
    }
    const statuts = {};
    for (const [cle, avis] of Object.entries(lus)) {
        const s = new Set(avis.map(a => a.s));
        const vacs = [...new Set(avis.map(a => a.vac))];
        statuts[cle] = { s: s.size === 1 ? [...s][0] : 'obligatoire', src: `VAC ${vacs.join(', ')}${s.size > 1 ? ' (cartes divergentes)' : ''}` };
    }
    for (const [code, liste] of Object.entries(cheminements)) {
        const vus = new Set();
        cheminements[code] = liste.filter(l => {
            const k = [l.a.name, l.b?.name || code].sort().join('|');
            if (vus.has(k)) return false;
            vus.add(k);
            return true;
        });
    }
    return { statuts, cheminements };
}
