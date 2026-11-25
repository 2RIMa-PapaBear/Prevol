function _avecGz(url) {
    const i = url.indexOf('?');
    return i < 0 ? `${url}.gz` : `${url.slice(0, i)}.gz${url.slice(i)}`;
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
    if (typeof DecompressionStream === 'function') {
        try {
            const res = await doFetch(_avecGz(url), init);
            if (res.ok) return await _decoder(res);
        } catch (e) {
            if (init.signal?.aborted) throw e;
        }
    }
    const res = await doFetch(url, init);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}
