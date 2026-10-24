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
async function blobToJpeg(blob, quality = 0.92) {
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
        return { data: c.toDataURL('image/jpeg', quality), w: c.width, h: c.height };
    } catch (e) {
        console.warn('conversion carte impossible :', e.message);
        return null;
    } finally {
        URL.revokeObjectURL(url);
    }
}
export async function collectSigwxCharts({ totalMin, isFr = true } = {}) {
    const start = Date.now();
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
        const img = blob ? await blobToJpeg(blob) : null;
        if (!img) continue;
        const lab = temsiLabels(j.e.utc);
        const d = new Date(j.e.ts);
        const day = d.toLocaleDateString(isFr ? 'fr-FR' : 'en-GB', { weekday: 'short', day: '2-digit', month: '2-digit' });
        charts.push({
            kind: j.kind,
            title: j.kind === 'fronts'
                ? `${isFr ? 'Fronts' : 'Fronts'} · ${j.layer.label}`
                : String(j.layer.label || (j.kind === 'wintem' ? 'WinTEM' : 'TEMSI')),
            when: `${isFr ? 'Valable' : 'Valid'} ${lab.utc} (${lab.loc}) · ${day}`,
            img: img.data, fmt: 'JPEG', w: img.w, h: img.h,
        });
    }
    return charts;
}
