#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { remarquesAltitude, altitudeMaxRemarque, frequencesCentresMilitaires, frequenceGestionnaire } from './lib/remarques-altitude.mjs';
import { limitesFir } from '../js/fir-limites.js';
import { extraireSurvols } from './lib/survol-reglemente.mjs';
import { extraireFeux } from './lib/feux-sol.mjs';
import { corrigerSeuils } from './lib/corrections-seuils.mjs';
import { pointDeZone, anneauDuPoint } from './lib/zones-point.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=').map(decodeURIComponent)));
if (!args.xml) { console.error('Usage : node scripts/fetch-sia-airac.mjs --xml=<XML_SIA_date.xml> [--eaip=<dossier html/eAIP>]'); process.exit(1); }

const xml = fs.readFileSync(args.xml, 'latin1');
const aixmPath = args.aixm || args.xml.replace(/XML_SIA_([\d-]+)\.xml/, 'AIXM4.5_all_FR_OM_$1.xml');
const aixmRaw = fs.existsSync(aixmPath) ? fs.readFileSync(aixmPath, 'latin1') : null;
const effDate = (xml.match(/effDate="(\d{4}-\d{2}-\d{2})"/) || [])[1] || 'inconnue';
console.log(`Export SIA du ${effDate} (${(xml.length / 1e6).toFixed(1)} Mo)`);
const each = (tag, cb) => {
    let m;
    const r = new RegExp(`<${tag} ([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g');
    while ((m = r.exec(xml))) cb(m[1] || '', m[2] || '');
};
const attr = (s, name) => (s.match(new RegExp(`${name}="([^"]*)"`)) || [])[1] || '';
const txt = (body, tag) => (body.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [])[1]?.trim() ?? null;
const espaces = new Map();
each('Espace', (attrs) => {
    espaces.set(attr(attrs, 'lk'), { type: '', nom: '', parties: [] });
});
each('Espace', (attrs, body) => {
    const e = espaces.get(attr(attrs, 'lk'));
    if (!e) return;
    e.type = txt(body, 'TypeEspace') || e.type;
    e.nom = txt(body, 'Nom') || e.nom;
});
const _geomCoherent = (anchors, gpts) => {
    if (anchors.length < 3 || gpts.length < anchors.length) return false;
    let gp = gpts;
    if (gp.length > 1 && Math.abs(gp[0][0] - gp[gp.length - 1][0]) < 1e-4
        && Math.abs(gp[0][1] - gp[gp.length - 1][1]) < 1e-4) gp = gp.slice(0, -1);
    const idx = [];
    for (const [alon, alat] of anchors) {
        const j = gp.findIndex(([glon, glat]) => Math.abs(glat - alat) < 1e-4 && Math.abs(glon - alon) < 1e-4);
        if (j < 0) return false;
        idx.push(j);
    }
    const s = (idx[0] === idx[idx.length - 1]) ? idx.slice(0, -1) : idx;
    if (s.length < 2 || new Set(s).size !== s.length) return false;
    for (const dir of [1, -1]) {
        let wraps = 0;
        for (let i = 0; i < s.length; i++) {
            const a = s[i], b = s[(i + 1) % s.length];
            if (dir === 1 && b < a) wraps++;
            if (dir === -1 && b > a) wraps++;
        }
        if (wraps <= 1) return true;
    }
    return false;
};
each('Partie', (attrs, body) => {
    const elLk = attr((body.match(/<Espace [^>]*>/) || [''])[0], 'lk') || attr(attrs, 'lk').replace(/\[[^\]]*\]$/, '');
    const esp = espaces.get(elLk);
    if (!esp) return;
    const lignes = (txt(body, 'Contour') || '').split('\n').map(l => l.trim()).filter(Boolean);
    const anchors = lignes
        .map(l => (l.split(',')[2] || '').split(' ').map(Number))
        .filter(c => c.length === 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]))
        .map(([lat, lon]) => [Math.round(lon * 1e4) / 1e4, Math.round(lat * 1e4) / 1e4]);
    const geom = ((txt(body, 'Geometrie') || '').split('\n').map(l => l.trim()).filter(Boolean)
        .map(l => l.split(',').map(Number))
        .filter(c => c.length === 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]))
        .map(([lat, lon]) => [Math.round(lon * 1e4) / 1e4, Math.round(lat * 1e4) / 1e4]));
    let ring = _geomCoherent(anchors, geom) ? geom : anchors;
    if (ring.length < 3 && geom.length >= 3
        && Math.abs(geom[0][0] - geom[geom.length - 1][0]) < 1e-4
        && Math.abs(geom[0][1] - geom[geom.length - 1][1]) < 1e-4) ring = geom;
    const nom = txt(body, 'NomPartie') || '';
    const point = ring.length < 3 ? pointDeZone(esp.type, txt(body, 'Contour'), geom) : null;
    if (ring.length >= 3) esp.parties.push({ nom, ring });
    else if (point) esp.parties.push({ nom, ring: anneauDuPoint(point) });
    else if (body && /^[PRD]$/.test(esp.type)) console.warn(`  zone ${esp.type} ${esp.nom} ${nom} sans contour ni point : non importée`);
});
console.log(`  espaces: ${espaces.size}, parties avec contour: ${[...espaces.values()].reduce((a, e) => a + e.parties.length, 0)}`);

