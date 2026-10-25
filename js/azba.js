const WEEKDAYS = { MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6, SUN: 7 };
function _toMin(token, sunTimes, tzShift = 0) {
    if (token === 'SR') return sunTimes?.sr ?? 6 * 60 + 30;
    if (token === 'SS') return sunTimes?.ss ?? 19 * 60 + 45;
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

        let days = null, weekdays = null;
        let from = null, to = null;
        const mPlage = g.match(/\b(SR|SS|\d{4})\s?-\s?(SR|SS|\d{4})\b/);
        if (mPlage) { from = mPlage[1]; to = mPlage[2]; }

        for (const t of g.split(/\s+/)) {
            if (t === 'DAILY' || t === 'H24') continue;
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
        }

        out.push({ days, weekdays, from, to });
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
        const re = /(?:^|[^A-Z0-9])(?:LF-)?([RDP])\s?(\d{1,3})\s?([A-Z])?(?![A-Z0-9])/g;
        let m;
        while ((m = re.exec(s)) !== null) {
            keys.add(m[1] + m[2] + (m[3] || ''));
        }
    }
    _keysMemo.set(notam, keys);
    return keys;
}
function _statusToday(groups, nowD, sunTimes) {
    const dom = nowD.getUTCDate();
    const wd = nowD.getUTCDay() === 0 ? 7 : nowD.getUTCDay();
    const nowMin = nowD.getUTCHours() * 60 + nowD.getUTCMinutes();
    const tzShift = -nowD.getTimezoneOffset();
    const mod = (min) => ((min % 1440) + 1440) % 1440;
    const hhmm = (min) => { min = mod(min + tzShift); return `${String(Math.floor(min / 60)).padStart(2, '0')}${String(min % 60).padStart(2, '0')}`; };
    const versUtc = (tok) => {
        const v = _toMin(tok, sunTimes, 0);
        return v == null ? null : (tok === 'SR' || tok === 'SS') ? mod(v - tzShift) : v;
    };

    let upcoming = null;
    for (const g of groups) {
        if (g.days && !g.days.has(dom)) continue;
        if (g.weekdays && !g.weekdays.has(wd)) continue;

        let a = g.from ? versUtc(g.from) : 0;
        let b = g.to ? versUtc(g.to) : 24 * 60;
        if (a == null || b == null) continue;
        if (!g.from && !g.to) return { state: 'active', detail: 'H24' };
        if (b <= a) {
            if (nowMin >= a || nowMin < b) return { state: 'active', detail: `${hhmm(a)}-${hhmm(b)}` };
        } else if (nowMin >= a && nowMin < b) {
            return { state: 'active', detail: `${hhmm(a)}-${hhmm(b)}` };
        } else if (nowMin < a) {
            upcoming ??= { state: 'today', detail: `${hhmm(a)}-${hhmm(b)}` };
        }
    }
    return upcoming || { state: 'off', detail: '' };
}
export function zoneActivation(zoneKey, notams, now = Date.now(), sunTimes = null) {
    if (!zoneKey || !Array.isArray(notams) || !notams.length) return null;
    const nowD = new Date(now);
    let planned = null;

    for (const n of notams) {
        if (!notamZoneKeys(n).has(zoneKey)) continue;
        const st = Date.parse(n.startValidity || '');
        const en = Date.parse(n.endValidity || '');
        if (Number.isFinite(st) && now < st) continue;
        if (Number.isFinite(en) && now > en) continue;

        const groups = parseItemD(n.itemD);
        const r = groups
            ? _statusToday(groups, nowD, sunTimes)
            : { state: 'active', detail: 'H24' };
        const ref = { series: String(n.series || ''), number: n.number || 0, year: n.year || 0 };
        if (r.state === 'active') return { status: 'ACTIVE', detail: r.detail, notam: ref };
        if (r.state === 'today' && !planned) planned = { status: 'PLANIFIEE', detail: r.detail, notam: ref };
    }
    return planned;
}
export function zoneActiveToday(zone, notams, now = Date.now(), sunTimes = null) {
    const hor = String(zone?.hor || '').toUpperCase();
    const key = zone?.key;
    if (hor !== 'NOTAM' || !key || !Array.isArray(notams) || !notams.length) return true;
    let mentioned = false;
    for (const n of notams) {
        if (!notamZoneKeys(n).has(key)) continue;
        const st = Date.parse(n.startValidity || '');
        const en = Date.parse(n.endValidity || '');
        if ((Number.isFinite(st) && now < st) || (Number.isFinite(en) && now > en)) continue;
        mentioned = true;
        if (zoneActivation(key, [n], now, sunTimes)) return true;
    }
    return !mentioned;
}
