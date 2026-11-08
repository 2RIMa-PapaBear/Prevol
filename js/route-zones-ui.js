import { escapeHtml } from './core.js';
import { navLogLegs } from './flight-planner.js';
import { getAirportByICAO } from './ui-module.js';
import { loadZoneFreqServices, zoneFreqInfo } from './airspace-freq.js';
import { buildRouteZoneList, legFractions, altitudeProfile } from './route-zones.js';

const _fmt = (v, isFr) => Math.round(v).toLocaleString(isFr ? 'fr-FR' : 'en-US');
const _alt = (ft, isFr) => (ft <= 0 ? 'SFC' : ft >= 19500 ? 'FL195' : `${_fmt(ft, isFr)} ft`);
const _nom = (icao) => getAirportByICAO(icao)?.name || '';

// Type de zone en clair, affiché en tête de carte.
function _typeLib(z, isFr) {
    const L = {
        R: ['Réglementée', 'Restricted'], D: ['Dangereuse', 'Danger'], P: ['Interdite', 'Prohibited'],
        SIV: ['SIV', 'FIS'], ATZ: ['ATZ', 'ATZ'], RMZ: ['RMZ', 'RMZ'], TMZ: ['TMZ', 'TMZ'], AUTRE: ['Zone', 'Area'],
    };
    if (['CTR', 'TMA', 'CTA'].includes(z.kind)) return z.cls ? `${z.kind} ${z.cls}` : z.kind;
    return (L[z.kind] || L.AUTRE)[isFr ? 0 : 1];
}

// État d'activité des zones R, D et P, d'après le code horaire SIA.
function _etat(z, isFr) {
    if (!['R', 'D', 'P'].includes(z.kind) || !z.hor) return null;
    const h = String(z.hor).toUpperCase();
    if (h === 'H24') return { niv: 'bad', txt: isFr ? 'Active H24' : 'Active H24' };
    if (h === 'HJ') return { niv: 'bad', txt: isFr ? 'Active de jour' : 'Active by day' };
    if (h === 'HN') return { niv: 'bad', txt: isFr ? 'Active de nuit' : 'Active at night' };
    return { niv: 'warn', txt: isFr ? 'Activable' : 'Can be activated' };
}

function _consigne(z, isFr) {
    if (z.rel === 'dessous') {
        const pres = z.margeFt < 100
            ? (isFr ? 'à votre altitude' : 'at your altitude')
            : (isFr ? `${_fmt(z.margeFt, isFr)} ft au-dessus de vous` : `${_fmt(z.margeFt, isFr)} ft above you`);
        return { niv: 'warn', txt: isFr ? `Plancher ${pres} · restez dessous` : `Floor ${pres} · stay below` };
    }
    if (z.rel === 'dessus') {
        return { niv: 'ok', txt: isFr ? `Passée dessus (${_fmt(z.margeFt, isFr)} ft de marge)` : `Passed above (${_fmt(z.margeFt, isFr)} ft margin)` };
    }
    switch (z.action) {
        case 'interdit':
            return { niv: 'bad', txt: z.kind === 'P'
                ? (isFr ? 'Zone interdite · contournez' : 'Prohibited area · route around')
                : (isFr ? 'Classe A, interdite au VFR · contournez' : 'Class A, closed to VFR · route around') };
        case 'clairance':
            return { niv: 'bad', txt: isFr ? `Clairance ATC obligatoire (classe ${z.cls || 'D'}) · SERA.6001` : `ATC clearance required (class ${z.cls || 'D'}) · SERA.6001` };
        case 'contact':
            return { niv: 'bad', txt: isFr ? 'Contact radio obligatoire pour la traverser' : 'Radio contact required to cross' };
        case 'transpondeur':
            return { niv: 'warn', txt: isFr ? 'Transpondeur obligatoire' : 'Transponder required' };
        case 'activite':
            return { niv: 'warn', txt: isFr ? 'Vérifier l’activité et les conditions de pénétration' : 'Check activity and entry conditions' };
        case 'conseille':
            return { niv: 'info', txt: isFr ? 'Contact conseillé' : 'Contact advised' };
        default:
            return { niv: 'info', txt: isFr ? 'Pour information' : 'For information' };
    }
}

function _carte(z, isFr) {
    const c = _consigne(z, isFr);
    const e = _etat(z, isFr);
    const nm = Number.isFinite(z.nmIn) ? ` · NM ${_fmt(z.nmIn, isFr)}–${_fmt(z.nmOut, isFr)}` : '';
    return `<div class="rz-carte rz-${c.niv}" data-rz-nom="${escapeHtml(z.zone.toUpperCase())}">
        <div class="rz-carte-g">
            <div class="rz-tags"><span class="rz-tag rz-k-${z.kind.toLowerCase()}">${escapeHtml(_typeLib(z, isFr))}</span>
                ${e ? `<span class="rz-etat"><span class="rz-pt rz-pt-${e.niv}"></span>${escapeHtml(e.txt)}</span>` : ''}</div>
            <div class="rz-nom">${escapeHtml(z.zone)}</div>
            <div class="rz-limites">${_alt(z.lo, isFr)} – ${_alt(z.up, isFr)}${nm}</div>
            <div class="rz-consigne">${escapeHtml(c.txt)}</div>
        </div>
        ${z.freq ? `<div class="rz-carte-d"><span>FREQ</span><b>${escapeHtml(z.freq)}</b><span>MHz</span></div>` : ''}
    </div>`;
}

