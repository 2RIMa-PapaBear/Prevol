import { state, I18N } from './core.js';
export const AGE_THRESHOLDS = {
    metar: { freshMin: 56, agingMin: 116 },
    taf:   { freshMin: 390, agingMin: 720 },
    // Dossier NOTAM : à actualiser au-delà de 30 min, comme la tuile du dossier de vol ; périmé à 2 h.
    // Un NOTAM publié dans la journée (piste fermée, zone activée) n'est pas dans un dossier plus ancien.
    notam: { freshMin: 31, agingMin: 120 },
};
// Prompt 21 (R101) : données météo annexes rechargées à chaque actualisation du terrain une fois ce délai
// passé, même sans changer de terrain. Avant, seul un autre terrain les rechargeait : un SIGMET du matin
// tenait jusqu'au soir.
export const RECHARGE_MS = { sigmet: 15 * 60000, lente: 60 * 60000 };
// dernier : { cle, t } du dernier chargement réussi, ou null.
export function aRecharger(dernier, cle, nowMs, delaiMs) {
    return !dernier || dernier.cle !== cle || !(nowMs - dernier.t < delaiMs);
}
export function thresholdsFor(type) {
    return AGE_THRESHOLDS[type] || AGE_THRESHOLDS.metar;
}
const METAR_MEMOIRE_MS = 3 * 3600e3;
// Heure d'observation lue dans le groupe ddhhmmZ du message affiché, jamais dans l'heure de chargement :
// un METAR collé ou ancien garde son âge réel (audit 07/11, R-06). Mois précédent si le jour n'est pas encore atteint.
export function metarObsTimeMs(text, nowMs = Date.now()) {
    const m = String(text || '').match(/\b(\d{2})(\d{2})(\d{2})Z\b/);
    if (!m) return null;
    const d = parseInt(m[1], 10), h = parseInt(m[2], 10), mn = parseInt(m[3], 10);
    if (d < 1 || d > 31 || h > 23 || mn > 59) return null;
    const now = new Date(nowMs);
    let best = null;
    for (const k of [0, -1, -2]) {
        const t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, d, h, mn);
        if (new Date(t).getUTCDate() !== d) continue;
        if (t > nowMs + 3600e3) continue;
        if (best == null || t > best) best = t;
    }
    return best;
}
export function garderMetarRecent(memoire, code, texte, nowMs = Date.now()) {
    const obs = metarObsTimeMs(texte, nowMs);
    const connu = memoire?.[code];
    if (obs != null && connu && metarObsTimeMs(connu, nowMs) > obs) return { texte: connu, memoire };
    const suite = Object.entries({ ...memoire, [code]: texte })
        .filter(([, t]) => nowMs - (metarObsTimeMs(t, nowMs) ?? 0) < METAR_MEMOIRE_MS).slice(-20);
    return { texte, memoire: Object.fromEntries(suite) };
}
export function metarAgeMin(obsTimeMs, nowMs = Date.now()) {
    if (!Number.isFinite(obsTimeMs)) return null;
    return Math.max(0, Math.floor((nowMs - obsTimeMs) / 60000));
}
export function ageLevel(min, type = 'metar') {
    if (!Number.isFinite(min)) return null;
    const th = thresholdsFor(type);
    if (min < th.freshMin) return 'fresh';
    if (min < th.agingMin) return 'aging';
    return 'old';
}
export function fmtAge(min) {
    if (!Number.isFinite(min)) return '—';
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60), m = min % 60;
    return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}
