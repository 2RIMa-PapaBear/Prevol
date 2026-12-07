const WEEKDAYS = { MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6, SUN: 7 };
// SR et SS en minutes UTC (audit du 06/12/2026 : calculés en heure locale puis ramenés par le fuseau de
// l'appareil, ils étaient faux d'une à deux heures hors de France). Inconnus : 04:00Z et 20:30Z, plus tôt et
// plus tard que tout lever et coucher en métropole, donc une fenêtre d'activité jamais trop courte.
export const SR_DEFAUT_UTC_MIN = 4 * 60;
export const SS_DEFAUT_UTC_MIN = 20 * 60 + 30;
function _toMin(token, sunTimes, tzShift = 0) {
    if (token === 'SR') return sunTimes?.sr ?? SR_DEFAUT_UTC_MIN;
    if (token === 'SS') return sunTimes?.ss ?? SS_DEFAUT_UTC_MIN;
    if (/^\d{4}$/.test(token)) return (((parseInt(token.slice(0, 2), 10) * 60 + parseInt(token.slice(2), 10) + tzShift) % 1440) + 1440) % 1440;
    return null;
}
export function parseItemD(str) {
    const s0 = String(str || '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (_parseMemo.has(s0)) return _parseMemo.get(s0);
    const r = _parseItemD(s0);
    _parseMemo.set(s0, r);
    return r;
}
const _parseMemo = new Map();
const _keysMemo = new WeakMap();

function _parseItemD(s) {
    if (!s || s === 'H24' || s === 'DAILY') return null;

    const out = [];
    for (const gRaw of s.split(',')) {
        const g = gRaw.trim();
        if (!g) continue;

        let days = null, weekdays = null, plages = [];
        // Un même groupe peut porter plusieurs plages (« 0830-1100 1230-1600 ») : toutes sont gardées.
        // Un jour écrit après une plage ouvre un nouveau segment (« MON 0800-1200 WED 1400-1600 ») :
        // chaque jour ne garde que ses propres plages.
        const pousser = () => {
            if (!plages.length) out.push({ days, weekdays, from: null, to: null });
            for (const [from, to] of plages) out.push({ days, weekdays, from, to });
        };
        const jetons = g.replace(/\b(SR|SS|\d{4})\s?-\s?(SR|SS|\d{4})\b/g, ' $1-$2 ').trim().split(/\s+/);

        for (const t of jetons) {
            if (t === 'DAILY' || t === 'H24') continue;
            const plage = t.match(/^(SR|SS|\d{4})-(SR|SS|\d{4})$/);
            if (plage) { plages.push([plage[1], plage[2]]); continue; }
            const estJour = /^(MON|TUE|WED|THU|FRI|SAT|SUN)(-(MON|TUE|WED|THU|FRI|SAT|SUN))?$/.test(t) || /^\d{1,2}(-\d{1,2})?$/.test(t);
            if (plages.length && estJour) { pousser(); days = null; weekdays = null; plages = []; }
            const wdRange = t.match(/^(MON|TUE|WED|THU|FRI|SAT|SUN)-(MON|TUE|WED|THU|FRI|SAT|SUN)$/);
            if (wdRange) {
                weekdays ??= new Set();
                for (let d = WEEKDAYS[wdRange[1]]; ; d = d % 7 + 1) {
                    weekdays.add(d);
                    if (d === WEEKDAYS[wdRange[2]]) break;
                }
                continue;
            }
            if (WEEKDAYS[t]) { (weekdays ??= new Set()).add(WEEKDAYS[t]); continue; }
            if (/^\d{1,2}$/.test(t) && +t >= 1 && +t <= 31) { (days ??= new Set()).add(+t); continue; }
            // Plage de jours « 12-15 », éventuellement à cheval sur deux mois (« 29-02 »).
            const jRange = t.match(/^(\d{1,2})-(\d{1,2})$/);
            if (jRange && +jRange[1] >= 1 && +jRange[1] <= 31 && +jRange[2] >= 1 && +jRange[2] <= 31) {
                days ??= new Set();
                for (let d = +jRange[1]; ; d = d % 31 + 1) {
                    days.add(d);
                    if (d === +jRange[2]) break;
                }
                continue;
            }
        }

        pousser();
    }
    return out.length ? out : null;
}
export function notamZoneKeys(notam) {
    let keys = _keysMemo.get(notam);
    if (keys) return keys;
    keys = new Set();
    const texts = [notam?.itemE, notam?.multiLanguage?.itemE];
    for (const txt of texts) {
        const s = String(txt || '').toUpperCase();
        // Suffixe de tronçon : lettre seule (R 45 A), lettre + chiffres (R 45 S1, R 49 H3),
        // sous-tronçon (R 45 S6.1) ou deux lettres (R 45 NS). Même forme que _rdpKey (airspaces.js),
        // zéros de tête retirés. Deux lettres peuvent être un mot (« R 45 TO R 46 ») : la clé sans
        // suffixe est alors gardée aussi.
        const re = /(?:^|[^A-Z0-9])(?:LF-)?([RDP])\s?(\d{1,4})\s?([A-Z]{1,2}(?:\d{1,2}(?:\.\d)?)?)?(?![A-Z0-9]|\.\d)/g;
        let m;
        while ((m = re.exec(s)) !== null) {
            const base = m[1] + parseInt(m[2], 10);
            keys.add(base + (m[3] || ''));
            if (/^[A-Z]{2}/.test(m[3] || '')) keys.add(base);
            // Sous-secteurs énumérés après le premier : « LF-R68 A B C », « LF-D596 A/B/C », « R203 A AND B ».
            if (/^[A-Z]$/.test(m[3] || '')) {
                const suite = s.slice(re.lastIndex).match(/^(?:\s*(?:\/|,|-|\bAND\b|\bET\b)?\s*[A-Z](?![A-Z0-9]))+/);
                for (const l of (suite?.[0] || '').match(/(?<![A-Z])[A-Z](?![A-Z0-9])/g) || []) keys.add(base + l);
            }
        }
    }
    _keysMemo.set(notam, keys);
    return keys;
}
function _statusToday(groups, nowD, sunTimes) {
    const dom = nowD.getUTCDate();
    const wd = nowD.getUTCDay() === 0 ? 7 : nowD.getUTCDay();
    const nowMin = nowD.getUTCHours() * 60 + nowD.getUTCMinutes();
    const mod = (min) => ((min % 1440) + 1440) % 1440;
    const hhmm = (min) => { min = mod(min); return `${String(Math.floor(min / 60)).padStart(2, '0')}${String(min % 60).padStart(2, '0')}`; };
    const versUtc = (tok) => {
        const v = _toMin(tok, sunTimes, 0);
        return v == null ? null : mod(v);
    };

    // Veille (jour UTC) : un créneau qui passe minuit (« 12 2200-0200 ») court encore le 13 avant 02:00.
    const veille = new Date(nowD.getTime() - 86400000);
    const ydom = veille.getUTCDate(), ywd = veille.getUTCDay() === 0 ? 7 : veille.getUTCDay();
    const vaut = (g, d, w) => (!g.days || g.days.has(d)) && (!g.weekdays || g.weekdays.has(w));
    let upcoming = null;
    for (const g of groups) {
        const ajd = vaut(g, dom, wd), hier = vaut(g, ydom, ywd);
        if (!ajd && !hier) continue;

        let a = g.from ? versUtc(g.from) : 0;
        let b = g.to ? versUtc(g.to) : 24 * 60;
        if (a == null || b == null) continue;
        if (!g.from && !g.to) { if (ajd) return { state: 'active', detail: 'H24' }; continue; }
        if (b <= a) {
            if ((ajd && nowMin >= a) || (hier && nowMin < b)) return { state: 'active', detail: `${hhmm(a)}-${hhmm(b)}` };
            if (!ajd) continue;
            // Créneau qui passe minuit, pas encore commencé (« 1930-0030 » à 17:00) : à venir aujourd'hui.
            upcoming ??= { state: 'today', detail: `${hhmm(a)}-${hhmm(b)}` };
        } else if (!ajd) {
            continue;
        } else if (nowMin >= a && nowMin < b) {
            return { state: 'active', detail: `${hhmm(a)}-${hhmm(b)}` };
        } else if (nowMin < a) {
            upcoming ??= { state: 'today', detail: `${hhmm(a)}-${hhmm(b)}` };
        }
    }
    return upcoming || { state: 'off', detail: '' };
}
// NOTAM AZBA (activité du RTBA, série Z, code Q RRCA) : l'item E donne les créneaux UTC tronçon par tronçon,
//     ZONES AIRFORCE RTBA ACT
//     ZONE R57 BRETAGNE
//     0900-1100:ACTIVE
//     1611-0059:ACTIVE
// et l'item D est vide. Renvoie Map clé de zone → périodes absolues { start, end } (ms), bornées par la
// validité du NOTAM ; null si le NOTAM n'a pas ce format.
const _azbaMemo = new WeakMap();
export function azbaSlots(n) {
    if (!n || typeof n !== 'object') return null;
    if (_azbaMemo.has(n)) return _azbaMemo.get(n);
    const r = _azbaSlots(n);
    _azbaMemo.set(n, r);
    return r;
}
function _azbaSlots(n) {
    const txt = String(n.itemE || n.multiLanguage?.itemE || '').toUpperCase();
    if (!/\bRTBA\b/.test(txt) || !/^\s*ZONE\s/m.test(txt)) return null;
    const st = Date.parse(n.startValidity || '');
    const en = Date.parse(n.endValidity || '');
    if (!Number.isFinite(st) || !Number.isFinite(en) || en <= st) return null;
    const jour0 = Date.UTC(new Date(st).getUTCFullYear(), new Date(st).getUTCMonth(), new Date(st).getUTCDate());
    const nbJours = Math.ceil((en - jour0) / 86400000);
    const out = new Map();
    let cle = null;
    for (const ligne of txt.split(/\r?\n/)) {
        const z = ligne.match(/^\s*ZONE\s+(?:LF-)?([RDP])\s?(\d{1,4})\s?([A-Z]{1,2}(?:\d{1,2}(?:\.\d)?)?)?(?=\s|$)/);
        if (z) {
            cle = z[1] + parseInt(z[2], 10) + (z[3] || '');
            if (!out.has(cle)) out.set(cle, []);
            continue;
        }
        if (!cle) continue;
        for (const m of ligne.matchAll(/\b(\d{2})(\d{2})\s?-\s?(\d{2})(\d{2})\s*:\s*ACTIVE\b/g)) {
            const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
            for (let j = 0; j < nbJours; j++) {
                const base = jour0 + j * 86400000;
                const s = Math.max(st, base + a * 60000);
                const e = Math.min(en, base + (b <= a ? b + 1440 : b) * 60000);
                if (e > s) out.get(cle).push({ start: s, end: e });
            }
        }
    }
    for (const per of out.values()) per.sort((x, y) => x.start - y.start);
    return out.size ? out : null;
}
// Zones citées par un NOTAM : celles de son item E AZBA s'il en a un, sinon les désignateurs de l'item E.
function _clesNotam(n) {
    const az = azbaSlots(n);
    return az ? new Set(az.keys()) : notamZoneKeys(n);
}
// « HHMM-HHMM » en heure UTC d'une période absolue, comme dans les NOTAM (même forme que le détail de zoneActivation).
function _hhmmPeriode(p) {
    const f = (ms) => { const d = new Date(ms); return `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}`; };
    return `${f(p.start)}-${f(p.end)}`;
}
function _memeJourLocal(a, b) {
    const x = new Date(a), y = new Date(b);
    return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}
// NOTAM « trigger » (code Q en TT, ex. RTTT) : il annonce un SUP AIP et n'active aucune zone ; l'activation
// éventuelle fera l'objet d'un autre NOTAM. Sans item D, il passait pour une activation H24 (R1168/26, qui met
// pourtant LF-D18 A1 en sommeil). Il reste lisible dans la fiche de la zone et dans le dossier.
export function notamTrigger(n) {
    const q = `${n?.qLine?.code23 || ''}${n?.qLine?.code45 || ''}${n?.qLine?.code || ''}`.toUpperCase();
    return /TT$/.test(q) || /^\s*(NOTAM\s+TRIGGER|TRIGGER\s+NOTAM)\b/i.test(String(n?.multiLanguage?.itemE || n?.itemE || ''));
}
export function zoneActivation(zoneKey, notams, now = Date.now(), sunTimes = null) {
    if (!zoneKey || !Array.isArray(notams) || !notams.length) return null;
    const nowD = new Date(now);
    let planned = null;

    for (const n of notams) {
        if (notamTrigger(n) || !_clesNotam(n).has(zoneKey)) continue;
        const st = Date.parse(n.startValidity || '');
        const en = Date.parse(n.endValidity || '');
        const ref = { series: String(n.series || ''), number: n.number || 0, year: n.year || 0 };
        const az = azbaSlots(n);
        if (az) {
            // Créneaux propres au tronçon : un NOTAM AZBA à venir aujourd'hui compte comme planifié.
            for (const p of az.get(zoneKey) || []) {
                if (p.start <= now && now < p.end) return { status: 'ACTIVE', detail: _hhmmPeriode(p), notam: ref };
                if (p.start > now && _memeJourLocal(p.start, now) && !planned)
                    planned = { status: 'PLANIFIEE', detail: _hhmmPeriode(p), notam: ref };
            }
            continue;
        }
        if (Number.isFinite(st) && now < st) continue;
        if (Number.isFinite(en) && now > en) continue;

        const groups = parseItemD(n.itemD);
        const r = groups
            ? _statusToday(groups, nowD, sunTimes)
            : { state: 'active', detail: 'H24' };
        if (r.state === 'active') return { status: 'ACTIVE', detail: r.detail, notam: ref };
        if (r.state === 'today' && !planned) planned = { status: 'PLANIFIEE', detail: r.detail, notam: ref };
    }
    return planned;
}
// Créneaux du jour d'un item D, en heure UTC « HHMM-HHMM », comme dans le NOTAM (même forme que le détail de zoneActivation).
function _slotsToday(groups, nowD, sunTimes) {
    const dom = nowD.getUTCDate();
    const wd = nowD.getUTCDay() === 0 ? 7 : nowD.getUTCDay();
    const mod = (min) => ((min % 1440) + 1440) % 1440;
    const hhmm = (min) => { min = mod(min); return `${String(Math.floor(min / 60)).padStart(2, '0')}${String(min % 60).padStart(2, '0')}`; };
    const versUtc = (tok) => {
        const v = _toMin(tok, sunTimes, 0);
        return v == null ? null : mod(v);
    };
    const out = [];
    for (const g of groups) {
        if (g.days && !g.days.has(dom)) continue;
        if (g.weekdays && !g.weekdays.has(wd)) continue;
        if (!g.from && !g.to) { out.push('H24'); continue; }
        const a = g.from ? versUtc(g.from) : 0;
        const b = g.to ? versUtc(g.to) : 24 * 60;
        if (a == null || b == null) continue;
        out.push(`${hhmm(a)}-${hhmm(b)}`);
    }
    return out;
}
// Périodes d'activation du jour en dates absolues (ms UTC), bornées par la validité du NOTAM.
// Une plage qui passe minuit (« 2200-0100 ») finit le lendemain.
function _periodsToday(groups, nowD, sunTimes, st, en) {
    if (!groups) {
        // Sans item D : active toute la validité du NOTAM.
        return (Number.isFinite(st) || Number.isFinite(en))
            ? [{ start: Number.isFinite(st) ? st : null, end: Number.isFinite(en) ? en : null }] : [];
    }
    const today0 = Date.UTC(nowD.getUTCFullYear(), nowD.getUTCMonth(), nowD.getUTCDate());
    const mod = (min) => ((min % 1440) + 1440) % 1440;
    const versUtc = (tok) => {
        const v = _toMin(tok, sunTimes, 0);
        return v == null ? null : mod(v);
    };
    const out = [];
    // La veille compte pour une plage qui passe minuit et court encore aujourd'hui.
    for (const off of [-1, 0]) {
        const day0 = today0 + off * 86400000;
        const d = new Date(day0);
        const dom = d.getUTCDate();
        const wd = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
        for (const g of groups) {
            if (g.days && !g.days.has(dom)) continue;
            if (g.weekdays && !g.weekdays.has(wd)) continue;
            const a = g.from ? versUtc(g.from) : 0;
            const b = g.to ? versUtc(g.to) : 24 * 60;
            if (a == null || b == null) continue;
            let s = day0 + a * 60000;
            let e = day0 + (b <= a ? b + 1440 : b) * 60000;
            if (off < 0 && e <= today0) continue;
            if (Number.isFinite(st)) s = Math.max(s, st);
            if (Number.isFinite(en)) e = Math.min(e, en);
            if (e > s) out.push({ start: s, end: e });
        }
    }
    return out.sort((x, y) => x.start - y.start);
}
// Niveau de la ligne Q (centaines de pieds) en pieds ; absent ou illisible → null.
const _niveauFt = (v) => (v == null || v === '' || !Number.isFinite(Number(v))) ? null : Number(v) * 100;
export function limiteNotam(v) {
    const t = String(v ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (!t) return null;
    if (/^(SFC|GND)$/.test(t)) return { txt: 'SFC', ft: 0, ref: 'SFC' };
    if (t === 'UNL') return { txt: 'UNL', ft: Infinity, ref: 'UNL' };
    let m = t.match(/^FL ?(\d{2,3})$/);
    if (m) return { txt: `FL${m[1].padStart(3, '0')}`, ft: Number(m[1]) * 100, ref: 'FL' };
    m = t.match(/^(\d{1,6}) ?(FT|M) ?(AGL|ASFC|AMSL|MSL)?$/);
    if (!m) return null;
    const ft = m[2] === 'M' ? Math.round(Number(m[1]) * 3.28084) : Number(m[1]);
    const sol = m[3] === 'AGL' || m[3] === 'ASFC';
    return { txt: `${ft} ft ${sol ? 'AGL' : 'AMSL'}`, ft, ref: sol ? 'ASFC' : 'AMSL' };
}
// Fiche complète d'activation d'une zone : chaque NOTAM en vigueur qui la cite, avec son état,
// ses créneaux du jour, sa validité et son texte. Les NOTAM actifs viennent en tête.
export function zoneActivationDetails(zoneKey, notams, now = Date.now(), sunTimes = null) {
    if (!zoneKey || !Array.isArray(notams) || !notams.length) return [];
    const nowD = new Date(now);
    const rang = { ACTIVE: 0, PLANIFIEE: 1, OFF: 2 };
    const out = [];
    for (const n of notams) {
        if (!_clesNotam(n).has(zoneKey)) continue;
        const st = Date.parse(n.startValidity || '');
        const en = Date.parse(n.endValidity || '');
        const az = azbaSlots(n);
        // Un NOTAM AZBA du lendemain (publié dès 17 h la veille) figure dans la fiche ; les autres NOTAM
        // à venir non.
        if (Number.isFinite(st) && now < st && !az) continue;
        if (Number.isFinite(en) && now > en) continue;
        const groups = az ? null : parseItemD(n.itemD);
        const act = zoneActivation(zoneKey, [n], now, sunTimes);
        const perAz = az ? (az.get(zoneKey) || []).filter(p => p.end > now) : null;
        out.push({
            notam: { series: String(n.series || ''), number: n.number || 0, year: n.year || 0 },
            status: act ? act.status : 'OFF',
            detail: act ? act.detail : '',
            slotsToday: perAz ? perAz.filter(p => _memeJourLocal(p.start, now)).map(_hhmmPeriode)
                : (groups ? _slotsToday(groups, nowD, sunTimes) : ['H24']),
            periods: perAz || _periodsToday(groups, nowD, sunTimes, st, en),
            rtba: !!az || /\b(RTBA|AZBA)\b/i.test(`${n.itemE || ''} ${n.multiLanguage?.itemE || ''}`),
            source: n._source === 'azba' ? 'azba' : 'dossier',
            start: Number.isFinite(st) ? st : null,
            end: Number.isFinite(en) ? en : null,
            itemD: String(n.itemD || '').trim(),
            itemE: String(n.multiLanguage?.itemE || n.itemE || '').trim(),
            lowerFt: _niveauFt(n.qLine?.lower),
            upperFt: _niveauFt(n.qLine?.upper),
            plancherNotam: az ? null : limiteNotam(n.itemF),
            plafondNotam: az ? null : limiteNotam(n.itemG),
        });
    }
    return out.sort((a, b) => rang[a.status] - rang[b.status]);
}
export function zoneActiveToday(zone, notams, now = Date.now(), sunTimes = null) {
    const hor = String(zone?.hor || '').toUpperCase();
    const key = zone?.key;
    if (hor !== 'NOTAM' || !key || !Array.isArray(notams) || !notams.length) return true;
    let mentioned = false;
    for (const n of notams) {
        if (notamTrigger(n) || !_clesNotam(n).has(key)) continue;
        const st = Date.parse(n.startValidity || '');
        const en = Date.parse(n.endValidity || '');
        if ((Number.isFinite(st) && now < st) || (Number.isFinite(en) && now > en)) continue;
        mentioned = true;
        if (zoneActivation(key, [n], now, sunTimes)) return true;
    }
    return !mentioned;
}