const toFt = (val, unit) => {
    if (val == null) return null;
    const v = parseFloat(String(val).replace(',', '.'));
    if (!Number.isFinite(v)) return null;
    if (/^FL/i.test(unit)) return v * 100;
    if (/^ft/i.test(unit)) return v;
    if (/^m$/i.test(unit)) return Math.round(v * 3.28084);
    if (/^SFC/i.test(unit)) return 0;
    return v;
};

const TYPE_NUM = {
    CTR: 4, TMA: 5, CTA: 34, SIV: 33, ATZ: 6,
    P: 3, R: 15, D: 2,
    Pje: 1,
    Vol: 14, TrPla: 14, TrPVL: 14, TrVL: 14,
    TMZ: 11, RMZ: 12, 'RMZ-TMZ': 11,
    LTA: 37,
};
// Légende SCAN OACI 2026 : seules les LTA de classe E au-dessus des Alpes et des Pyrénées sont représentées.
const LTA_RETENUE = /^\d+\s+(Alpes|Pyrenees)\b/i;
const TYPES_RPD = new Set([2, 3, 15]);
const CENTRES_MILITAIRES = frequencesCentresMilitaires(xml);
const rqAltitude = (remarque) => {
    const rq = remarquesAltitude(remarque);
    const amx = altitudeMaxRemarque(rq);
    const gf = frequenceGestionnaire(remarque, CENTRES_MILITAIRES);
    return { ...(rq.length ? { rq } : {}), ...(amx ? { amx } : {}), ...(gf ? { gf } : {}) };
};
const zonesOut = [];
each('Volume', (attrs, body) => {
    const partieLk = attr((body.match(/<Partie [^>]*\/>/) || body.match(/<Partie [^>]*>/) || [''])[0], 'lk');
    const espLk = partieLk.replace(/\[[^\]]*\]$/, '');
    const esp = espaces.get(espLk);
    if (!esp || !esp.parties.length) return;
    const ty = TYPE_NUM[esp.type];
    if (!ty) return;

    const loFt = toFt(txt(body, 'Plancher'), txt(body, 'PlancherRefUnite')) ?? 0;
    const upFt = toFt(txt(body, 'Plafond'), txt(body, 'PlafondRefUnite'));
    if (upFt == null || upFt <= 0) return;
    const compactLimit = (val, unit, ft) => {
        if (/^FL/i.test(unit) && Number.isFinite(parseFloat(String(val).replace(',', '.'))))
            return [parseFloat(String(val).replace(',', '.')), 6];
        if (/ASFC/i.test(unit)) return [ft, 1, 1];
        return [ft, 1];
    };

    const partie = esp.parties.find(p => p.nom && partieLk.endsWith(`[${p.nom}]`)) || esp.parties[0];
    if (ty === 37 && !(LTA_RETENUE.test(partie.nom) && (txt(body, 'Classe') || '').toUpperCase() === 'E')) return;
    const act = (txt(body, 'Activite') || '');
    const freqMatch = act.match(/(\d{3}\.\d{2,3})/);
    const whoMatch = act.split('#')[1]?.replace(/\d{3}\.\d{2,3}/, '').trim() || '';
    const actTxt = freqMatch ? '' : act.split('#')[0].replace(/[.\\]+$/, '').trim().slice(0, 60);

    zonesOut.push({
        i: attr(attrs, 'pk'),
        n: `${esp.type} ${esp.nom}${partie.nom && partie.nom !== '.' ? ' ' + partie.nom.replace(/\bpartie\b\s*/gi, '').trim() : ''}`,
        ty,
        lo: compactLimit(txt(body, 'Plancher'), txt(body, 'PlancherRefUnite') || '', loFt) || [loFt, 1],
        up: compactLimit(txt(body, 'Plafond'), txt(body, 'PlafondRefUnite') || '', upFt) || [upFt, 1],
        f: freqMatch ? [{ value: freqMatch[1], name: whoMatch.toUpperCase() }] : null,
        act: actTxt || null,
        hor: txt(body, 'HorCode') || '',
        cl: (txt(body, 'Classe') || '').toUpperCase(),
        horTxt: txt(body, 'HorTxt') || '',
        ...(/RTBA/i.test(txt(body, 'Rtba') || '') ? { rt: 1 } : {}),
        // Limite double (« le plus haut des deux ») : seconde valeur sans unité, en ft ASFC (remarque de la TMA SAINT-YAN 1.4).
        ...(Number.isFinite(parseFloat(txt(body, 'Plancher2'))) ? { lo2: parseFloat(txt(body, 'Plancher2')) } : {}),
        ...(Number.isFinite(parseFloat(txt(body, 'Plafond2'))) ? { up2: parseFloat(txt(body, 'Plafond2')) } : {}),
        ...(TYPES_RPD.has(ty) ? rqAltitude(txt(body, 'Remarque')) : {}),
        g: { t: 1, c: [partie.ring] },
    });
});
fs.writeFileSync(path.join(ROOT, 'data', 'sia-airspaces.json'), JSON.stringify({
    generatedAt: new Date().toISOString(), airac: effDate, count: zonesOut.length, items: zonesOut,
}));
const firs = [...espaces.entries()].filter(([lk, e]) => e.type === 'FIR' && lk.startsWith('[LF]'))
    .flatMap(([, e]) => e.parties.map((p) => ({ nom: e.nom, ring: p.ring })));
