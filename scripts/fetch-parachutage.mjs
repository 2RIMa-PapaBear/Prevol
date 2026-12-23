#!/usr/bin/env node
// Sites d'activité de parachutage (espaces SIA de type « Pje ») → data/parachutage.json,
// zones de voltige (type « Vol ») → data/voltige.json, ballons captifs (type « Bal ») → data/ballon.json,
// aéromodélisme (type « Aer ») → data/aeromodelisme.json, tous les treuillages (planeurs, vol libre,
// parachutisme ascensionnel : types « TrPla », « TrPVL », « TrVL ») → data/planeur.json.
// Le nom de l'espace est la référence portée sur la carte OACI 1/500 000 (« Pje 391 » → 391).
// La plupart sont publiés comme un point (cercle de rayon nul) : fetch-sia-airac.mjs, qui ne garde
// que les contours, les écarte. Ici on garde le point (ou le centre du cercle), le nom d'usage,
// les limites verticales, les horaires et les remarques.
// Usage : node scripts/fetch-parachutage.mjs --xml=<XML_SIA_date.xml>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { altitudesSolFt } from './lib/relief-terrarium.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const attr = (s, name) => (s.match(new RegExp(`${name}="([^"]*)"`)) || [])[1] || '';
const txt = (body, tag) => (body.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [])[1]?.trim() ?? null;
const decode = (s) => String(s || '').replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// Limite verticale affichable : « SFC », « FL140 », « 5000 ft AMSL », « 1500 ft ASFC ».
export function _limitePje(val, unite) {
    const u = String(unite || '').trim();
    if (/^SFC/i.test(u)) return 'SFC';
    const v = parseFloat(String(val ?? '').replace(',', '.'));
    if (!Number.isFinite(v)) return null;
    if (/^FL/i.test(u)) return `FL${String(Math.round(v)).padStart(3, '0')}`;
    if (/ASFC/i.test(u)) return `${Math.round(v)} ft ASFC`;
    if (/^m$/i.test(u)) return `${Math.round(v * 3.28084)} ft`;
    return `${Math.round(v)} ft AMSL`;
}

export const extraireParachutage = (xml) => extraireSitesSia(xml, 'Pje');
export const extraireVoltige = (xml) => extraireSitesSia(xml, 'Vol');
export const extraireBallon = (xml) => extraireSitesSia(xml, 'Bal');
export const extraireAeromodelisme = (xml) => extraireSitesSia(xml, 'Aer');

const _plafond = (up) => { const m = String(up || '').match(/^(\d+) ft (AMSL|ASFC)$/); return m ? { ft: +m[1], ref: m[2] } : null; };
export async function ajouterHauteursAeromod(items, altitudesSol = altitudesSolFt) {
    const amsl = items.filter((s) => s.volumes.some((v) => _plafond(v.up)?.ref === 'AMSL'));
    const sol = new Map((await altitudesSol(amsl)).map((a, i) => [amsl[i], a]));
    return items.map((s) => {
        const h = Math.max(...s.volumes.map((v) => {
            const l = _plafond(v.up);
            if (!l) return NaN;
            return l.ref === 'ASFC' ? l.ft : Math.max(0, Math.floor((l.ft - sol.get(s)) / 100) * 100);
        }).filter(Number.isFinite));
        return Number.isFinite(h) ? { ...s, h } : s;
    });
}

// Activité planeurs : sites de treuillage qui concernent les planeurs (« TrPla », « TrPVL » planeurs et
// vol libre, « TrVL » dont la remarque parle de planeurs). Pour chacun, le câble : commun avec le vol libre
// (type SIA « TrPVL » ou « TrVL »), et les autres treuillages du même aérodrome (ou à moins de 1 km).
const _PLANEUR = /planeur|vol à voile|v[ée]livole|glider/i;
export function extrairePlaneur(xml) {
    const tous = ['TrPla', 'TrPVL', 'TrVL'].flatMap((t) => extraireSitesSia(xml, t).map((s) => ({ ...s, type: t })));
    const rem = (s) => s.volumes.flatMap((v) => v.rem).join(' ');
    const estPlaneur = (s) => _PLANEUR.test(rem(s));
    const proche = (a, b) => (a.ad && a.ad === b.ad)
        || Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 111 * Math.cos(a.lat * Math.PI / 180)) < 1;
    return tous.filter(estPlaneur).map(({ type, ...s }) => ({
        ...s,
        cable: {
            commun: type === 'TrPla' ? [] : ['vol libre'],
            voisins: tous.filter((o) => o.ref !== s.ref && !estPlaneur(o) && proche(s, o))
                .map((o) => ({ ref: o.ref, activite: activitesTreuil(o)[0] })),
        },
    })).sort(_parReference);
}
const _parReference = (a, b) => (+a.ref.split('-')[0] || 0) - (+b.ref.split('-')[0] || 0) || String(a.ref).localeCompare(String(b.ref));