// Bandeau d'ancienneté du dossier NOTAM : jugé à la durée écoulée, jamais au jour calendaire
// (un dossier de 7 h restait « du jour » à 18 h, un dossier de 23 h 50 devenait ancien à minuit).
export function bandeauAgeNotam(fetchTs, nowMs = Date.now(), lang = state.lang) {
    if (!fetchTs) return null;
    const min = metarAgeMin(fetchTs, nowMs);
    const level = ageLevel(min, 'notam');
    if (!level || level === 'fresh') return null;
    const tr = I18N[lang] || I18N.fr;
    return { level, text: tr[level === 'old' ? 'notamAgeOld' : 'notamAgeAging'].replace('{age}', fmtAge(min)) };
}
export function nextAgeState(prev, { obsTimeMs = null, offline = false, type = 'metar' } = {}) {
    if (offline) return { obsTimeMs: prev?.obsTimeMs ?? null, offline: true, type: prev?.type ?? type };
    return { obsTimeMs: Number.isFinite(obsTimeMs) ? obsTimeMs : null, offline: false, type };
}

const LABELS = () => (state.lang === 'fr' ? {
    observed: (d) => `Observé il y a ${d}`,
    issued: (d) => `Émis il y a ${d}`,
    offlineMetar: (d) => `Réseau indisponible — dernière obs. il y a ${d}`,
    offlineTaf: (d) => `Réseau indisponible — dernier TAF émis il y a ${d}`,
    noData: 'Aucune observation',
} : {
    observed: (d) => `Observed ${d} ago`,
    issued: (d) => `Issued ${d} ago`,
    offlineMetar: (d) => `Network unavailable — last obs. ${d} ago`,
    offlineTaf: (d) => `Network unavailable — last TAF issued ${d} ago`,
    noData: 'No observation',
});

let _ageState = { obsTimeMs: null, offline: false, type: 'metar' };
let _timer = null;
let _badge = null;

function _render() {
    if (!_badge) return;
    const L = LABELS();
    const min = metarAgeMin(_ageState.obsTimeMs);
    if (min == null) { _badge.className = 'data-age-badge'; _badge.style.display = 'none'; return; }
    const level = _ageState.offline ? 'old' : ageLevel(min, _ageState.type);
    const d = fmtAge(min);
    const isTaf = _ageState.type === 'taf';
    _badge.style.display = '';
    _badge.className = `data-age-badge age-${level}`;
    _badge.textContent = _ageState.offline
        ? (isTaf ? L.offlineTaf(d) : L.offlineMetar(d))
        : (isTaf ? L.issued(d) : L.observed(d));
    _badge.title = new Date(_ageState.obsTimeMs).toISOString();
}

function _ensureBadge() {
    if (_badge) return _badge;
    const info = document.getElementById('lbl-info');
    if (!info || !info.parentElement) return null;
    _badge = document.createElement('span');
    _badge.id = 'data-age-badge';
    _badge.className = 'data-age-badge';
    _badge.style.display = 'none';
    info.after(_badge);
    return _badge;
}
export function dataAgeUpdate(metarText, opts = {}) {
    const type = opts.type === 'taf' ? 'taf' : 'metar';
    let obsTimeMs = null;
    if (metarText) {
        obsTimeMs = metarObsTimeMs(metarText);
    }
    if (obsTimeMs && type === 'metar') _dernierMetar = { icao: state.requestedIcao, obsMs: obsTimeMs };
    if (metarText && type === 'taf') noterTaf('loaded', obsTimeMs ?? Date.now());
    _ageState = nextAgeState(_ageState, { obsTimeMs, offline: !!opts.offline, type });
    _ensureBadge();
    _render();
}

const _tafs = new Map();
export function noterTaf(etat, ms = Date.now()) {
    if (state.requestedIcao) _tafs.set(state.requestedIcao, { etat, ms });
}
export function tafConsulte(nowMs = Date.now()) {
    const t = _tafs.get(state.requestedIcao);
    return t && ageLevel(metarAgeMin(t.ms, nowMs), 'taf') !== 'old' ? t.etat : null;
}
let _dernierMetar = null;
export function getLastMetarObsMs() {
    return _dernierMetar && _dernierMetar.icao === state.requestedIcao ? _dernierMetar.obsMs : null;
}
export function initDataAge() {
    _ensureBadge();
    if (!_timer) {
        _timer = setInterval(_render, 60000);
        document.addEventListener('lang-changed', _render);
    }
}
