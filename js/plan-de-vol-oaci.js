// Plan de vol OACI pré-rempli (cases 7 à 19, AIP France ENR 1.10), à recopier dans SOFIA Briefing : un par
// tronçon soumis au plan de vol, frontière ou nuit (SERA.4001 b) 5) et 6)). Sans DOM. Rien n'est supposé : une case
// que Prévol ne connaît pas (équipements, personnes à bord…) reste vide et marquée « à compléter ».
import { fenetreVol } from './notam-hazards.js';

const JOUR_MS = 86400000, RETARD_ADMIS_MS = 3600000, JOURS_PROPOSES = 5;
const _p = (n, l) => String(Math.max(0, Math.round(n))).padStart(l, '0');
const _hhmm = (min) => (Number.isFinite(min) ? _p(Math.floor(min / 60), 2) + _p(min % 60, 2) : null);
const _codeOk = (c) => /^[A-Z]{4}$/.test(String(c || ''));

// Coordonnées au format de la case 15 et de DEP/ DEST/ : 4830N00230E (degrés et minutes).
export function coordOaci(lat, lon) {
    const dm = (v, l) => {
        let d = Math.floor(Math.abs(v)), m = Math.round((Math.abs(v) - d) * 60);
        if (m === 60) { d++; m = 0; }
        return _p(d, l) + _p(m, 2);
    };
    return dm(lat, 2) + (lat < 0 ? 'S' : 'N') + dm(lon, 3) + (lon < 0 ? 'W' : 'E');
}
// Indicatif (case 7) : l'immatriculation sans tiret, 7 caractères au plus.
export const indicatif = (immat) => String(immat || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
// Type OACI (Doc 8643) des seuls modèles dont le code est certain ; sinon le pilote le saisit.
export function typeOaciProbable(type) {
    if (/^\s*(robin\s*)?dr\s*-?\s*40[0-1]/i.test(String(type || ''))) return 'DR40';
    return null;
}
// Niveau de croisière (case 15) : altitude « A045 » sous l'altitude de transition, niveau « F065 » au-dessus.
export function niveauOaci(altFt, taFt = 5000) {
    if (!Number.isFinite(altFt) || altFt <= 0) return null;
    return (altFt > taFt ? 'F' : 'A') + _p(altFt / 100, 3);
}
// Autonomie (case 19, E/) : carburant utilisable à bord divisé par la consommation.
export function autonomieMin(fuelOnBoardL, burnLph, unusableL = 0) {
    if (!(fuelOnBoardL > 0) || !(burnLph > 0)) return null;
    return Math.floor(Math.max(0, fuelOnBoardL - (unusableL || 0)) / burnLph * 60);
}

export const eobtsInitiaux = (troncons, departMs) => troncons.map(tr => (tr.deb === 0 ? departMs : null));
export function eobtsSaisis(heures, jours, troncons, departMs, nowMs) {
    let precMs = null, auPlusTotMs = nowMs - RETARD_ADMIS_MS;
    return troncons.map((tr, i) => {
        const m = /^([01]\d|2[0-3])([0-5]\d)$/.exec(heures[i].trim());
        if (!m) return null;
        const aHeure = (jourMs) => Math.floor(jourMs / JOUR_MS) * JOUR_MS + (+m[1] * 60 + +m[2]) * 60000;
        const choisi = jours[i] != null && aHeure(jours[i]) >= nowMs - RETARD_ADMIS_MS;
        const refMs = precMs ?? (tr.deb > 0 ? departMs : null);
        let ms = aHeure(choisi ? jours[i] : refMs ?? fenetreVol(nowMs, +m[1] + +m[2] / 60).fromMs);
        if (!choisi && refMs != null && ms <= refMs) ms += JOUR_MS;
        const jourSur = choisi || ms - JOUR_MS < auPlusTotMs;
        if (choisi) auPlusTotMs = ms;
        precMs = ms;
        return { ms, jourSur };
    });
}
export function joursProposes(eobtMs, nowMs) {
    const rang = Math.max(0, Math.floor((eobtMs - nowMs + RETARD_ADMIS_MS) / JOUR_MS));
    return Array.from({ length: Math.max(JOURS_PROPOSES, rang + 1) }, (_, j) => eobtMs + (j - rang) * JOUR_MS);
}

// troncon : un élément de analyseFrontieres().troncons. eobtMs : heure de départ du poste (UTC), null si inconnue.
export function construirePlanDeVol({ troncon, plan, eobtMs = null, jourSur = true, avion = {}, saisie = {}, nomDe = (c) => c, coordsOf = () => null, dernier = false }) {
    const manquants = [];
    const wps = plan.waypoints;
    const leg0 = plan.legs[troncon.deb];
    const c7 = indicatif(avion.registration);
    if (!c7) manquants.push('7');
    const c9 = String(saisie.type || typeOaciProbable(avion.type) || '').toUpperCase().trim();
    if (!c9) manquants.push('9');
    const c10 = String(saisie.equip || '').toUpperCase().trim();
    if (!c10) manquants.push('10');

    const d = eobtMs != null ? new Date(eobtMs) : null;
    const eobt = d ? _p(d.getUTCHours(), 2) + _p(d.getUTCMinutes(), 2) : null;
    if (!eobt) manquants.push('13');
    const c18 = [];
    const terrain = (code, cle) => {
        if (_codeOk(code)) return code;
        const p = coordsOf(code);
        c18.push(`${cle}/${p ? coordOaci(p.lat, p.lon) + ' ' : ''}${String(nomDe(code) || code).toUpperCase()}`);
        return 'ZZZZ';
    };
    const c13 = terrain(troncon.dep, 'DEP');

    const vitesse = Number.isFinite(plan.tasKt) && plan.tasKt > 0 ? 'N' + _p(plan.tasKt, 4) : null;
    const niveau = niveauOaci(leg0?.cruiseAltFt ?? plan.cruiseAltFt, plan.transitionAlt?.taFt ?? 5000);
    if (!vitesse || !niveau) manquants.push('15');
    const route = wps.slice(troncon.deb + 1, troncon.fin).map(w => coordOaci(w.lat, w.lon));
    // Route VFR : points tournants en coordonnées, reliés en direct (DCT).
    const c15 = [`${vitesse || ''}${niveau || ''}`, 'DCT', ...route.flatMap((r, i) => (i ? ['DCT', r] : [r]))].join(' ');

    const c16dest = terrain(troncon.dest, 'DEST');
    const eet = _hhmm(troncon.dureeMin);
    if (!eet) manquants.push('16');
    const altn = dernier ? plan.fuel?.diversion?.icao || null : null;
    const c16altn = altn ? terrain(altn, 'ALTN') : '';

    if (d) c18.unshift(`DOF/${jourSur ? _p(d.getUTCFullYear() % 100, 2) + _p(d.getUTCMonth() + 1, 2) + _p(d.getUTCDate(), 2) : '…'}`);
    if (d && !jourSur) manquants.push('18');
    const eets = [];
    for (const p of troncon.passages) {
        if (!p.fir || p.minDepuisDecollage == null || eets.some(e => e.startsWith(p.fir))) continue;
        eets.push(p.fir + _hhmm(p.minDepuisDecollage));
    }
    if (eets.length) c18.push('EET/' + eets.join(' '));
    // EET/ exigée pour chaque FIR traversée : une FIR que Prévol ne sait pas nommer reste à compléter.
    const firInconnue = troncon.passages.some(p => p.vers && p.vers !== 'FR' && !p.fir);

    const c19 = [];
    const e = saisie.endurance ?? null;
    if (e) c19.push(`E/${e}`); else manquants.push('19E');
    if (saisie.pob) c19.push(`P/${String(saisie.pob).replace(/\D/g, '').padStart(3, '0')}`); else manquants.push('19P');
    if (saisie.couleur) c19.push(`A/${String(saisie.couleur).toUpperCase()}`);
    if (saisie.pilote) c19.push(`C/${String(saisie.pilote).toUpperCase()}`);

    const v = (x) => x || '…';
    const message = [
        `(FPL-${v(c7)}-VG`,
        `-${v(c9)}/L-${v(c10)}`,
        `-${c13}${v(eobt)}`,
        `-${c15}`,
        `-${c16dest}${v(eet)}${c16altn ? ' ' + c16altn : ''}`,
        `-${c18.length ? c18.join(' ') : '0'})`,
    ].join('\n');
    return {
        cases: { 7: c7, 8: 'VG', 9: c9 ? `${c9}/L` : '', 10: c10, 13: c13 + (eobt || ''), 15: c15, 16: `${c16dest}${eet || ''}${c16altn ? ' ' + c16altn : ''}`, 18: c18.join(' '), 19: c19.join(' ') },
        message, manquants, firInconnue,
    };
}
