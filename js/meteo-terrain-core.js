// Calculs des pages « Météo de l'aérodrome » (meteo/LFxx, générées par scripts/pages-meteo.mjs) : décodage
// du METAR au format JSON d'AviationWeather, composantes du vent sur chaque piste et station la plus proche.
// Sans DOM : l'affichage est dans js/meteo-terrain-ui.js.

import { distanceNm } from './geo.js';

const RAD = Math.PI / 180;
const M_PAR_SM = 1609.344;

const POINTS = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'];
const POINTS_EN = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export function pointCardinal(deg, langue = 'fr') {
    return (langue === 'en' ? POINTS_EN : POINTS)[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

// Vent du METAR (nord vrai) sur un axe de piste en degrés vrais (data/sia-runways.json, `brg`). Face positive,
// arrière négative ; travers en valeur absolue, avec le côté d'où vient le vent.
export function composantesVent(ventDeg, ventKt, axeDeg) {
    const ecart = ((ventDeg - axeDeg + 540) % 360) - 180;
    const face = ventKt * Math.cos(ecart * RAD);
    const travers = ventKt * Math.sin(ecart * RAD);
    return {
        face: Math.round(face) || 0,
        travers: Math.abs(Math.round(travers)),
        cote: Math.round(travers) === 0 ? null : (travers > 0 ? 'droite' : 'gauche'),
    };
}

// Extrémités de piste (`[{ id: '10', axe: 100.8 }, …]`) classées pour le vent donné : la plus forte composante
// de face d'abord. Sans vent mesurable (calme, VRB ou direction absente), aucune piste n'est conseillée.
export function pistesPourVent(extremites, vent) {
    if (!vent || !Number.isFinite(vent.dir) || !(vent.kt > 0)) return [];
    const kt = Math.max(vent.kt, vent.rafale || 0);
    return extremites
        .map(e => ({ ...e, ...composantesVent(vent.dir, kt, e.axe) }))
        .sort((a, b) => b.face - a.face || a.travers - b.travers);
}

export function visibiliteMetres(visib) {
    if (visib == null || visib === '') return null;
    const s = String(visib).trim();
    if (/^\d+(\.\d+)?\+$/.test(s)) return 10000;
    let sm;
    const frac = s.match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/);
    if (frac) sm = (+(frac[1] || 0)) + (+frac[2] / +frac[3]);
    else sm = parseFloat(s);
    if (!Number.isFinite(sm)) return null;
    return sm * M_PAR_SM >= 9999 ? 10000 : Math.round(sm * M_PAR_SM / 100) * 100;
}

const COUVERTURES = { FEW: 'peu', SCT: 'épars', BKN: 'fragmentés', OVC: 'couvert', VV: 'ciel invisible', OVX: 'ciel invisible' };
const COUVERTURES_EN = { FEW: 'few', SCT: 'scattered', BKN: 'broken', OVC: 'overcast', VV: 'sky obscured', OVX: 'sky obscured' };
export function nuagesTexte(clouds, langue = 'fr') {
    const liste = (clouds || []).filter(c => COUVERTURES[c.cover]);
    if (!liste.length) return null;
    return liste.map(c => {
        const nom = (langue === 'en' ? COUVERTURES_EN : COUVERTURES)[c.cover];
        if (!Number.isFinite(c.base)) return nom + (langue === 'en' ? ', height not measured' : ', hauteur non mesurée');
        return langue === 'en' ? `${nom} at ${c.base} ft` : `${nom} à ${c.base} ft`;
    }).join(', ');
}

// Plafond : première couche fragmentée, couverte, ou ciel invisible (OACI, annexe 3).
export function plafondFt(clouds) {
    const c = (clouds || []).find(x => /^(BKN|OVC|VV|OVX)$/.test(x.cover) && Number.isFinite(x.base));
    return c ? c.base : null;
}

const observation = (rawOb) => String(rawOb || '').split(/\s(?:RMK|NOSIG|BECMG|TEMPO)\b/)[0];
export function plafondNonMesure(rawOb, clouds) {
    const groupes = observation(rawOb).match(/(?:^|\s)(?:CAVOK|NSC|NCD|SKC|CLR|(?:FEW|SCT|BKN|OVC|VV)(?:\d{3}|\/{3}))/g) || [];
    return !groupes.length || (plafondFt(clouds) == null && groupes.some(g => /(BKN|OVC|VV)\/{3}/.test(g)));
}

export function decoderMetar(m, langue = 'fr') {
    if (!m || !m.rawOb) return null;
    const vrb = m.wdir === 'VRB';
    const dir = Number.isFinite(+m.wdir) && m.wdir !== '' && !vrb ? +m.wdir : null;
    const kt = Number.isFinite(+m.wspd) ? +m.wspd : null;
    const rafale = Number.isFinite(+m.wgst) && m.wgst != null ? +m.wgst : null;
    const cavok = /\bCAVOK\b/.test(observation(m.rawOb));
    return {
        station: m.icaoId,
        brut: m.rawOb,
        obs: Number.isFinite(m.obsTime) ? m.obsTime * 1000 : Date.parse(m.reportTime),
        vent: { dir, kt, rafale, vrb, calme: kt === 0 },
        visiM: cavok ? 10000 : visibiliteMetres(m.visib),
        cavok,
        nuages: cavok ? null : nuagesTexte(m.clouds, langue),
        plafondFt: cavok ? null : plafondFt(m.clouds),
        plafondInconnu: plafondNonMesure(m.rawOb, m.clouds),
        temp: Number.isFinite(m.temp) ? Math.round(m.temp) : null,
        rosee: Number.isFinite(m.dewp) ? Math.round(m.dewp) : null,
        qnh: Number.isFinite(m.altim) ? Math.round(m.altim) : null,
        lat: m.lat, lon: m.lon,
    };
}

export function ventTexte(v, langue = 'fr') {
    if (langue === 'en') {
        if (!v || v.kt == null) return 'not reported';
        if (v.calme) return 'calm';
        return `${v.vrb ? 'variable' : `from ${String(v.dir).padStart(3, '0')}°`}, ${v.kt} kt${v.rafale ? `, gusting ${v.rafale} kt` : ''}`;
    }
    if (!v || v.kt == null) return 'non publié';
    if (v.calme) return 'calme';
    const dir = v.vrb ? 'variable' : `du ${String(v.dir).padStart(3, '0')}°`;
    return `${dir}, ${v.kt} kt${v.rafale ? `, rafales ${v.rafale} kt` : ''}`;
}

export function stationLaPlusProche(lat, lon, metars) {
    let best = null;
    for (const m of metars || []) {
        if (!m || !Number.isFinite(m.lat) || !Number.isFinite(m.lon) || !m.rawOb) continue;
        const d = distanceNm(lat, lon, m.lat, m.lon);
        if (!best || d < best.d) best = { m, d };
    }
    return best ? { metar: best.m, distanceNm: Math.round(best.d) } : null;
}

export function ageTexte(obsMs, maintenant = Date.now(), langue = 'fr') {
    if (!Number.isFinite(obsMs)) return '';
    const min = Math.max(0, Math.round((maintenant - obsMs) / 60000));
    const h = Math.floor(min / 60), r = min % 60;
    if (langue === 'en') return h ? `${h} h${r ? ` ${String(r).padStart(2, '0')}` : ''} ago` : `${min} min ago`;
    if (min < 60) return `il y a ${min} min`;
    return `il y a ${h} h${r ? ` ${String(r).padStart(2, '0')}` : ''}`;
}
