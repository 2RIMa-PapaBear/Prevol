import { fetchTemsiList, fetchTemsiImageBlob, temsiLabels } from './temsi.js';
import { fetchFrontsList, fetchFrontsImageBlob } from './fronts.js';

const UTC14_RE = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/;
export function utc14ToMs(utc) {
    return Date.parse(String(utc).replace(UTC14_RE, '$1-$2-$3T$4:$5:$6Z'));
}
export function selectEcheancesForWindow(echeances, startMs, endMs, maxN = Infinity) {
    const items = [];
    for (const e of echeances || []) {
        const utc = typeof e === 'string' ? e : e?.utc;
        const ts = utc14ToMs(utc);
        if (Number.isFinite(ts)) items.push({ utc: String(utc), ts });
    }
    items.sort((a, b) => a.ts - b.ts);
    if (!items.length) return [];
    const gaps = items.slice(1).map((it, i) => items[i + 1].ts - items[i].ts).filter(g => g > 0);
    const half = gaps.length ? Math.min(Math.max(...gaps) / 2, 3 * 3600e3) : 3 * 3600e3;
    let sel = items.filter((it, i) => {
        const a = i === 0 ? it.ts - half : (items[i - 1].ts + it.ts) / 2;
        const b = i === items.length - 1 ? it.ts + half : (it.ts + items[i + 1].ts) / 2;
        return b > startMs && a < endMs;
    });
    if (!sel.length) {
        const c = (startMs + endMs) / 2;
        sel = [items.reduce((best, it) => Math.abs(it.ts - c) < Math.abs(best.ts - c) ? it : best)];
    }
    if (sel.length > maxN) sel = [sel[0], sel[sel.length - 1]];
    return sel;
}
export function titreSigwx(label) {
    return String(label || '')
        .replace(/FL\s+(\d{2,3})/g, 'FL$1')
        .replace(/\s*-\s*(?=FL|\d)/g, '–')
        .replace(/\s{2,}/g, ' ')
        .trim();
}
export function plusLongueBande(vides, de = 0, a = vides.length) {
    let best = null, debut = -1;
    for (let i = Math.max(0, de); i <= Math.min(a, vides.length); i++) {
        if (i < a && vides[i]) { if (debut < 0) debut = i; continue; }
        if (debut >= 0 && (!best || i - debut > best[1] - best[0])) best = [debut, i];
        debut = -1;
    }
    return best;
}
export function decoupeWintem(largeur, hauteur, fonce) {
    const ligneVide = (y, x0 = 0, x1 = largeur) => { let n = 0; for (let x = x0; x < x1; x++) if (fonce(x, y)) n++; return n <= 2; };
    const colVide = (x, y0, y1) => { let n = 0; for (let y = y0; y < y1; y++) if (fonce(x, y)) n++; return n <= 2; };
    const lignes = Array.from({ length: hauteur }, (_, y) => ligneVide(y));
    const coupeH = plusLongueBande(lignes, Math.round(hauteur * 0.35), Math.round(hauteur * 0.8));
    if (!coupeH || coupeH[1] - coupeH[0] < hauteur * 0.03) return null;
    const bas0 = coupeH[1];
    let bas1 = hauteur;
    while (bas1 > bas0 && lignes[bas1 - 1]) bas1--;
    let haut1 = coupeH[0], haut0 = 0;
    while (haut0 < haut1 && lignes[haut0]) haut0++;
    if (bas1 - bas0 < hauteur * 0.1) return null;
    const cols = Array.from({ length: largeur }, (_, x) => colVide(x, bas0, bas1));
    const coupeV = plusLongueBande(cols, Math.round(largeur * 0.4), Math.round(largeur * 0.6));
    if (!coupeV || coupeV[1] - coupeV[0] < 4) return null;
    return [
        { x: 0, y: haut0, w: largeur, h: haut1 - haut0 },
        { x: 0, y: bas0, w: coupeV[0], h: bas1 - bas0 },
        { x: coupeV[1], y: bas0, w: largeur - coupeV[1], h: bas1 - bas0 },
    ];
}
function _decoupeCanvas(c, quality) {
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const fonce = (x, y) => { const k = (y * c.width + x) * 4; return d[k] < 200 || d[k + 1] < 200 || d[k + 2] < 200; };
    const zones = decoupeWintem(c.width, c.height, fonce);
    if (!zones) return null;
    return zones.map(z => {
        const p = document.createElement('canvas');
        p.width = z.w; p.height = z.h;
        p.getContext('2d').drawImage(c, z.x, z.y, z.w, z.h, 0, 0, z.w, z.h);
        return { data: p.toDataURL('image/jpeg', quality), w: z.w, h: z.h };
    });
}
async function blobToJpeg(blob, quality = 0.92, { decoupe = false } = {}) {
    if (typeof document === 'undefined') return null;
    const url = URL.createObjectURL(blob);
    try {
        const img = await new Promise((resolve, reject) => {
            const i = new Image();
            i.onload = () => resolve(i);
            i.onerror = () => reject(new Error('décodage image impossible'));
            i.src = url;
        });
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || 1;
        c.height = img.naturalHeight || 1;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0);
        const panneaux = decoupe ? _decoupeCanvas(c, quality) : null;
        return { data: c.toDataURL('image/jpeg', quality), w: c.width, h: c.height, panneaux };
    } catch (e) {
        console.warn('conversion carte impossible :', e.message);
        return null;
    } finally {
        URL.revokeObjectURL(url);
    }
}
// Cartes choisies sur la fenêtre du vol [départ, départ + durée], pas sur « maintenant » (audit du 06/12/2026, P2-8).
export async function collectSigwxCharts({ totalMin, isFr = true, departMs = Date.now() } = {}) {
    const start = Number.isFinite(+departMs) ? +departMs : Date.now();
    const end = start + (Number.isFinite(+totalMin) && +totalMin > 0 ? +totalMin : 60) * 60000;
    const [tList, fList] = await Promise.all([fetchTemsiList(), fetchFrontsList()]);

    const jobs = [];
    for (const layer of (tList?.layers || [])) {
        const kind = layer.key === 'wintem' ? 'wintem' : 'temsi';
        for (const e of selectEcheancesForWindow(layer.echeances, start, end)) {
            jobs.push({ kind, layer, e });
        }
    }
    for (const layer of (fList?.layers || [])) {
        for (const e of selectEcheancesForWindow(layer.echeances, start, end, 2)) {
            jobs.push({ kind: 'fronts', layer, e });
        }
    }
    const charts = [];
    for (const j of jobs) {
        const blob = j.kind === 'fronts'
            ? await fetchFrontsImageBlob(j.layer.type, j.e.utc)
            : await fetchTemsiImageBlob(j.layer.type, j.e.utc);
        const img = blob ? await blobToJpeg(blob, 0.92, { decoupe: j.kind === 'wintem' }) : null;
        if (!img) continue;
        const lab = temsiLabels(j.e.utc);
        const d = new Date(j.e.ts);
        const day = d.toLocaleDateString(isFr ? 'fr-FR' : 'en-GB', { weekday: 'short', day: '2-digit', month: '2-digit' });
        charts.push({
            kind: j.kind,
            title: j.kind === 'fronts'
                ? `${isFr ? 'Fronts' : 'Fronts'} · ${j.layer.label}`
                : titreSigwx(j.layer.label || (j.kind === 'wintem' ? 'WinTEM' : 'TEMSI')),
            when: `${isFr ? 'Valable' : 'Valid'} ${lab.utc} (${lab.loc}) · ${day}`,
            img: img.data, fmt: 'JPEG', w: img.w, h: img.h,
            panneaux: img.panneaux || null,
            source: j.kind === 'fronts' ? fList.source : undefined,
        });
    }
    return charts;
}
