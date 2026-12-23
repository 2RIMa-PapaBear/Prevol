import { getActiveAircraft } from './aircraft-fleet.js';
import { distanceNm, initialBearingDeg, destinationPoint } from './geo.js';
import { idbOpen } from './idb.js';
import { escapeHtml } from './core.js';

const VDB_NAME = 'mt-gps-test', VDB_STORE = 'vols';
const VOLS_MAX = 50;
let _dbp = null;
function idb() {
    if (!_dbp) _dbp = idbOpen(VDB_NAME, 1, rq => rq.result.createObjectStore(VDB_STORE, { keyPath: 'id' }));
    return _dbp;
}
export function volDurMs(v) {
    return (v.pts.length ? v.pts[v.pts.length - 1].t : v.id) - v.id;
}
export const evenementsVols = new EventTarget();
const LS_EFFACES = 'sync-vols-effaces';
function _ls() { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } }
export function effacementsEnAttente() {
    try { return JSON.parse(_ls()?.getItem(LS_EFFACES)) || []; } catch { return []; }
}
export function oublierEffacements(ids) {
    const reste = effacementsEnAttente().filter(e => !ids.includes(e.id));
    try { reste.length ? _ls()?.setItem(LS_EFFACES, JSON.stringify(reste)) : _ls()?.removeItem(LS_EFFACES); } catch { }
}
function _noterEffacements(ids, purge) {
    const ls = _ls();
    if (!ls || !ls.getItem('sync-code') || !ids.length) return;
    const liste = effacementsEnAttente().filter(e => !ids.includes(e.id));
    for (const id of ids) liste.push({ id, purge });
    try { ls.setItem(LS_EFFACES, JSON.stringify(liste)); } catch { }
    evenementsVols.dispatchEvent(new Event('changement'));
}
// onEfface(n) : appelé quand les plus anciens vols, au-delà de VOLS_MAX, viennent d'être effacés (audit du 06/12/2026).
export async function volSave(vol, onChange, onEfface, { signaler = true } = {}) {
    try {
        const db = await idb();
        const tx = db.transaction(VDB_STORE, 'readwrite');
        const st = tx.objectStore(VDB_STORE);
        st.put(vol);
        const keys = await new Promise((res, rej) => {
            const rq = st.getAllKeys();
            rq.onsuccess = () => res(rq.result || []);
            rq.onerror = () => rej(rq.error);
        });
        const anciens = keys.sort((a, b) => b - a).slice(VOLS_MAX);
        for (const k of anciens) st.delete(k);
        await new Promise((res, rej) => {
            tx.oncomplete = () => res();
            tx.onerror = () => rej(tx.error);
            tx.onabort = () => rej(tx.error);
        });
        onChange?.();
        if (anciens.length) { _noterEffacements(anciens, true); onEfface?.(anciens.length); }
        if (signaler && vol.endedAt) evenementsVols.dispatchEvent(new Event('changement'));
        return true;
    } catch (e) { return false;  }
}
export async function volAll() {
    const db = await idb();
    const all = await new Promise((res, rej) => {
        const rq = db.transaction(VDB_STORE).objectStore(VDB_STORE).getAll();
        rq.onsuccess = () => res(rq.result || []);
        rq.onerror = () => rej(rq.error);
    });
    return all.sort((a, b) => b.id - a.id);
}

export async function volDel(id, onChange, { partout = false } = {}) {
    try {
        const db = await idb();
        await new Promise((res, rej) => {
            const tx = db.transaction(VDB_STORE, 'readwrite');
            tx.objectStore(VDB_STORE).delete(id);
            tx.oncomplete = () => res();
            tx.onerror = () => rej(tx.error);
            tx.onabort = () => rej(tx.error);
        });
        if (partout) _noterEffacements([id], false);
        onChange?.();
    } catch (e) {  }
}
const EXPORT_SPEED_MS = 1.0;
const EXPORT_DIST_M = 20;

function _distM(a, b) { return distanceNm(a[0], a[1], b[0], b[1]) * 1852; }

