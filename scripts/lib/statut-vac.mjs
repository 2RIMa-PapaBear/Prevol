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

export function symboleTriangles(groupe) {
    if (!groupe.length) return null;
    return groupe.some(t => t.peint !== 's' && _sombre(t.couleur)) ? 'obligatoire' : 'sur-demande';
}

export async function lireStatutsVac(ROOT, points, { terrains, vrps, journal = () => {} }) {
    const pdfjs = await import(pathToFileURL(path.join(ROOT, 'vendor/pdfjs-4.10.38.min.js')).href);
    pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(ROOT, 'vendor/pdfjs-worker-4.10.38.min.js')).href;
    const G = await import(pathToFileURL(path.join(ROOT, 'js/vac-georef.js')).href);
    const dossier = path.join(ROOT, 'data/vac-sia');
    if (!fs.existsSync(dossier)) return {};
    const lus = {};
    const codes = fs.readdirSync(dossier).filter(f => /^[A-Z0-9]{4}\.pdf$/.test(f)).map(f => f.slice(0, 4)).sort();
    for (const code of codes) {
        const ad = terrains[code];
        if (!ad) continue;
        const candidats = points.filter(p => Math.abs(p.lat - ad.lat) < 0.6 && Math.abs(p.lon - ad.lon) < 0.8);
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
                    const s = symboleTriangles(pres(q));
                    if (s) (lus[`${p.lat},${p.lon}`] ??= []).push({ s, vac: code });
                }
            }
        } finally {
            await pdf.destroy();
        }
        journal(code);
    }
    const res = {};
    for (const [cle, avis] of Object.entries(lus)) {
        const s = new Set(avis.map(a => a.s));
        const vacs = [...new Set(avis.map(a => a.vac))];
        res[cle] = { s: s.size === 1 ? [...s][0] : 'obligatoire', src: `VAC ${vacs.join(', ')}${s.size > 1 ? ' (cartes divergentes)' : ''}` };
    }
    return res;
}