const firLignes = limitesFir(firs);
fs.writeFileSync(path.join(ROOT, 'data', 'fir-limites.json'), JSON.stringify({ airac: effDate, lignes: firLignes }));
console.log(`FIR : ${firs.length} → ${firLignes.length} limites → data/fir-limites.json`);
const survols = extraireSurvols(xml);
fs.writeFileSync(path.join(ROOT, 'data', 'survol-reglemente.json'), JSON.stringify({ airac: effDate, ...survols }));
console.log(`survol réglementé : ${survols.prn.length} parcs et réserves, ${survols.sur.length} installations → data/survol-reglemente.json`);
try {
    const { majReserves } = await import('./fetch-reserves-naturelles.mjs');
    await majReserves();
} catch (e) {
    console.error(`RÉSERVES NATURELLES NON MISES À JOUR (${e.message}) : relancer node scripts/fetch-reserves-naturelles.mjs`);
    process.exitCode = 1;
}
const { feux } = extraireFeux(xml);
fs.writeFileSync(path.join(ROOT, 'data', 'feux-sol.json'), JSON.stringify({ airac: effDate, feux }));
console.log(`feux aéronautiques au sol hors AD : ${feux.length} → data/feux-sol.json`);
const withFreq = zonesOut.filter(z => z.f).length;
console.log(`espaces : ${zonesOut.length} zones officielles (${withFreq} avec fréquence) → data/sia-airspaces.json`);
const services = new Map();
const rawAaAfis = [];
each('Frequence', (attrs, body) => {
    const m = attr(attrs, 'lk').match(/\[([A-Z]{2})\]\[(FIS|TWR|APP|GND|DEL|ATIS|AFIS|A\/A) ([^\]]+)\]\[(\d{3}\.\d{2,3})\]/);
    if (!m) return;
    const key = `${m[2]} ${m[3]}`;
    const entry = {
        freq: m[4], ad: m[1], hor: txt(body, 'HorCode') || '', rem: (txt(body, 'Remarque') || '').trim(),
    };
    (services.get(key) ?? services.set(key, []).get(key)).push(entry);
    if (m[2] === 'AFIS' || m[2] === 'A/A') {
        // Le lien commence par le territoire : « [NT][TP][AFIS MAUPITI Information][118.300] » est NTTP (Polynésie),
        // pas LFTP. Sans lui, une fréquence d'outre-mer était attribuée au terrain de métropole de mêmes lettres.
        const terr = (attr(attrs, 'lk').match(/^\[([A-Z]{2})\]\[[A-Z0-9]{2}\]\[/) || [])[1] || null;
        rawAaAfis.push({ terr, ad: m[1], type: m[2], name: m[3].replace(/\s*\.+\s*$/, '').trim(), ...entry });
    }
});
fs.writeFileSync(path.join(ROOT, 'data', 'freq-services-sia.json'), JSON.stringify({
    generatedAt: new Date().toISOString(), airac: effDate, services: Object.fromEntries(services),
}));
console.log(`fréquences organismes : ${services.size} services → data/freq-services-sia.json`);
const { parseSiaNavaids, parseSiaVrps, parseAixmNavaidNames, mergeIntoRadioPoints, applySiaVrps, verifySiaLayer }
    = await import(pathToFileURL(path.join(ROOT, 'scripts', 'lib', 'sia-navaids.mjs')).href);
