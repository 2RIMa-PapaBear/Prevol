// Tri des NOTAM par gravité pour le vol préparé (SERA.2010 b) : prendre connaissance, avant le vol,
// de tous les renseignements utiles). Trois étages :
//   A. code Q (OACI Doc 8126) : sujet (lettres 2-3) et état (lettres 4-5) donnent un niveau de base ;
//   B. texte (item E, anglais et français) : filet de sécurité quand le code Q est générique ou mal choisi ;
//   C. contexte du vol : terrain, fenêtre horaire, horaires D), altitude, piste retenue, jour ou nuit.
// Aucune dépendance au DOM : le panneau NOTAM (notam.js) fournit le contexte et affiche le résultat.
// L'analyse aide la lecture, elle ne la remplace pas : un NOTAM n'est jamais masqué, seulement classé.
import { I18N } from './core.js';
import { RE_RUNWAY_DIST } from './runway-notam.js';

export const NIVEAUX = ['critique', 'attention', 'info'];
const RANG = { critique: 0, attention: 1, info: 2 };
const pire = (a, b) => (RANG[a] <= RANG[b] ? a : b);
const plafonne = (niveau, max) => (RANG[niveau] < RANG[max] ? max : niveau);

// A. Code Q : premier motif reconnu. `q` porte sur les quatre lettres sujet + état (ex. « MRLC »).
export const REGLES_Q = [
    { q: /^FALC/, kind: 'ad_closed', level: 'critique' },
    { q: /^FA(LV|LP)/, kind: 'ad_vfr_closed', level: 'critique' },
    { q: /^FALT/, kind: 'ad_restricted', level: 'critique' },
    { q: /^MRLC/, kind: 'rwy_closed', level: 'critique' },
    { q: /^MR(LV|LP)/, kind: 'rwy_vfr_closed', level: 'critique' },
    { q: /^M[DT]/, kind: 'rwy_distances', level: 'critique' },
    { q: /^M[RS]/, kind: 'rwy_limited', level: 'attention' },
    { q: /^M[AXY]/, kind: 'taxiway', level: 'attention' },
    { q: /^M[KNP]/, kind: 'other', level: 'info' },
    { q: /^FU/, kind: 'fuel', level: 'attention' },
    { q: /^L[A-Z](AS|AU|LC|CH|LT)/, kind: 'lighting', level: 'attention' },
    { q: /^A[A-Z](LV|LP)/, kind: 'vfr_prohibited', level: 'critique' },
    { q: /^R[ADMOPRT](CA|LP|AL)/, kind: 'zone_active', level: 'critique' },
    { q: /^R[A-Z](CD|CN)/, kind: 'zone_info', level: 'info' },
    { q: /^R[A-Z]TT/, kind: 'zone_sup', level: 'attention' },
    { q: /^R/, kind: 'zone_info', level: 'attention' },
    { q: /^WM/, kind: 'firing', level: 'critique' },
    { q: /^WP/, kind: 'parachute', level: 'attention' },
    { q: /^W/, kind: 'activity', level: 'attention' },
    { q: /^(S[A-Z]|A[A-Z])(AH|CD|CA|LT|AS|AU|LC)/, kind: 'ats', level: 'attention' },
    { q: /^G[AW]/, kind: 'gnss', level: 'attention' },
    { q: /^(C[A-Z]|SE)/, kind: 'comms', level: 'attention' },
    { q: /^OB/, kind: 'obstacle', level: 'info' },
    { q: /^OL/, kind: 'lighting', level: 'info' },
    { q: /^[NP]/, kind: 'navaid', level: 'info' },
];