export function exportPts(pts) {
    const ACC_MAX_M = 100;
    const out = [];
    let ref = null;
    for (const p of pts) {
        if (p.acc != null && p.acc > ACC_MAX_M) continue;
        const moving = p.spd != null && p.spd >= EXPORT_SPEED_MS;
        const far = !ref || _distM(ref, [p.lat, p.lon]) >= EXPORT_DIST_M;
        if (moving || far) { out.push(p); ref = [p.lat, p.lon]; }
    }
    const last = pts[pts.length - 1];
    if (last && out[out.length - 1] !== last) out.push(last);
    return out;
}
export const DERIVE_MAX_MS = 10000;
export function bearingDeg(a, b) { return initialBearingDeg(a[0], a[1], b[0], b[1]); }
export function derivableDt(dtMs) {
    return Number.isFinite(dtMs) && dtMs > 0 && dtMs <= DERIVE_MAX_MS;
}
export function deriveKinematics(prev, cur) {
    const dtMs = prev ? cur.t - prev.t : null;
    if (!derivableDt(dtMs)) return null;
    return { spdMs: _distM(prev.ll, cur.ll) / (dtMs / 1000), hdg: bearingDeg(prev.ll, cur.ll) };
}
// Route et vitesse sol d'un fix : celles du GPS, sinon dérivées du fix précédent. Sans l'une ni l'autre,
// la route précédente reste valable tant que le fix précédent date de moins de DERIVE_MAX_MS.
// prec : { hdg, ok } du fix précédent. Rend { hdg, ok, spd } (spd en m/s, null si inconnue).
export function capEtVitesse(coords, kin, dtMs, prec = { hdg: 0, ok: false }) {
    let hdg = prec.hdg, ok = prec.ok;
    if (Number.isFinite(coords.heading)) { hdg = coords.heading; ok = true; }
    else if (kin) { hdg = kin.hdg; ok = true; }
    else if (dtMs == null || dtMs > DERIVE_MAX_MS) ok = false;
    const spd = Number.isFinite(coords.speed) ? coords.speed : (kin ? kin.spdMs : null);
    return { hdg, ok, spd };
}
// Chrono du temps de vol : décollage après CHRONO_FIXES fixes de suite au-dessus du seuil, chacun précis
// à CHRONO_ACC_MAX_M près ; atterrissage après CHRONO_STOP_MS sous le seuil, daté du premier fix lent.
export const CHRONO_FIXES = 3;
export const CHRONO_ACC_MAX_M = 50;
export const CHRONO_STOP_MS = 60000;
// Coupure du suivi (écran éteint, appli en arrière-plan) : plus de CHRONO_TROU_MS sans fix. Un décollage ou un
// atterrissage constaté seulement à la reprise n'a pas d'heure connue : evt.t vaut null, evt.entre = [début, fin]
// de la coupure, et rien n'est proposé sur le log (prompt 20).
export const CHRONO_TROU_MS = 120000;
// etat : { up, belowT, startT, lastT, trouDebut } ; fix : { t, spd (m/s), acc (m) } ; seuilMs : vitesse de décollage en m/s.
// Rend le nouvel état et evt : null, { type: 'decollage' | 'atterrissage', t } ou, après une coupure, { type, t: null, entre }.
export function suivreChrono(etat, fix, seuilMs) {
    let { up = 0, belowT = null, startT = null, lastT = null, trouDebut = null } = etat || {};
    const { t, spd, acc } = fix;
    let evt = null;
    if (Number.isFinite(lastT) && t - lastT > CHRONO_TROU_MS && trouDebut == null) trouDebut = lastT;
    const net = Number.isFinite(spd) && Number.isFinite(acc) && acc <= CHRONO_ACC_MAX_M;
    if (net && spd >= seuilMs) {
        up = Math.min(up + 1, CHRONO_FIXES);
        belowT = null;
        if (startT) trouDebut = null;
        else if (up >= CHRONO_FIXES) {
            startT = t;
            evt = trouDebut != null ? { type: 'decollage', t: null, entre: [trouDebut, t] } : { type: 'decollage', t };
            trouDebut = null;
        }
    } else {
        up = 0;
        if (startT && trouDebut != null) {
            // Ralenti avant la coupure : l'heure du premier fix lent reste la bonne. Sinon, heure inconnue.
            if (net) {
                evt = belowT != null ? { type: 'atterrissage', t: belowT } : { type: 'atterrissage', t: null, entre: [trouDebut, t] };
                startT = null; belowT = null; trouDebut = null;
            }
        } else if (startT) {
            // Seul un fix précis et lent ouvre l'attente de l'atterrissage ; un fix rapide, même imprécis,
            // l'annule ; un fix sans vitesse ou lent mais imprécis ne prouve rien (ni posé, ni en vol).
            if (Number.isFinite(spd) && spd >= seuilMs) belowT = null;
            else if (belowT == null) { if (net) belowT = t; }
            else if (t - belowT >= CHRONO_STOP_MS) {
                evt = { type: 'atterrissage', t: belowT };
                startT = null; belowT = null;
            }
        } else if (net) trouDebut = null;
    }
    return { up, belowT, startT, lastT: t, trouDebut, evt };
}
export function destPointM(ll, hdgDeg, distM) {
    const p = destinationPoint(ll[0], ll[1], hdgDeg, distM / 1852);
    return [p.lat, ((p.lon + 540) % 360) - 180];
}
export function flightVectorGeom(ll, hdgDeg, spdMs, maxMin = 5, stepMin = 1) {
    if (!Number.isFinite(spdMs) || spdMs <= 0) return null;
    const totalM = spdMs * maxMin * 60;
    const halfM = totalM * 0.015;
    const ticks = [];
    for (let m = stepMin; m <= maxMin; m += stepMin) {
        const c = destPointM(ll, hdgDeg, spdMs * m * 60);
        const h = (m === maxMin ? 2 : 1) * halfM;
        ticks.push([destPointM(c, hdgDeg + 90, h), destPointM(c, hdgDeg - 90, h)]);
    }
    return { axis: [ll, destPointM(ll, hdgDeg, totalM)], ticks };
}
function varioMs(pts) {
    return pts.map((_p, i) => {
        let sum = 0, n = 0;
        for (let j = Math.max(1, i - 2); j <= Math.min(pts.length - 1, i + 2); j++) {
            const a = pts[j - 1], b = pts[j];
            if (a.alt != null && b.alt != null && b.t > a.t) { sum += (b.alt - a.alt) / ((b.t - a.t) / 1000); n++; }
        }
        return n ? sum / n : null;
    });
}
const f1 = (x) => (Math.abs(x) < 0.05 ? '0.0' : x.toFixed(1));

