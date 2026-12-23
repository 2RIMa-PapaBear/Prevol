#!/usr/bin/env node
// Calage des pages « Atterrissage à vue » (data/vac-sia) une fois par cycle AIRAC : le résultat est
// enregistré dans data/vac-circuits.json (items.<OACI>.calage) et l'appli n'a plus qu'à le lire.
// Lancé en fin de fetch-vac-atlas.mjs, ou seul : npm run vac-georef [-- LFAC LFRV …]
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const pdfjs = await import(pathToFileURL(path.join(ROOT, 'vendor/pdfjs-4.10.38.min.js')).href);
pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(ROOT, 'vendor/pdfjs-worker-4.10.38.min.js')).href;
const { georeferencerVac } = await import(pathToFileURL(path.join(ROOT, 'js/vac-georef.js')).href);

export const empreinte = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16);

const FICHIER = 'data/vac-circuits.json';
const donnees = lire(FICHIER);
const terrains = Object.fromEntries(lire('data/sia-airfields.json').items.map(a => [a.code, a]));
const pistes = lire('data/sia-runways.json').items;
const vrps = lire('data/radio-points.json').vrps.filter(v => v[3] === 'FR').map(([name, lat, lon]) => ({ name, lat, lon }));
const airac = (() => { try { return lire('data/vac-sia/index.json').airac || ''; } catch { return ''; } })();
const r6 = (v) => Math.round(v * 1e6) / 1e6;

const demandes = process.argv.slice(2).map(s => s.toUpperCase());
const codes = demandes.length ? demandes
    : fs.readdirSync(path.join(ROOT, 'data/vac-sia')).filter(f => /^[A-Z0-9]{4}\.pdf$/.test(f)).map(f => f.slice(0, 4)).sort();
const bilan = { calees: 0, secours: 0, nonConfirmees: [], nonVerifiees: [], echecs: [] };

for (const code of codes) {
    const buf = fs.readFileSync(path.join(ROOT, 'data/vac-sia', `${code}.pdf`));
    const vacHash = empreinte(buf);
    const ad = terrains[code];
    const item = donnees.items[code] ??= { name: code, patterns: [] };
    let geo = null;
    if (ad) {
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, fontExtraProperties: true, disableFontFace: true, verbosity: 0 }).promise;
        const proches = vrps.filter(v => Math.abs(v.lat - ad.lat) < 0.4 && Math.abs(v.lon - ad.lon) < 0.6);
        // Piste dessinée à côté de la piste réelle : carte posée sur la piste SIA (règle 'auto' de georeferencerVac).
        // items.<OACI>.calerSurPiste : true l'impose, false l'interdit.
        try { geo = await georeferencerVac(pdf, pdfjs.OPS, ad, pistes[code] || [], proches, { surPiste: item.calerSurPiste ?? 'auto' }); }
        finally { await pdf.destroy(); }
    }
    // Ancien calage manuel vérifié : préféré à un calage non confirmé, tant que la carte n'a pas changé.
    // Sauf si des graduations nettes donnent une autre échelle : le cadrillage de la carte fait foi
    // (LFOV, 03/11 : ancien calage juste au terrain mais 11 % trop grand, 800 m d'erreur en bordure).
    const sec = item.calageSecours;
    const gradNettes = geo?.methode === 'graduations' && geo.nPoints >= 8 && geo.rms < 10;
    const ecartEchelle = sec && geo ? Math.abs((sec.bounds[1][0] - sec.bounds[0][0]) * 111320 / geo.hauteurPt / geo.mParPt - 1) : 0;
    if (!geo?.confirme && sec?.vacHash === vacHash && !(gradNettes && ecartEchelle > 0.05)) {
        item.calage = { page: sec.page, bounds: sec.bounds, rotDeg: sec.rotDeg || 0, methode: 'secours', confirme: true, vacHash, airac };
        bilan.secours++;
    } else if (geo) {
        item.calage = {
            page: geo.page, bounds: geo.bounds.map(p => p.map(r6)), rotDeg: Math.round(geo.rotDeg * 1000) / 1000,
            mParPt: Math.round(geo.mParPt * 100) / 100, methode: geo.methode, confirme: geo.confirme, vacHash, airac,
            ...(geo.recalePiste ? { recalePiste: { nordM: Math.round(geo.recalePiste.nordM), estM: Math.round(geo.recalePiste.estM) } } : {}),
            ...(geo.pisteVerifiee ? {} : { pisteVerifiee: false }),
        };
        bilan.calees++;
        if (!geo.confirme) bilan.nonConfirmees.push(code);
        if (!geo.pisteVerifiee) bilan.nonVerifiees.push(code);
    } else {
        delete item.calage;
        bilan.echecs.push(code);
    }
    // Ajustement mesuré à l'œil sur le satellite (flèches de la console de debug), gardé tant que la carte
    // VAC est la même : items.<OACI>.ajustementM = { nordM, estM, vacHash }.
    const aj = item.ajustementM;
    if (item.calage && aj?.vacHash === vacHash && (aj.nordM || aj.estM)) {
        const [[s0, w0], [n0, e0]] = item.calage.bounds;
        const dLat = aj.nordM / 111320, dLon = aj.estM / (111320 * Math.cos((s0 + n0) / 2 * Math.PI / 180));
        item.calage.bounds = [[r6(s0 + dLat), r6(w0 + dLon)], [r6(n0 + dLat), r6(e0 + dLon)]];
        item.calage.ajustementM = { nordM: aj.nordM, estM: aj.estM };
        delete item.calage.pisteVerifiee;
        bilan.nonVerifiees = bilan.nonVerifiees.filter(c => c !== code);
    } else if (aj && aj.vacHash !== vacHash) {
        delete item.ajustementM;
        console.log(`  ${code} : carte VAC changée, ajustement manuel abandonné (à remesurer)`);
    }
}
// L'en-tête suit l'édition de l'Atlas sur laquelle les calages viennent d'être calculés.
if (airac && !(donnees.airac >= airac)) donnees.airac = airac;
fs.writeFileSync(path.join(ROOT, FICHIER), JSON.stringify(donnees, null, 2) + '\n');
console.log(`Calage VAC : ${bilan.calees} calées, ${bilan.secours} par ancien calage, ${bilan.echecs.length} sans calage sur ${codes.length}`);
if (bilan.nonConfirmees.length) console.log(`  non confirmées : ${bilan.nonConfirmees.join(' ')}`);
if (bilan.nonVerifiees.length) console.log(`  piste non retrouvée sur les seuils SIA, signalées « calage approximatif » (${bilan.nonVerifiees.length}) : ${bilan.nonVerifiees.join(' ')}`);
if (bilan.echecs.length) console.log(`  sans calage : ${bilan.echecs.join(' ')}`);