export function activitesTreuil(site) {
    const t = [site.nom || '', ...site.volumes.flatMap((v) => v.rem)].join(' ');
    const act = [];
    if (/vol libre|parapente|delta|\bPUL\b/i.test(t)) act.push('vol libre');
    if (/parachut/i.test(t)) act.push('parachutisme ascensionnel');
    return act.length ? act : ['vol libre'];
}
export function extraireTreuillages(xml) {
    const planeurs = extrairePlaneur(xml);
    const cle = (s) => `${s.ref}|${s.lat}|${s.lon}`;
    const vus = new Set(planeurs.map(cle));
    const autres = ['TrPla', 'TrPVL', 'TrVL'].flatMap((t) => extraireSitesSia(xml, t))
        .filter((s) => !vus.has(cle(s)) && vus.add(cle(s)))
        .map((s) => ({ ...s, act: activitesTreuil(s) }));
    return [...planeurs, ...autres].sort(_parReference);
}

export function extraireSitesSia(xml, type) {
    const each = (tag, cb) => {
        let m;
        const r = new RegExp(`<${tag} ([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g');
        while ((m = r.exec(xml))) cb(m[1] || '', m[2] || '');
    };
    const sites = new Map();
    each('Espace', (attrs, body) => {
        if (txt(body, 'TypeEspace') !== type) return;
        const ad = attr((body.match(/<AdAssocie [^>]*>/) || [''])[0], 'lk').match(/^\[LF\]\[([A-Z]{2})\]$/);
        sites.set(attr(attrs, 'lk'), { ref: txt(body, 'Nom'), ad: ad ? 'LF' + ad[1] : null });
    });
    const parties = new Map();
    each('Partie', (attrs, body) => {
        const espLk = attr((body.match(/<Espace [^>]*>/) || [''])[0], 'lk');
        const site = sites.get(espLk);
        if (!site) return;
        // Point : <Geometrie> d'une seule paire, qui fait foi ; à défaut, centre de grc(lat lon:rayon...).
        // Le SIA publie parfois un centre de cercle faux (Vol 6105 Vatry : centre à Lille, point à Vatry).
        const geo = (txt(body, 'Geometrie') || '').split('\n').map(l => l.trim()).filter(Boolean);
        const grc = (txt(body, 'Contour') || '').match(/(?:grc|cir)\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*:/);
        let lat = null, lon = null;
        if (geo.length === 1) [lat, lon] = geo[0].split(',').map(Number);
        if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && grc) { lat = +grc[1]; lon = +grc[2]; }
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        parties.set(attr(attrs, 'lk'), { espLk, lat, lon, nom: decode(txt(body, 'NomUsuel')) });
    });
    const items = [];
    each('Volume', (attrs, body) => {
        const partie = parties.get(attr((body.match(/<Partie [^>]*>/) || [''])[0], 'lk'));
        if (!partie) return;
        const site = sites.get(partie.espLk);
        const rem = decode(txt(body, 'Remarque')).split('#').map(s => s.trim()).filter(Boolean);
        items.push({
            ref: site.ref,
            lat: Math.round(partie.lat * 1e5) / 1e5,
            lon: Math.round(partie.lon * 1e5) / 1e5,
            nom: partie.nom || null,
            ad: site.ad,
            lo: _limitePje(txt(body, 'Plancher'), txt(body, 'PlancherRefUnite')),
            up: _limitePje(txt(body, 'Plafond'), txt(body, 'PlafondRefUnite')),
            hor: txt(body, 'HorCode') || '',
            horTxt: decode(txt(body, 'HorTxt')).split('#').map(s => s.trim()).filter(Boolean).join(' · '),
            rem,
        });
    });
    // Un site peut avoir plusieurs volumes (plafonds différents selon la période) : un seul symbole,
    // le plafond le plus haut en premier.
    const parRef = new Map();
    for (const it of items) {
        const k = `${it.ref}|${it.lat}|${it.lon}`;
        if (!parRef.has(k)) parRef.set(k, { ...it, volumes: [] });
        parRef.get(k).volumes.push({ lo: it.lo, up: it.up, hor: it.hor, horTxt: it.horTxt, rem: it.rem });
    }
    return [...parRef.values()].map(({ lo, up, hor, horTxt, rem, ...s }) => s)
        .sort((a, b) => (+a.ref || 0) - (+b.ref || 0) || String(a.ref).localeCompare(String(b.ref)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=').map(decodeURIComponent)));
    if (!args.xml) { console.error('Usage : node scripts/fetch-parachutage.mjs --xml=<XML_SIA_date.xml>'); process.exit(1); }
    const xml = fs.readFileSync(args.xml, 'latin1');
    const effDate = (xml.match(/effDate="(\d{4}-\d{2}-\d{2})"/) || [])[1] || 'inconnue';
    for (const [fichier, extraire, libelle] of [
        ['parachutage', extraireParachutage, 'sites de parachutage'],
        ['voltige', extraireVoltige, 'zones de voltige'],
        ['ballon', extraireBallon, 'ballons captifs'],
        ['aeromodelisme', extraireAeromodelisme, "sites d'aéromodélisme"],
        ['planeur', extraireTreuillages, 'sites de treuillage (planeurs, vol libre, parachutisme ascensionnel)'],
    ]) {
        let items = extraire(xml);
        if (fichier === 'aeromodelisme') items = await ajouterHauteursAeromod(items);
        fs.writeFileSync(path.join(ROOT, 'data', `${fichier}.json`), JSON.stringify({
            generatedAt: new Date().toISOString(), airac: effDate, count: items.length, items,
        }));
        console.log(`${fichier} : ${items.length} ${libelle} → data/${fichier}.json`);
    }
}