const aixmNames = parseAixmNavaidNames(aixmRaw || '');
const siaNav = parseSiaNavaids(xml);
const siaVrps = parseSiaVrps(xml);
const siaLayerSnapshot = {
    generatedAt: new Date().toISOString(),
    airac: siaNav.effDate,
    navaids: siaNav.navaids,
    tacans: siaNav.tacans || [],
    vrps: siaVrps,
};
fs.writeFileSync(path.join(ROOT, 'data', 'sia-radio-layer.json'), JSON.stringify(siaLayerSnapshot));
const rpPath = path.join(ROOT, 'data', 'radio-points.json');
const rp = JSON.parse(fs.readFileSync(rpPath, 'utf8'));
const st = mergeIntoRadioPoints(rp, siaNav, { effDate: siaNav.effDate, aixmNames });
applySiaVrps(rp, siaVrps, { effDate: siaNav.effDate });
const integrite = verifySiaLayer(rp, siaLayerSnapshot);
if (integrite) {
    console.error('INTÉGRITÉ SIA REFUSÉE : ' + integrite + ' — radio-points.json NON modifié.');
    process.exit(1);
}
fs.writeFileSync(rpPath, JSON.stringify(rp));
const navNamed = siaNav.navaids.filter(n => n.n || aixmNames[n.ident]).length;
const navFreqCount = siaNav.navaids.filter(n => n.f != null).length;
console.log(`radio-points.json : ${rp.navaids.length} navaids (dont ${st.total} officiels SIA, `
    + `${navFreqCount} avec fréquence officielle RadioNav, ${navNamed} avec nom (RadioNav+AIXM) ; ${st.matched} rapprochés, ${st.added} ajoutés) `
    + `+ ${siaVrps.length} VRP officiels — base data/sia-radio-layer.json (AIRAC ${siaNav.effDate})`);
