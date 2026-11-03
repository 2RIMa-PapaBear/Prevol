#!/usr/bin/env node
const SITE = 'https://papabear56.pages-perso.free.fr/';
const WORKER = 'https://meteo-relais.papabear56.workers.dev/';
const AW_METAR = 'https://aviationweather.gov/api/data/metar?ids=LFRN&format=json';

const TIMEOUT_MS = 15000;

async function get(url, method = 'GET') {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(url, { method, signal: ac.signal, redirect: 'follow' });
        const text = method === 'HEAD' ? '' : await res.text();
        return { ok: res.ok, status: res.status, text };
    } finally { clearTimeout(t); }
}

let failures = 0;
const ok = (m) => console.log('OK   ' + m);
const ko = (m) => { failures++; console.log('KO   ' + m); };
const info = (m) => console.log('INFO ' + m);
try {
    const r = await get(SITE);
    const v = (r.text.match(/v=(\d+\.\d+)/) || [])[1];
    if (r.ok && v) ok(`site en ligne : v${v} — ${SITE}`);
    else if (r.ok) ko(`site en ligne mais version illisible (marqueur v= absent) — ${SITE}`);
    else ko(`site injoignable (HTTP ${r.status}) — ${SITE}`);
} catch (e) { ko(`site injoignable (${e.name === 'AbortError' ? 'timeout 15 s' : e.message}) — ${SITE}`); }
try {
    const r = await get(WORKER, 'HEAD');
    r.ok ? ok(`relais vivant (HEAD 200) — ${WORKER}`)
         : ko(`relais ne répond pas au HEAD (HTTP ${r.status}) — ${WORKER}`);
} catch (e) { ko(`relais injoignable (${e.name === 'AbortError' ? 'timeout 15 s' : e.message}) — ${WORKER}`); }
// Le trajet relais → aviationweather.gov ralentit parfois quelques minutes : une seconde tentative,
// 20 s plus tard, évite une alerte pour un simple à-coup.
async function testMetarRelais() {
    try {
        const r = await get(WORKER + '?url=' + encodeURIComponent(AW_METAR));
        if (!r.ok) return { ok: false, msg: `relais répond HTTP ${r.status} sur un METAR réel` };
        if (r.text.startsWith('PROXY_ERROR')) return { ok: false, msg: `relais vivant mais la source échoue : ${r.text.slice(0, 90)}` };
        const data = JSON.parse(r.text);
        const raw = Array.isArray(data) && data[0] && (data[0].rawOb || data[0].rawMetar);
        return raw ? { ok: true, msg: `relais utile : METAR LFRN traversé (« ${String(raw).slice(0, 40)}… »)` }
            : { ok: false, msg: `relais répond mais format METAR inattendu : ${r.text.slice(0, 80)}` };
    } catch (e) { return { ok: false, msg: `relais : test METAR bout en bout échoué (${e.name === 'AbortError' ? 'timeout 15 s' : e.message})` }; }
}
{
    let t = await testMetarRelais();
    if (!t.ok) {
        info(`${t.msg} — nouvelle tentative dans 20 s`);
        await new Promise(r => setTimeout(r, 20000));
        t = await testMetarRelais();
    }
    t.ok ? ok(t.msg) : ko(t.msg);
}
try {
    const r = await get(AW_METAR);
    if (r.ok && r.text.includes('LFRN')) info(`upstream aviationweather.gov OK en direct (si 3 a échoué : problème côté relais)`);
    else info(`upstream direct répond HTTP ${r.status} (informatif seulement)`);
} catch { info('upstream direct injoignable depuis ce réseau (informatif seulement)'); }
try {
    const r = await get(WORKER + 'sigmet?codes=' + encodeURIComponent('LFFF'));
    r.ok ? ok(`route AEROWEB /sigmet vivante (source SIGMET France)`)
         : ko(`route /sigmet répond HTTP ${r.status} — SIGMET/TEMSI/fronts France indisponibles (AEROWEB couché ?) : ${r.text.slice(0, 80)}`);
} catch (e) { ko(`route /sigmet injoignable (${e.name === 'AbortError' ? 'timeout 15 s' : e.message}) — SIGMET France indisponible`); }

console.log(failures === 0 ? '\nHEALTH-CHECK : TOUT OK' : `\nHEALTH-CHECK : ${failures} ÉCHEC(S) — notification GitHub si exécuté par le cron`);
process.exit(failures === 0 ? 0 : 1);
