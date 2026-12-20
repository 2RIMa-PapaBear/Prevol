import { HOTE_DONNEES } from './data-base.js';

export const DONNEES_COMPRESSEES = [
    'data/airports.json',
    'data/airports-proches.json',
    'data/sia-airspaces.json',
    'data/be-airspaces.json',
    'data/obstacles.json',
    'data/radio-points.json',
    'data/freq-sia.json',
    'data/sia-runways.json',
    'data/sia-airfields.json',
    // Index des renvois de cellules : envoyé par npm run cells (upload-cells.mjs), pas par les déploiements.
    'data/airspaces/cells/renvois.json',
];

function _versionGz(url) {
    const i = url.indexOf('?');
    const chemin = i < 0 ? url : url.slice(0, i);
    // Canal test : bigDataUrl() lit les grosses données à la racine (« /data/… »).
    const relatif = chemin.startsWith(HOTE_DONNEES + '/') ? chemin.slice(HOTE_DONNEES.length) : chemin;
    if (!DONNEES_COMPRESSEES.includes(relatif.replace(/^\//, ''))) return null;
    return i < 0 ? `${chemin}.gz` : `${chemin}.gz${url.slice(i)}`;
}

async function _decoder(res) {
    if (typeof res.arrayBuffer !== 'function') return res.json();
    let octets = new Uint8Array(await res.arrayBuffer());
    if (octets[0] === 0x1f && octets[1] === 0x8b) {
        const flux = new Blob([octets]).stream().pipeThrough(new DecompressionStream('gzip'));
        octets = new Uint8Array(await new Response(flux).arrayBuffer());
    }
    return JSON.parse(new TextDecoder().decode(octets));
}

export async function chargerJson(url, init = {}, doFetch = fetch) {
    const gz = _versionGz(url);
    if (gz && typeof DecompressionStream === 'function') {
        try {
            const res = await doFetch(gz, init);
            if (res.ok) return await _decoder(res);
        } catch (e) {
            if (init.signal?.aborted) throw e;
        }
    }
    const res = await doFetch(url, init);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}