export function volName(v) {
    const d = new Date(v.id);
    const p = n => String(n).padStart(2, '0');
    return `vol-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
export function dureeLisible(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return '—';
    const m = Math.floor(ms / 60000), h = Math.floor(m / 60);
    return h ? `${h}h${String(m % 60).padStart(2, '0')}` : `${m} min`;
}
export function ligneVolHtml(v, t, actif = false) {
    const d = new Date(v.id);
    const p = n => String(n).padStart(2, '0');
    const date = `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
    const lastT = v.pts.length ? v.pts[v.pts.length - 1].t : v.id;
    const duree = v.flightStartT
        ? `${t.dureeVol} ${dureeLisible(lastT - v.flightStartT)}`
        : `${t.dureeSuivi} ${dureeLisible(lastT - v.id)}`;
    return `<div class="gps-vol-row" data-id="${escapeHtml(v.id)}">
            <div class="gps-vol-date"><b>${date}</b><div class="gps-vol-meta">${duree} · ${v.pts.length} pts</div></div>
            <button class="gps-vol-btn${actif ? ' active' : ''}" data-x="see" title="${t.volTrace}">Trace</button>
            <button class="gps-vol-btn" data-x="gpx">GPX</button>
            <button class="gps-vol-btn" data-x="kml">KML</button>
            <button class="gps-vol-btn" data-x="csv" title="${t.volCsvTitle || 'CSV G1000'}">CSV</button>
            <button class="gps-vol-del" data-x="del" title="${t.volSuppr}"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
        </div>`;
}
function aircraftMention() {
    const ac = getActiveAircraft();
    const parts = [];
    if (ac?.type) parts.push(ac.type);
    if (ac?.registration) parts.push(ac.registration);
    return { avion: parts.join(' · '), reg: ac?.registration || '', type: ac?.type || '' };
}

