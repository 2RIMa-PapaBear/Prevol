import zlib from 'node:zlib';

const TUILE = 256;

export function decoderPng(buf) {
    if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('PNG invalide');
    let p = 8, largeur = 0, hauteur = 0, type = 0, profondeur = 0;
    const idat = [];
    while (p < buf.length) {
        const n = buf.readUInt32BE(p), nom = buf.toString('ascii', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + n);
        if (nom === 'IHDR') { largeur = d.readUInt32BE(0); hauteur = d.readUInt32BE(4); profondeur = d[8]; type = d[9]; if (d[12]) throw new Error('PNG entrelacé'); }
        else if (nom === 'IDAT') idat.push(d);
        else if (nom === 'IEND') break;
        p += 12 + n;
    }
    if (profondeur !== 8 || (type !== 2 && type !== 6)) throw new Error(`PNG non géré (type ${type}, ${profondeur} bits)`);
    const bpp = type === 6 ? 4 : 3, ligne = largeur * bpp;
    const brut = zlib.inflateSync(Buffer.concat(idat));
    const px = Buffer.alloc(ligne * hauteur);
    for (let y = 0; y < hauteur; y++) {
        const f = brut[y * (ligne + 1)], src = y * (ligne + 1) + 1, dst = y * ligne;
        for (let x = 0; x < ligne; x++) {
            const a = x >= bpp ? px[dst + x - bpp] : 0, b = y ? px[dst - ligne + x] : 0, c = x >= bpp && y ? px[dst - ligne + x - bpp] : 0;
            const v = brut[src + x];
            let r;
            if (f === 0) r = v;
            else if (f === 1) r = v + a;
            else if (f === 2) r = v + b;
            else if (f === 3) r = v + ((a + b) >> 1);
            else { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
            px[dst + x] = r & 255;
        }
    }
    return { largeur, hauteur, bpp, px };
}

const _x = (lon, z) => (lon + 180) / 360 * 2 ** z * TUILE;
const _y = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z * TUILE; };

export async function altitudesSolFt(points, { z = 12, lireTuile } = {}) {
    lireTuile ??= async (cle) => {
        const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${cle}.png`, { signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error(`tuile ${cle} HTTP ${res.status}`);
        return Buffer.from(await res.arrayBuffer());
    };
    const tuiles = new Map();
    const pixel = async (gx, gy) => {
        const cle = `${z}/${Math.floor(gx / TUILE)}/${Math.floor(gy / TUILE)}`;
        if (!tuiles.has(cle)) tuiles.set(cle, decoderPng(await lireTuile(cle)));
        const t = tuiles.get(cle), i = ((gy % TUILE) * t.largeur + (gx % TUILE)) * t.bpp;
        return t.px[i] * 256 + t.px[i + 1] + t.px[i + 2] / 256 - 32768;
    };
    const res = [];
    for (const p of points) {
        const m = await pixel(Math.floor(_x(p.lon, z)), Math.floor(_y(p.lat, z)));
        res.push(Math.round(m / 0.3048));
    }
    return res;
}