// SIV consécutifs d'une même branche : une seule ligne, détail au clic.
function _blocSiv(sivs, isFr) {
    const noms = sivs.map(z => z.zone.replace(/^SIV\s+/i, ''));
    const titre = sivs.length > 1
        ? `${sivs.length} ${isFr ? 'secteurs d’information' : 'information sectors'}`
        : (isFr ? 'Secteur d’information' : 'Information sector');
    return `<details class="rz-siv" data-rz-nom="${escapeHtml(sivs.map(z => z.zone.toUpperCase()).join(' '))}">
        <summary><span class="rz-tag rz-k-siv">SIV</span>
            <span class="rz-siv-txt"><b>${titre}</b><br><span class="agglo-muted">${escapeHtml(noms.join(', '))} · ${isFr ? 'contact conseillé' : 'contact advised'}</span></span></summary>
        ${sivs.map(z => `<div class="rz-siv-l" data-rz-nom="${escapeHtml(z.zone.toUpperCase())}"><span>${escapeHtml(z.zone)} <span class="agglo-muted">${_alt(z.lo, isFr)} – ${_alt(z.up, isFr)}</span></span>
            <b>${escapeHtml(z.freq || '—')}</b></div>`).join('')}
    </details>`;
}

function _branche(zones, isFr) {
    const out = [];
    let sivs = [];
    const flush = () => { if (sivs.length) { out.push(_blocSiv(sivs, isFr)); sivs = []; } };
    for (const z of zones) {
        if (z.kind === 'SIV' && z.rel === 'traverse') { sivs.push(z); continue; }
        flush();
        out.push(_carte(z, isFr));
    }
    flush();
    return out.join('');
}

function _terrain(icao, role, cls, alt, isFr) {
    return `<div class="rz-wp ${cls}"><span class="rz-wp-pt"></span>
        <span class="rz-wp-txt"><b>${escapeHtml(icao || '')}</b> <span class="agglo-muted">${escapeHtml(_nom(icao))}</span></span>
        ${role ? `<span class="rz-wp-role">${escapeHtml(role)}</span>` : ''}
        ${Number.isFinite(alt) ? `<span class="rz-wp-alt">${_fmt(alt, isFr)} ft</span>` : ''}</div>`;
}

function _frise(zones, legs, isFr) {
    if (!legs || !legs.length) return `<div class="rz-frise">${_branche(zones, isFr)}</div>`;
    const dansLeg = (z, i) => z.fa >= legs[i].f0 - 1e-6 && (z.fa < legs[i].f1 - 1e-6 || i === legs.length - 1);
    let html = '';
    legs.forEach((l, i) => {
        const role = i === 0 ? (isFr ? 'Départ' : 'Departure') : (l.pose ? (isFr ? 'Posé' : 'Stop') : '');
        html += _terrain(l.from, role, i === 0 ? 'rz-dep' : 'rz-mid', l.altFt, isFr);
        html += _branche(zones.filter(z => dansLeg(z, i)), isFr);
    });
    html += _terrain(legs[legs.length - 1].to, isFr ? 'Arrivée' : 'Arrival', 'rz-arr', null, isFr);
    return `<div class="rz-frise">${html}</div>`;
}

function _resume(r, isFr) {
    const p = [];
    const s = r.resume;
    const n = (v, fr1, frN, en1, enN) => `${v} ${isFr ? (v > 1 ? frN : fr1) : (v > 1 ? enN : en1)}`;
    if (s.interdits) p.push(`<span class="rz-n-bad">${n(s.interdits, 'zone à contourner', 'zones à contourner', 'area to avoid', 'areas to avoid')}</span>`);
    if (s.clairances) p.push(`<span class="rz-n-bad">${n(s.clairances, 'clairance ATC', 'clairances ATC', 'ATC clearance', 'ATC clearances')}</span>`);
    if (s.contacts) p.push(`<span class="rz-n-bad">${n(s.contacts, 'contact radio', 'contacts radio', 'radio contact', 'radio contacts')}</span>`);
    if (s.planchers) p.push(`<span class="rz-n-warn">${n(s.planchers, 'plancher proche', 'planchers proches', 'close floor', 'close floors')}</span>`);
    if (s.activites) p.push(`<span class="rz-n-warn">${n(s.activites, 'à vérifier', 'à vérifier', 'to check', 'to check')}</span>`);
    return p.length ? p.join(' · ') : (isFr ? 'Rien de particulier à votre altitude' : 'Nothing special at your altitude');
}