// B. Texte : motifs testés sur l'item E anglais et sa version française, en majuscules sans accents.
export const REGLES_TEXTE = [
    { re: /\b(AD|AERODROME|TERRAIN)\s+(CLSD|CLOSED|FERME)\b/, kind: 'ad_closed', level: 'critique' },
    { re: /\b(RWYS?|PISTES?)(\s+\d{2}[LRC]?(\s*(\/|,|&|\bAND\b|\bET\b)\s*\d{2}[LRC]?)*)?\s+(CLSD|CLOSED|FERMEES?)\b/, kind: 'rwy_closed', level: 'critique' },
    { re: RE_RUNWAY_DIST, kind: 'rwy_distances', level: 'critique' },
    { re: /\bVFR\s+(PROHIBITED|NOT\s+AUTHORI[SZ]ED|INTERDITS?)\b|\b(CLOSED|FERMEE?)\s+(TO|AUX?)\s+VFR\b/, kind: 'vfr_prohibited', level: 'critique' },
    { re: /\bRESERVED\s+FOR\s+(HOME\s+)?BASED\b|\bRESERVEE?\s+AUX\s+AERONEFS\s+BASES\b/, kind: 'ad_restricted', level: 'critique' },
    { re: /\b(FIRING|TIRS?)\b/, kind: 'firing', level: 'critique' },
    { re: /\b(ZRT|ZIT|ZDT|PROHIBITED\s+AREA|RESTRICTED\s+AREA|DANGER\s+AREA|ZONE\s+(REGLEMENTEE|INTERDITE|DANGEREUSE))\b.{0,80}\b(ACTIVATED|ACTIVEE?|ACT)\b/, kind: 'zone_active', level: 'critique' },
    { re: /\b(PJE|PARACHUT\w*)\b/, kind: 'parachute', level: 'attention' },
    { re: /\b(GNSS|GPS)\b.{0,60}\b(INTERFERENCE|JAMMING|BROUILLAGE|UNRELIABLE|NON\s+FIABLE)\b/, kind: 'gnss', level: 'attention' },
    { re: /\b(FUEL|AVGAS|CARBURANT|UL\s?91|JET\s?A1)\b/, kind: 'fuel', level: 'attention' },
    { re: /\b(CRANE|GRUE)S?\b/, kind: 'obstacle', level: 'attention' },
    { re: /\b(WIP|WORK\s+IN\s+PROGRESS|WORKS|TRAVAUX)\b/, kind: 'works', level: 'attention' },
    { re: /\b(BIRDS?|OISEAUX|AVIAIRE)\b/, kind: 'birds', level: 'attention' },
    { re: /(\bU\/S\b|\bHS\b|\bNOT\s+AVBL\b|\bUNSERVICEABLE\b|\bINDISPONIBLE\b|\bNON\s+DISPONIBLE\b)/, kind: 'unserviceable', level: 'attention' },
];
const RE_SUSPENDU = /\b(SUSPENDED|SUSPENDUE?S?|CANCELLED|CNL|ANNULEE?S?)\b/;
const RE_NUIT = /\b(NIGHT|NUIT|VFR\s*N)\b|\bSS\s*(PLUS|\+)/;
// Seuils cités, y compris en liste : « RWY 04 AND 22 », « PISTES 04 ET 22 », « RWY 04/22 ».
const RE_PISTES = /\b(?:RWYS?|PISTES?|QFU)\s*(\d{2}[LRC]?(?:\s*(?:\/|,|&|\bAND\b|\bET\b)\s*\d{2}[LRC]?)*)/g;

// Sujets propres à un terrain : hors départ, arrivée et dégagement, ils ne sont qu'informatifs.
const KINDS_TERRAIN = new Set(['ad_closed', 'ad_vfr_closed', 'ad_restricted', 'rwy_closed', 'rwy_vfr_closed',
    'rwy_distances', 'rwy_limited', 'taxiway', 'fuel', 'lighting', 'obstacle', 'works', 'birds', 'unserviceable']);
