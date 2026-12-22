import { state, memoGet } from './core.js';
import { getAirportByICAO } from './terrains.js';
import { fenetreVol } from './notam-hazards.js';
import { getAirportFreqs, frequencePrincipale } from './freq-sia.js';
import { navLogLegs } from './flight-planner.js';

export function _coordsOf(icao) {
    const memo = memoGet(icao);
    const apt = memo?.lat == null ? getAirportByICAO(icao) : null;
    const lat = memo?.lat ?? apt?.lat ?? null;
    const lon = memo?.lon ?? apt?.lon ?? null;
    return (lat != null && lon != null) ? { lat, lon } : null;
}
// Heure de départ du plan : celle du champ « Départ (UTC) », sinon maintenant. Une heure déjà passée de plus
// d'une heure désigne le lendemain (même règle que la fenêtre des NOTAM).
export const _departPlanMs = () => fenetreVol(Date.now(), state.planDepartHour).fromMs;
export const _hZ = (ms) => { const d = new Date(ms); return String(d.getUTCHours()).padStart(2, '0') + 'h' + String(d.getUTCMinutes()).padStart(2, '0') + 'Z'; };
// Heure de départ saisie, pour le log de nav PDF : jour (JJ/MM) et heure UTC, vides si le champ est vide.
export function _departPourPdf() {
    if (state.planDepartHour == null) return { departJour: '', departHeure: '' };
    const ms = _departPlanMs();
    const d = new Date(ms);
    return {
        departJour: String(d.getUTCDate()).padStart(2, '0') + '/' + String(d.getUTCMonth() + 1).padStart(2, '0'),
        departHeure: _hZ(ms),
    };
}
export function _getMainFreq(icao) {
    const apt = getAirportByICAO(icao);
    if (!apt?.frequencies?.length) return null;
    const primary = apt.frequencies.find(f => f.primary) || apt.frequencies.find(f => f.type === 'TWR' || f.type === 'AFIS');
    return primary || apt.frequencies[0];
}
export function _legMainFreq(icao) {
    const { freqs } = getAirportFreqs(icao, getAirportByICAO(icao)?.frequencies || []);
    return frequencePrincipale(freqs, getAirportByICAO(icao)?.name || '');
}
export function _wpDisplayName(code) {
    const apt = getAirportByICAO(code);
    return apt?.freeWp && apt.name ? apt.name : code;
}

// Profil vertical par tronçon (écran et PDF), tiré des mêmes tronçons que le log.
export const _legProfile = (plan) => navLogLegs(plan).filter(r => !r.diversion)
    .map(r => ({ altFt: r.zRetFt, gsKt: r.gsKt, nm: r.distNm, poseEnd: r.poseEnd }));

export const recalculNuit = ({ choix, detectee, enCours }) => !choix && detectee !== enCours;