export function toGpx(v, routePts) {
    const vpts = exportPts(v.pts);
    const vs = varioMs(vpts);
    const pts = vpts.map((p, i) => {
        let s = `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">`;
        if (p.alt != null) s += `<ele>${p.alt.toFixed(1)}</ele>`;
        s += `<time>${new Date(p.t).toISOString()}</time>`;
        if (p.spd != null) s += `<speed>${p.spd.toFixed(1)}</speed>`;
        if (p.hdg != null) s += `<course>${p.hdg.toFixed(1)}</course>`;
        const ext = [];
        if (p.acc != null) ext.push(`<mfr:accuracy>${p.acc.toFixed(0)}</mfr:accuracy>`);
        if (vs[i] != null) ext.push(`<mfr:vs>${f1(vs[i])}</mfr:vs>`);
        if (ext.length) s += `<extensions>${ext.join('')}</extensions>`;
        return s + `</trkpt>`;
    }).join('\n');
    const { avion, reg } = aircraftMention();
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const desc = avion ? `\n    <desc>${esc(avion)}</desc>` : '';
    const meta = avion ? `\n  <metadata><name>${esc(avion)}</name></metadata>` : '';
    const nom = reg ? `${reg} · ${volName(v)}` : volName(v);
    const wpts = (routePts && routePts.length >= 2)
        ? '\n' + routePts.map(p => `  <wpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><name>${esc(p.name)}</name></wpt>`).join('\n')
        : '';
    return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="meteo VFR - suivi GPS" xmlns="http://www.topografix.com/GPX/1/1" xmlns:mfr="https://prevol.app/gpx">${meta}${wpts}
  <trk>${desc}
    <name>${esc(nom)}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}