const KINDS_PISTE = new Set(['rwy_closed', 'rwy_vfr_closed', 'rwy_distances', 'rwy_limited']);
const KINDS_FERMETURE = new Set(['rwy_closed', 'rwy_vfr_closed']);
const KINDS_NUIT = new Set(['lighting', 'ad_vfr_closed', 'rwy_vfr_closed', 'vfr_prohibited']);
// Marge sous la base d'un NOTAM d'espace pour le considérer hors de votre altitude.
export const MARGE_ALTITUDE_FT = 1000;

function _texte(n) {
    const brut = `${n?.itemE || ''} ${n?.multiLanguage?.itemE || ''}`;
    return brut.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ');
}
function _ms(v) {
    const t = v ? Date.parse(v) : NaN;
    return Number.isFinite(t) ? t : null;
}
export function notamRef(n) {
    const y = String(n?.year ?? '').slice(-2);
    return `${n?.series || ''}${n?.number ?? ''}${y ? '/' + y : ''}`.trim();
}
export function pistesCitees(texte) {
    const out = new Set();
    let m;
    RE_PISTES.lastIndex = 0;
    while ((m = RE_PISTES.exec(texte))) for (const id of m[1].match(/\d{2}[LRC]?/g)) out.add(id);
    return [...out];
}

// A + B : niveau intrinsèque du NOTAM, sans contexte de vol.
export function classerNotam(n) {
    const q = `${n?.qLine?.code23 || ''}${n?.qLine?.code45 || ''}`.toUpperCase();
    const texte = _texte(n);
    const rq = q.length >= 2 ? REGLES_Q.find(r => r.q.test(q)) : null;
    const rt = REGLES_TEXTE.find(r => r.re.test(texte));
    const generique = !rq || /XX$/.test(q);
    // NOTAM « trigger » : annonce d'un AIP SUP, l'activation éventuelle fera l'objet d'un autre NOTAM.
    const trigger = /TT$/.test(q);
    let level = rq?.level || 'info', kind = rq?.kind || 'other', source = rq ? 'q' : null;
    const notes = [];
    // Le texte relève toujours un NOTAM critique ; il ne relève « attention » que si le code Q est muet.
    if (rt && !trigger && (rt.level === 'critique' || generique) && RANG[rt.level] < RANG[level]) {
        level = rt.level; kind = rt.kind; source = rq ? 'q+texte' : 'texte';
        if (generique) notes.push({ key: 'text_only' });
    }
    // Code MD sans distance citée (RESA, bande…) : à lire, sans bloquer le vol.
    if (kind === 'rwy_distances' && source === 'q' && !RE_RUNWAY_DIST.test(texte)) level = 'attention';
    if (/^[WR]/.test(q) && RE_SUSPENDU.test(texte)) {
        level = 'info';
        notes.push({ key: 'suspended' });
    }
    return { level, kind, source: source || 'aucune', q, pistes: pistesCitees(texte), nuit: RE_NUIT.test(texte), notes };
}

// Horaires D) simples (« 0800-1130 1300-1700 », « H24 ») : liste d'intervalles quotidiens en minutes UTC.
// Toute autre forme (dates, jours, SR-SS) renvoie null : on ne déclasse jamais sur un horaire mal compris.
export function horairesQuotidiens(itemD) {
    const d = String(itemD || '').trim().toUpperCase();
    if (!d) return null;
    if (d === 'H24' || /^SR\s*-\s*SS$/.test(d)) return d === 'H24' ? [[0, 1440]] : 'jour';
    if (!/^(\d{4}-\d{4}[\s,]*)+$/.test(d)) return null;
    const out = [];
    for (const m of d.matchAll(/(\d{2})(\d{2})-(\d{2})(\d{2})/g)) {
        const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
        if (a > 1440 || b > 1440) return null;
        if (b > a) out.push([a, b]);
        else { out.push([a, 1440]); out.push([0, b]); }
    }
    return out.length ? out : null;
}
function _horairesCroisent(intervalles, fromMs, toMs) {
    const jour0 = Math.floor(fromMs / 86400000) * 86400000;
    for (let j = jour0; j < toMs; j += 86400000) {
        for (const [a, b] of intervalles) {
            if (j + a * 60000 < toMs && j + b * 60000 > fromMs) return true;
        }
    }
    return false;
}
function _memePiste(cites, retenue) {
    const fins = String(retenue || '').toUpperCase().split('/').map(s => s.trim()).filter(Boolean);
    return fins.some(f => cites.includes(f));
}