// Données nécessaires à buildRouteZoneList, tirées du plan calculé.
export function zoneListOptions(plan) {
    const rows = navLogLegs(plan).filter(r => !r.diversion);
    const legs = legFractions(rows.map(r => ({ from: r.fromIcao, to: r.toIcao, nm: r.distNm, altFt: r.zRetFt ?? plan.cruiseAltFt, poseEnd: r.poseEnd, pose: r.pose })));
    if (!legs) return null;
    const totalNm = rows.reduce((s, r) => s + (r.distNm || 0), 0);
    const pts = plan.elevationProfile?.points || [];
    const elevAt = (f) => {
        let best = null;
        for (const p of pts) if (Number.isFinite(p.elevFt) && (!best || Math.abs(p.frac - f) < Math.abs(best.frac - f))) best = p;
        return best ? best.elevFt : 0;
    };
    const sols = [{ frac: 0, elevFt: elevAt(0) }, ...legs.filter(l => l.poseEnd).map(l => ({ frac: l.f1, elevFt: elevAt(l.f1) }))];
    if (!sols.some(s => s.frac === 1)) sols.push({ frac: 1, elevFt: elevAt(1) });
    return { totalNm, legs, altAt: altitudeProfile(legs, { totalNm, sols }) };
}

export async function renderRouteZonesSection(el, plan, isFr) {
    if (!el) return;
    const groups = Array.isArray(plan?.routeAirspaces) ? plan.routeAirspaces : null;
    const opts = groups ? zoneListOptions(plan) : null;
    if (!groups || !opts) { el.innerHTML = ''; return; }
    let index = null;
    try { index = await loadZoneFreqServices(); } catch { index = null; }
    if (!el.isConnected) return;
    const freqOf = (s, kind) => {
        if (!['CTR', 'TMA', 'SIV'].includes(kind)) return null;
        const fi = zoneFreqInfo({ name: s.zone, frequencies: [] }, kind, index);
        return fi ? fi.freq : null;
    };
    const r = buildRouteZoneList(groups, { ...opts, freqOf });
    if (!r.items.length && !r.passees.length) { el.innerHTML = ''; return; }
    const toutes = [...r.items, ...r.passees].sort((a, b) => a.fa - b.fa);
    const listes = { alt: r.items, hors: r.passees, toutes };
    const chip = (k, lib, n) => `<button type="button" class="rz-chip" data-rz-filtre="${k}" aria-pressed="${k === 'alt'}">${lib} <span>· ${n}</span></button>`;
    el.innerHTML = `<div class="fp-section agglo-section rz-section">
        <div class="fp-section-title">${isFr ? 'Zones le long du tracé' : 'Airspace along the route'}</div>
        <input type="search" class="rz-recherche" placeholder="${isFr ? 'Rechercher une zone…' : 'Search an area…'}" aria-label="${isFr ? 'Rechercher une zone' : 'Search an area'}">
        <div class="rz-chips" role="group">
            ${chip('alt', isFr ? 'À votre altitude' : 'At your altitude', r.items.length)}
            ${chip('hors', isFr ? 'Dessus ou dessous' : 'Above or below', r.passees.length)}
            ${chip('toutes', isFr ? 'Toutes' : 'All', toutes.length)}
        </div>
        <div class="rz-prevoir"><div class="rz-prevoir-t">${isFr ? 'À prévoir sur cette route' : 'To plan on this route'}</div>${_resume(r, isFr)}</div>
        <div class="rz-liste"></div>
        <div class="agglo-attrib">${isFr
            ? 'Selon l’altitude prévue de chaque branche, montée et descente comprises. Vérifiez l’activité des zones (NOTAM, AZBA, SUP AIP) et les fréquences sur la carte et la VAC.'
            : 'Based on each leg’s planned altitude, including climb and descent. Check area activity (NOTAM, AZBA, AIP SUP) and frequencies on the chart and VAC.'}</div></div>`;
    const liste = el.querySelector('.rz-liste');
    const champ = el.querySelector('.rz-recherche');
    let filtre = 'alt';
    const maj = () => {
        const q = champ.value.trim().toUpperCase();
        const zones = listes[filtre].filter(z => !q || z.zone.toUpperCase().includes(q));
        liste.innerHTML = zones.length ? _frise(zones, opts.legs, isFr)
            : `<div class="agglo-muted rz-vide">${isFr ? 'Aucune zone' : 'No area'}</div>`;
    };
    el.querySelectorAll('[data-rz-filtre]').forEach(b => b.addEventListener('click', () => {
        filtre = b.dataset.rzFiltre;
        el.querySelectorAll('[data-rz-filtre]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        maj();
    }));
    champ.addEventListener('input', maj);
    maj();
}