export function toKml(v, routePts, routeLabel) {
    const vpts = exportPts(v.pts);
    const vs = varioMs(vpts);
    const pairs = vpts.map(p =>
        `        <when>${new Date(p.t).toISOString()}</when>\n        <gx:coord>${p.lon.toFixed(6)} ${p.lat.toFixed(6)} ${p.alt != null ? p.alt.toFixed(1) : 0}</gx:coord>`).join('\n');
    const arrays = [];
    if (vpts.some(p => p.spd != null)) arrays.push({ n: 'speed', vals: vpts.map(p => p.spd != null ? p.spd.toFixed(1) : '') });
    if (vs.some(x => x != null)) arrays.push({ n: 'vs', vals: vs.map(x => x != null ? f1(x) : '') });
    const data = arrays.length ? `\n        <ExtendedData>
${arrays.map(a => `          <gx:SimpleArrayData name="${a.n}">
${a.vals.map(x => `            <gx:value>${x}</gx:value>`).join('\n')}
          </gx:SimpleArrayData>`).join('\n')}
        </ExtendedData>` : '';
    const escK = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const route = (routePts && routePts.length >= 2)
        ? `\n    <Placemark>
      <name>${escK(`${routePts[0].name}-${routePts[routePts.length - 1].name}${routeLabel ? ' ' + routeLabel : ''}`)}</name>
      <Style><LineStyle><color>fff8bd38</color><width>3</width></LineStyle></Style>
      <LineString><coordinates>${routePts.map(p => `${p.lon.toFixed(6)},${p.lat.toFixed(6)},0`).join(' ')}</coordinates></LineString>
    </Placemark>`
        : '';
    const { avion, reg } = aircraftMention();
    // Hauteur GPS au-dessus de l'ellipsoïde WGS84, pas l'altitude : en France, environ 45 à 55 m (150 à 180 ft)
    // de plus que l'altitude au-dessus du niveau de la mer (audit du 06/12/2026).
    const noteAlt = 'Altitudes : hauteur GPS au-dessus de l\u2019ellipsoïde WGS84, environ 150 à 180 ft au-dessus de l\u2019altitude réelle en France.';
    const desc = `\n    <description>${escK(avion ? `${avion} · ${noteAlt}` : noteAlt)}</description>`;
    const nom = reg ? `${reg} · ${volName(v)}` : volName(v);
    return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
  <Document>
    <name>${escK(nom)}</name>${desc}
    <Placemark>
      <name>${escK(nom)}</name>
      <Style><LineStyle><color>ffef46d9</color><width>3</width></LineStyle></Style>
      <gx:Track>
        <altitudeMode>absolute</altitudeMode>${data}
${pairs}
      </gx:Track>
    </Placemark>${route}
  </Document>
</kml>
`;
}
const G1000_UNITS = '#yyy-mm-dd, hh:mm:ss,   hh:mm,  ident,      degrees,      degrees, ft Baro,  inch,  ft msl, deg C,     kt,     kt,     fpm,    deg,    deg,      G,      G,   deg,   deg, volts, volts,  amps,  amps,   gals,   gals,      gph,   deg F,     psi,     Hg,    rpm,   deg F,   deg F,   deg F,   deg F,   deg F,   deg F,   deg F,   deg F,   deg F,   deg F,   deg F,   deg F,   deg F,  ft wgs,  kt, enum,    deg,    MHz,    MHz,     MHz,     MHz,    fsd,    fsd,     kt,   deg,     nm,    deg,    deg,   bool,  enum,   enum,   deg,   deg,   fpm,   enum,   mt,    mt,     mt,     mt,     mt';
const G1000_HDR = '  Lcl Date, Lcl Time, UTCOfst, AtvWpt,     Latitude,    Longitude,    AltB, BaroA,  AltMSL,   OAT,    IAS, GndSpd,    VSpd,  Pitch,   Roll,  LatAc, NormAc,   HDG,   TRK, volt1, volt2,  amp1,  amp2,  FQtyL,  FQtyR, E1 FFlow, E1 OilT, E1 OilP, E1 MAP, E1 RPM, E1 CHT1, E1 CHT2, E1 CHT3, E1 CHT4, E1 CHT5, E1 CHT6, E1 EGT1, E1 EGT2, E1 EGT3, E1 EGT4, E1 EGT5, E1 EGT6, E1 TIT1,  AltGPS, TAS, HSIS,    CRS,   NAV1,   NAV2,    COM1,    COM2,   HCDI,   VCDI, WndSpd, WndDr, WptDst, WptBrg, MagVar, AfcsOn, RollM, PitchM, RollC, PichC, VSpdG, GPSfix,  HAL,   VAL, HPLwas, HPLfd, VPLwas';

export function toG1000Csv(v) {
    const { type, reg } = aircraftMention();
    const sysId = reg ? [...reg.replace(/[^A-Z0-9]/gi, '')].map(c => String(c.charCodeAt(0))).join('').slice(0, 9) : '';
    const escQ = (s) => String(s).replace(/"/g, '""');
    const prologue = `#airframe_info, log_version="1.00", airframe_name="${escQ(type)}", unit_software_part_number="", unit_software_version="", system_software_part_number="", system_id="${sysId}", mode=NORMAL, `;
    const cols = G1000_HDR.split(',').map(s => s.trim());
    const idx = {}; cols.forEach((c, i) => idx[c] = i);
    const vpts = v.pts;
    const vs = varioMs(vpts);
    const rows = [prologue, G1000_UNITS, G1000_HDR];
    vpts.forEach((p, i) => {
        const r = new Array(cols.length).fill('');
        const d = new Date(p.t);
        const p2 = n => String(n).padStart(2, '0');
        r[idx['Lcl Date']] = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
        r[idx['Lcl Time']] = p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
        const ofs = -d.getTimezoneOffset(), sgn = ofs >= 0 ? '+' : '-', a = Math.abs(ofs);
        r[idx['UTCOfst']] = ' ' + sgn + p2(Math.floor(a / 60)) + ':' + p2(a % 60);
        r[idx['Latitude']] = p.lat.toFixed(7);
        r[idx['Longitude']] = p.lon.toFixed(7);
        if (p.alt != null) {
            r[idx['AltMSL']] = (p.alt * 3.28084).toFixed(1);
            r[idx['AltGPS']] = (p.alt * 3.28084).toFixed(1);
        }
        if (p.spd != null) r[idx['GndSpd']] = (p.spd * 1.94384).toFixed(2);
        if (vs[i] != null) {
            r[idx['VSpd']] = (vs[i] * 196.85).toFixed(2);
            r[idx['VSpdG']] = (vs[i] * 196.85).toFixed(2);
        }
        if (p.hdg != null) r[idx['TRK']] = p.hdg.toFixed(1);
        r[idx['HSIS']] = 'GPS';
        r[idx['GPSfix']] = '3D';
        if (p.acc != null) r[idx['HAL']] = String(Math.round(p.acc));
        rows.push(r.join(', '));
    });
    return rows.join('\n') + '\n';
}