// C. Contexte : { dep, dest, alternates[] (posés intermédiaires puis déroutement), diversion, fromMs, toMs,
//   cruiseAltFt, night, runways: { ICAO: 'RWY' },
//   jours: [[leverMs, coucherMs], …] au terrain de départ, pour les horaires D) « SR-SS » }.
export function analyserNotam(n, ctx = {}) {
    const base = classerNotam(n);
    let level = base.level;
    const notes = [...base.notes];
    const locs = String(n?.itemA || '').toUpperCase().split(/\s+/).filter(Boolean);
    const plan = new Set([ctx.dep, ctx.dest, ...(ctx.alternates || [])].filter(Boolean).map(s => String(s).toUpperCase()));
    const scope = String(n?.qLine?.scope || '').toUpperCase();
    const terrain = locs.find(l => plan.has(l)) || null;
    const icao = terrain || locs[0] || n?.sectionCode || '';

    if (KINDS_TERRAIN.has(base.kind) && plan.size && scope === 'A' && !terrain) {
        level = plafonne(level, 'info');
        notes.push({ key: 'not_planned_ad' });
    } else if (base.kind === 'obstacle' && terrain) {
        level = pire(level, 'attention');
    }

    const s = _ms(n?.startValidity), e = _ms(n?.endValidity);
    const { fromMs, toMs } = ctx;
    if (Number.isFinite(fromMs) && Number.isFinite(toMs)) {
        if ((e != null && e < fromMs) || (s != null && s > toMs)) {
            level = 'info';
            notes.push(s != null && s > toMs ? { key: 'starts_later', at: s } : { key: 'out_window' });
        } else if (n?.itemD && String(n.itemD).trim()) {
            const h = horairesQuotidiens(n.itemD);
            if (h === 'jour') {
                // SR-SS : actif du lever au coucher du soleil. Avec les heures de soleil du terrain de départ
                // (ctx.jours), on sait si l'activité croise le vol ; sans elles, un vol de nuit reste à vérifier.
                const a = Math.max(fromMs, s ?? fromMs), b = Math.min(toMs, e ?? toMs);
                const jours = Array.isArray(ctx.jours) && ctx.jours.length ? ctx.jours : null;
                if (jours) {
                    const actifs = jours.filter(([sr, ss]) => sr < b && ss > a);
                    if (!actifs.length) {
                        level = 'info';
                        notes.push({ key: 'sr_ss_off' });
                    } else if (!actifs.some(([sr, ss]) => sr <= a && ss >= b)) {
                        const coucher = actifs.find(([, ss]) => ss > a && ss < b);
                        notes.push(coucher ? { key: 'sr_ss_until', at: coucher[1] } : { key: 'sr_ss_from', at: actifs[0][0] });
                    }
                } else if (ctx.night === true) notes.push({ key: 'sr_ss_check' });
            } else if (h && !_horairesCroisent(h, Math.max(fromMs, s ?? fromMs), Math.min(toMs, e ?? toMs))) {
                level = 'info';
                notes.push({ key: 'out_hours' });
            } else if (!h && level !== 'info') notes.push({ key: 'check_hours' });
        }
    }

    const lowerFt = Number(n?.qLine?.lower) * 100;
    if (scope !== 'A' && Number.isFinite(ctx.cruiseAltFt) && Number.isFinite(lowerFt)
        && lowerFt >= ctx.cruiseAltFt + MARGE_ALTITUDE_FT) {
        level = 'info';
        notes.push({ key: 'above' });
    }

    if (ctx.night === false && KINDS_NUIT.has(base.kind) && (base.nuit || base.kind === 'lighting')) {
        level = 'info';
        notes.push({ key: 'night_only' });
    }

    const retenue = terrain ? ctx.runways?.[terrain] : null;
    if (KINDS_PISTE.has(base.kind) && retenue && base.pistes.length) {
        if (_memePiste(base.pistes, retenue)) notes.push({ key: 'retained_rwy', rwy: retenue });
        else if (level === 'critique') {
            // Une piste fermée reste critique même si ce n'est pas la piste sélectionnée (choix pilote 10/11) :
            // seules les limitations d'une autre piste (distances, restrictions) passent en « Attention ».
            if (!KINDS_FERMETURE.has(base.kind)) level = 'attention';
            notes.push({ key: 'other_rwy', rwy: retenue });
        }
    }

    return { id: String(n?.id ?? ''), ref: notamRef(n), icao, level, base: base.level, kind: base.kind,
        source: base.source, q: base.q, pistes: base.pistes, notes, start: s, end: e, notam: n };
}