const adFrLines = (t) => {
    if (!t) return null;
    const fr = t.split('\\\\')[0];
    const lines = fr.split('#').map(s => s.trim()).filter(Boolean);
    if (!lines.length || (lines.length === 1 && /^NEANT$/i.test(lines[0]))) return null;
    return lines;
};
const airfields = [];
const adLkToIcao = new Map();
each('Ad', (attrs, body) => {
    if (!/^\[LF\]/.test(attr(attrs, 'lk'))) return;
    const code = 'LF' + (txt(body, 'AdCode') || '');
    if (!/^[A-Z][A-Z0-9]{3}$/.test(code)) return;
    adLkToIcao.set(attr(attrs, 'lk'), code);
    const lat = parseFloat(txt(body, 'ArpLat')), lon = parseFloat(txt(body, 'ArpLong'));
    const elev = parseInt(txt(body, 'AdRefAltFt') || '', 10);
    const magVar = parseFloat(String(txt(body, 'AdMagVar') || '').replace(',', '.'));
    airfields.push({
        code, nom: txt(body, 'AdNomComplet') || code, carto: txt(body, 'AdNomCarto') || '',
        lat: Number.isFinite(lat) ? lat : null, lon: Number.isFinite(lon) ? lon : null,
        statut: txt(body, 'AdStatut') || '', vfr: txt(body, 'TfcVfr') === 'oui', ifr: txt(body, 'TfcIfr') === 'oui',
        prive: txt(body, 'TfcPrive') === 'oui',
        elevFt: Number.isFinite(elev) ? elev : null,
        magVar: Number.isFinite(magVar) ? magVar : null, magVarYear: txt(body, 'MagVarDate') || null,
        horAtsCode: txt(body, 'HorAtsCode') || null,
        horAts: adFrLines(txt(body, 'HorAtsTxt')),
        horAvt: adFrLines(txt(body, 'HorAvtTxt')),
        tel: txt(body, 'AdTel') || null,
    });
});
fs.writeFileSync(path.join(ROOT, 'data', 'sia-airfields.json'), JSON.stringify({
    generatedAt: new Date().toISOString(), airac: effDate, count: airfields.length, items: airfields,
}));
console.log(`terrains France : ${airfields.length} → data/sia-airfields.json`);
{
    const byAirport = {};
    for (const e of rawAaAfis) {
        const icao = e.terr ? adLkToIcao.get(`[${e.terr}][${e.ad}]`) : null;
        if (!icao) continue;
        const list = byAirport[icao] ??= [];
        if (!list.some(x => x.type === e.type && x.value === e.freq)) {
            list.push({ type: e.type, name: e.name, value: e.freq, hor: e.hor || '' });
        }
    }
    for (const list of Object.values(byAirport)) list.sort((a, b) => (a.type === 'AFIS' ? -1 : 1) - (b.type === 'AFIS' ? -1 : 1));
    fs.writeFileSync(path.join(ROOT, 'data', 'freq-aa-sia.json'), JSON.stringify({
        generatedAt: new Date().toISOString(), airac: effDate,
        count: Object.values(byAirport).reduce((a, v) => a + v.length, 0), airports: byAirport,
    }));
    console.log(`fréquences AFIS/A-A par terrain : ${Object.values(byAirport).reduce((a, v) => a + v.length, 0)} fréq / ${Object.keys(byAirport).length} terrains → data/freq-aa-sia.json`);
}
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const runways = {};
{
    const s = xml.indexOf('<RwyS>'); const e = xml.indexOf('</RwyS>', s);
    const seg = s >= 0 && e > s ? xml.slice(s, e) : '';
    const blocks = seg.match(/<Rwy pk="[^"]*" lk="(\[LF\]\[..\])\[[^\]]*\]">[\s\S]*?(?=<Rwy pk=|<\/RwyS>|$)/g) || [];
    for (const b of blocks) {
        const lk = (b.match(/lk="(\[LF\]\[..\])/) || [])[1];
        const icao = adLkToIcao.get(lk);
        if (!icao) continue;
        const t = (tag) => txt(b, tag);
        const pair = t('Rwy') || '';
        const [n1, n2] = pair.split('/');
        const thr = (i) => {
            const lat = num(t(`LatThr${i}`)), lon = num(t(`LongThr${i}`));
            if (lat == null || lon == null) return null;
            const dLat = num(t(`LatDThr${i}`)), dLon = num(t(`LongDThr${i}`));
            return {
                id: i === 1 ? n1 : n2, lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6,
                altFt: num(t(`AltFtThr${i}`)),
                d: (dLat != null && dLon != null) ? { lat: Math.round(dLat * 1e6) / 1e6, lon: Math.round(dLon * 1e6) / 1e6, altFt: num(t(`AltFtDThr${i}`)) } : null,
            };
        };
        const r = {
            d: pair,
            len: num(t('Longueur')), wid: num(t('Largeur')),
            surf: t('Revetement') || '',
            main: t('Principale') === 'oui',
            brg: num(t('OrientationGeo')),
            t1: thr(1), t2: thr(2),
        };
        if (!r.d || r.len == null) continue;
        (runways[icao] ??= []).push(r);
    }
}
{
    const { ldaFromSiaXml, declaredFromEaipHtml, mergeDeclared } = await import('./fetch-declared-distances.mjs');
    const eaipDir = args.eaip || null;
    const eaip = {};
    if (eaipDir && fs.existsSync(eaipDir)) {
        for (const f of fs.readdirSync(eaipDir)) {
            const m = f.match(/^FR-AD-2\.(LF[A-Z]{2})-fr-FR\.html$/);
            if (m) eaip[m[1]] = declaredFromEaipHtml(fs.readFileSync(path.join(eaipDir, f), 'utf8'));
        }
    }
    mergeDeclared(runways, ldaFromSiaXml(xml), eaip);
}
const seuils = corrigerSeuils(runways);
if (seuils.corriges.length) console.log(`seuils SIA faux, corrigés : ${seuils.corriges.join(', ')}`);
if (seuils.perimes.length) console.log(`seuils modifiés par le SIA, correction à retirer de lib/corrections-seuils.mjs : ${seuils.perimes.join(', ')}`);
fs.writeFileSync(path.join(ROOT, 'data', 'sia-runways.json'), JSON.stringify({
    generatedAt: new Date().toISOString(), airac: effDate,
    count: Object.values(runways).reduce((a, v) => a + v.length, 0), items: runways,
}));
console.log(`pistes officielles : ${Object.values(runways).reduce((a, v) => a + v.length, 0)} pistes / ${Object.keys(runways).length} terrains → data/sia-runways.json`);

// Sites de parachutage, zones de voltige, ballons captifs et aéromodélisme (points « Pje », « Vol », « Bal », « Aer »,
// écartés plus haut faute de contour).
import { execFileSync } from 'node:child_process';
execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'fetch-parachutage.mjs'), `--xml=${args.xml}`], { stdio: 'inherit' });
