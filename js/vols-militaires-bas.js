// Légende SCAN OACI 2026, avis important : vols militaires à basse altitude sous 1500 ft ASFC, du lundi au vendredi
// (jours fériés exceptés), de LS−30 à CS+30 ; croisière conseillée au-dessus de 1500 ft ASFC si possible et permis.
export const VOL_MIL_HAUTEUR_FT = 1500;
export const VOL_MIL_MARGE_MIN = 30;

const _iso = (a, m, j) => `${a}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`;

function _paques(a) {
    const b = a % 19, c = Math.floor(a / 100), d = a % 100;
    const e = Math.floor(c / 4), f = c % 4, g = Math.floor((c + 8) / 25), h = Math.floor((c - g + 1) / 3);
    const i = (19 * b + c - e - h + 15) % 30, k = Math.floor(d / 4), l = d % 4;
    const m = (32 + 2 * f + 2 * k - i - l) % 7, n = Math.floor((b + 11 * i + 22 * m) / 451);
    const mois = Math.floor((i + m - 7 * n + 114) / 31), jour = ((i + m - 7 * n + 114) % 31) + 1;
    return Date.UTC(a, mois - 1, jour);
}

// Code du travail, art. L3133-1 : jours fériés nationaux.
export function joursFeries(annee) {
    const p = _paques(annee);
    const decale = (j) => { const d = new Date(p + j * 86400000); return _iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };
    return new Set([
        _iso(annee, 1, 1), decale(1), _iso(annee, 5, 1), _iso(annee, 5, 8), decale(39), decale(50),
        _iso(annee, 7, 14), _iso(annee, 8, 15), _iso(annee, 11, 1), _iso(annee, 11, 11), _iso(annee, 12, 25),
    ]);
}

const _fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' });

export function jourOuvre(ms) {
    const parts = Object.fromEntries(_fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
    if (parts.weekday === 'Sat' || parts.weekday === 'Sun') return false;
    return !joursFeries(+parts.year).has(`${parts.year}-${parts.month}-${parts.day}`);
}

export function periodeVolsMilitaires(ms, lat, lon) {
    if (typeof SunCalc === 'undefined' || !Number.isFinite(ms) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (!jourOuvre(ms)) return false;
    const t = SunCalc.getTimes(new Date(ms), lat, lon);
    const lever = t?.sunrise?.getTime?.(), coucher = t?.sunset?.getTime?.();
    if (!Number.isFinite(lever) || !Number.isFinite(coucher)) return null;
    return ms >= lever - VOL_MIL_MARGE_MIN * 60000 && ms <= coucher + VOL_MIL_MARGE_MIN * 60000;
}

export function hauteurMiniSol(profile, altFt, frFrom = 0, frTo = 1) {
    const lo = Math.min(frFrom, frTo), hi = Math.max(frFrom, frTo);
    const pts = (profile?.points || []).filter((p) => Number.isFinite(p.elevFt) && p.frac >= lo && p.frac <= hi);
    if (!pts.length || !Number.isFinite(altFt)) return null;
    return Math.round(altFt - Math.max(...pts.map((p) => p.elevFt)));
}

export function alerteVolsMilitaires(profile, branches) {
    const res = [];
    (branches || []).forEach((b, i) => {
        const h = hauteurMiniSol(profile, b.altFt, b.frFrom, b.frTo);
        if (h == null || h >= VOL_MIL_HAUTEUR_FT) return;
        const dedans = periodeVolsMilitaires(b.debutMs, b.from?.lat, b.from?.lon)
            || periodeVolsMilitaires(b.finMs, b.to?.lat, b.to?.lon);
        if (dedans) res.push({ branche: i, hauteurFt: h });
    });
    return res.length ? { branches: res, hauteurMinFt: Math.min(...res.map((r) => r.hauteurFt)) } : null;
}

export function texteVolsMilitaires(plan, fr = true) {
    const v = plan?.volsMilitaires;
    if (!v) return '';
    const multi = !!plan.isMultiLeg && Array.isArray(plan.legs);
    const nums = multi ? ` (${fr ? 'branche' : 'leg'}${v.branches.length > 1 ? 's' : ''} ${v.branches.map((b) => b.branche + 1).join(', ')})` : '';
    return fr
        ? `Vols militaires à basse altitude : croisière prévue sous ${VOL_MIL_HAUTEUR_FT} ft ASFC${nums}, hauteur mini env. ${v.hauteurMinFt} ft, un jour ouvré entre LS-30 et CS+30. Croisez au-dessus de ${VOL_MIL_HAUTEUR_FT} ft ASFC si c'est possible et permis (carte OACI, avis important).`
        : `Low-level military flights: cruise planned below ${VOL_MIL_HAUTEUR_FT} ft AGL${nums}, minimum height about ${v.hauteurMinFt} ft, on a working day between SR-30 and SS+30. Cruise above ${VOL_MIL_HAUTEUR_FT} ft AGL whenever possible and allowed (ICAO chart, important notice).`;
}