// Liste dédoublonnée (un NOTAM peut figurer dans plusieurs groupes), triée par gravité puis par début.
// Si la piste retenue est elle-même fermée, le vol se fera sur une autre : ses NOTAM ne sont plus déclassés.
export function analyserNotams(notams, ctx = {}) {
    const vus = new Set();
    const uniques = [];
    for (const n of Array.isArray(notams) ? notams : []) {
        const id = String(n?.id ?? notamRef(n));
        if (vus.has(id)) continue;
        vus.add(id);
        uniques.push(n);
    }
    let out = uniques.map(n => analyserNotam(n, ctx));
    const pisteFermee = new Set(out.filter(a => (a.kind === 'rwy_closed' || a.kind === 'rwy_vfr_closed') && a.level === 'critique'
        && a.notes.some(nt => nt.key === 'retained_rwy')).map(a => a.icao));
    if (pisteFermee.size) {
        const runways = { ...(ctx.runways || {}) };
        for (const icao of pisteFermee) delete runways[icao];
        out = uniques.map(n => {
            const a = analyserNotam(n, { ...ctx, runways });
            if (pisteFermee.has(a.icao) && (a.kind === 'rwy_closed' || a.kind === 'rwy_vfr_closed')) {
                const avant = analyserNotam(n, ctx);
                if (avant.notes.some(nt => nt.key === 'retained_rwy')) return avant;
            }
            return a;
        });
    }
    return out.sort((a, b) => RANG[a.level] - RANG[b.level] || (a.start ?? 0) - (b.start ?? 0));
}

export function compterNiveaux(analyses) {
    const c = { critique: 0, attention: 0, info: 0 };
    for (const a of analyses || []) c[a.level]++;
    return c;
}

function _t(lang, key) {
    return I18N[lang]?.[key] ?? I18N.fr[key] ?? key;
}
const _fmtZ = (ms) => {
    const d = new Date(ms), p = (x) => String(x).padStart(2, '0');
    return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}Z`;
};
export function libelleNiveau(level, lang = 'fr') { return _t(lang, `nzLvl_${level}`); }
export function libelleSujet(a, lang = 'fr') {
    const pistes = KINDS_PISTE.has(a.kind) && a.pistes.length ? ` ${a.pistes.join('/')}` : '';
    return `${_t(lang, `nzKind_${a.kind}`)}${pistes}`;
}
export function libelleNotes(a, lang = 'fr') {
    // Piste du vent fermée : on le dit tel quel, avec la piste citée par le NOTAM (« piste 04/22 fermée »).
    const ferme = (nt) => nt.key === 'retained_rwy' && a.kind === 'rwy_closed';
    return a.notes.map(nt => _t(lang, `nzNote_${ferme(nt) ? 'retained_rwy_closed' : nt.key}`)
        .replace('{rwy}', (ferme(nt) && a.pistes?.length ? a.pistes.join('/') : nt.rwy) || '')
        .replace('{at}', nt.at ? _fmtZ(nt.at) : '')).join(' · ');
}

// Fenêtre analysée : départ à l'heure choisie sur le graphique TAF (sinon maintenant), durée du vol
// (1 h par défaut) plus une marge d'une heure pour un départ retardé ou l'attente.
export const MARGE_FENETRE_MIN = 60;
export const DUREE_DEFAUT_MIN = 60;
export function fenetreVol(nowMs, heureUtc = null, dureeMin = null) {
    let from = nowMs;
    if (Number.isFinite(heureUtc)) {
        const j = Math.floor(nowMs / 86400000) * 86400000;
        from = j + heureUtc * 3600000;
        if (from < nowMs - 3600000) from += 86400000;
    }
    const d = Number.isFinite(dureeMin) && dureeMin > 0 ? dureeMin : DUREE_DEFAUT_MIN;
    return { fromMs: from, toMs: from + (d + MARGE_FENETRE_MIN) * 60000 };
}

// Heure du vol (ms) : l'heure choisie sur le graphique TAF, sinon le départ prévu, sinon maintenant (R109).
// Partagée par le verdict, le vol local (nuit, réserve) et le dossier, pour qu'ils jugent tous le même instant.
export function heureReferenceVol(nowMs, parsed, heureTaf, departHeureUtc) {
    if (parsed && !parsed.isMetar && Number.isFinite(heureTaf) && Number.isFinite(parsed.startYear)) {
        return Date.UTC(parsed.startYear, parsed.startMonth - 1, parsed.startDay) + heureTaf * 3600000;
    }
    if (Number.isFinite(departHeureUtc)) return fenetreVol(nowMs, departHeureUtc).fromMs;
    return nowMs;
}
// Fenêtre de vol du plan : heure du champ « Départ » d'abord ; sinon l'heure choisie sur le graphique TAF,
// comptée en heures depuis minuit UTC du jour de début du TAF (elle peut dépasser 24) ; sinon maintenant.
export function fenetreVolCible(nowMs, departHeureUtc, parsed, heureTaf, dureeMin = null) {
    if (Number.isFinite(departHeureUtc)) return fenetreVol(nowMs, departHeureUtc, dureeMin);
    if (Number.isFinite(heureTaf) && parsed && !parsed.isMetar && Number.isFinite(parsed.startYear)) {
        const from = Date.UTC(parsed.startYear, parsed.startMonth - 1, parsed.startDay) + heureTaf * 3600000;
        const d = Number.isFinite(dureeMin) && dureeMin > 0 ? dureeMin : DUREE_DEFAUT_MIN;
        return { fromMs: from, toMs: from + (d + MARGE_FENETRE_MIN) * 60000 };
    }
    return fenetreVol(nowMs, null, dureeMin);
}
const _esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function _ligne(a, lang) {
    const notes = libelleNotes(a, lang);
    return `<li><button type="button" class="nz-goto" data-nid="${_esc(a.id)}" title="${_esc(_t(lang, 'nzGoTo'))}">`
        + `<span class="nz-badge nz-${a.level}">${_esc(libelleNiveau(a.level, lang))}</span>`
        + `<b class="nz-icao">${_esc(a.icao)}</b> ${_esc(libelleSujet(a, lang))} <span class="nz-ref">${_esc(a.ref)}</span>`
        + (notes ? `<span class="nz-notes">${_esc(notes)}</span>` : '')
        + `</button></li>`;
}
// Un NOTAM critique déclassé parce qu'il touche une autre piste que celle retenue au vent (piste fermée,
// distances réduites) reste en vue : la piste retenue n'est qu'une estimation, le vent peut tourner.
const _horsRepli = (a) => a.base === 'critique' && a.notes.some(nt => nt.key === 'other_rwy');
// Terrains du plan dans l'ordre où le vol les rencontre : départ, posés intermédiaires, arrivée, déroutement.
export function ordrePassage(ctx = {}) {
    const maj = (s) => String(s).toUpperCase();
    const div = ctx.diversion ? maj(ctx.diversion) : null;
    const etapes = (ctx.alternates || []).filter(Boolean).map(maj).filter(c => c !== div);
    return [...new Set([ctx.dep, ...etapes, ctx.dest, div].filter(Boolean).map(maj))];
}
// Tri stable : à terrain égal l'ordre de l'analyse (début de validité) est gardé ; les NOTAM hors terrain
// du plan (zones, FIR) viennent après.
function _parPassage(liste, ctx) {
    const ordre = ordrePassage(ctx);
    const rang = (a) => { const i = ordre.indexOf(String(a.icao || '').toUpperCase()); return i < 0 ? ordre.length : i; };
    return [...liste].sort((a, b) => rang(a) - rang(b));
}
// Bandeau en tête du dossier : critiques toujours visibles, points d'attention repliés au-delà de cinq.
// Dans chaque niveau, les points suivent l'ordre de passage du vol.
export function bandeauHtml(analyses, ctx = {}, lang = 'fr') {
    const c = compterNiveaux(analyses);
    const crit = _parPassage(analyses.filter(a => a.level === 'critique'), ctx);
    const attTous = _parPassage(analyses.filter(a => a.level === 'attention'), ctx);
    const attVus = attTous.filter(_horsRepli);
    const att = attTous.filter(a => !_horsRepli(a));
    const pireNiv = crit.length ? 'critique' : attTous.length ? 'attention' : 'info';
    const parts = [];
    if (Number.isFinite(ctx.fromMs)) parts.push(_t(lang, 'nzBannerWindow').replace('{from}', _fmtZ(ctx.fromMs)).replace('{to}', _fmtZ(ctx.toMs)));
    if (Number.isFinite(ctx.cruiseAltFt)) parts.push(_t(lang, 'nzBannerAlt').replace('{alt}', String(Math.round(ctx.cruiseAltFt))));
    if (ctx.night === true || ctx.night === false) parts.push(_t(lang, ctx.night ? 'nzBannerNight' : 'nzBannerDay'));
    const compte = [crit.length && `${crit.length} ${libelleNiveau('critique', lang)}`, attTous.length && `${attTous.length} ${libelleNiveau('attention', lang)}`].filter(Boolean).join(' · ');
    let html = `<section class="nz-banner nz-banner-${pireNiv}" aria-label="${_esc(_t(lang, 'nzBannerTitle'))}">`
        + `<div class="nz-banner-title">${_esc(_t(lang, 'nzBannerTitle'))}${compte ? ` — ${_esc(compte)}` : ''}</div>`
        + (parts.length ? `<p class="nz-banner-ctx">${_esc(parts.join(' · '))}</p>` : '');
    if (!crit.length && !attTous.length) html += `<p class="nz-banner-none">${_esc(_t(lang, 'nzBannerNone'))}</p>`;
    if (crit.length || attVus.length) html += `<ul class="nz-list">${[...crit, ...attVus].map(a => _ligne(a, lang)).join('')}</ul>`;
    if (att.length) {
        const liste = `<ul class="nz-list">${att.map(a => _ligne(a, lang)).join('')}</ul>`;
        html += att.length > 5 && (crit.length || attVus.length)
            ? `<details class="nz-more"><summary>${_esc(`${att.length} ${libelleNiveau('attention', lang)}`)}</summary>${liste}</details>`
            : liste;
    }
    html += `<p class="nz-banner-foot">${c.info ? `${_esc(_t(lang, 'nzBannerInfo').replace('{n}', String(c.info)))} · ` : ''}${_esc(_t(lang, 'nzDisclaimer'))}</p>`;
    return html + `</section>`;
}
