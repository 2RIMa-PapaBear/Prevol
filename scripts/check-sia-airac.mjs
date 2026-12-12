#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { airacInForce as _airacInForce } from '../js/sia-data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function airacInForce(now = Date.now()) {
    return _airacInForce(now);
}
export const SIA_XML_BASES = {
    'sia-airfields': 'terrains (identité, horaires ATS, avitaillement, tél)',
    'sia-runways': 'pistes officielles',
    'sia-airspaces': 'espaces aériens',
    'parachutage': 'sites de parachutage',
    'voltige': 'zones de voltige',
    'ballon': 'ballons captifs',
    'aeromodelisme': "sites d'aéromodélisme",
    'planeur': 'treuillages de planeurs',
    'freq-services-sia': 'fréquences organismes',
    'freq-aa-sia': 'fréquences AFIS/A-A',
    'vac-sia/index': 'cartes VAC (Atlas-VAC)',
    'freq-vac': 'fréquences lues sur les cartes VAC',
    'freq-sia': 'fréquences eAIP (sondage quotidien fetch-freq-sia)',
    'ifr-hors-controle': 'triangles IFR hors espace contrôlé (GEN 1.7)',
};
export function checkSiaAirac(bases, now = Date.now()) {
    const reference = airacInForce(now);
    const srcRef = 'série AIRAC 28 j (calendrier)';
    const details = [];
    let ok = true;

    for (const [file, label] of Object.entries(SIA_XML_BASES)) {
        const b = bases[file];
        const airac = b?.airac || '';
        let etat;
        if (!airac) {
            etat = `absente/vide`;
            ok = false;
        } else if (airac < reference) {
            etat = `RETARD (${airac} < ${reference})`;
            ok = false;
        } else {
            etat = airac > reference ? `en avance (${airac})` : `à jour (${airac})`;
        }
        details.push({ base: file, label, airac: airac || '?', etat });
    }

    const message = ok
        ? `Base XML SIA à jour (AIRAC ${details[0]?.airac}).`
        : `Base XML SIA EN RETARD sur le cycle ${reference} (${srcRef}) : télécharger le nouvel XML_SIA sur le portail SIA dans « telechargement AIRAC/ », puis node scripts/fetch-sia-airac.mjs --xml=... + pub.`;
    return { ok, level: ok ? 'ok' : 'alerte', details, reference, message };
}
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f + '.json'), 'utf8')); } catch { return null; } };
    const bases = {};
    for (const file of Object.keys(SIA_XML_BASES)) bases[file] = read(file);
    const r = checkSiaAirac(bases);
    if (process.env.GITHUB_STEP_SUMMARY) {
        fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
            `### Garde-fou base XML SIA (terrains/horaires/pistes/espaces)\n\n| Base | AIRAC | État |\n|---|---|---|\n`
            + r.details.map(d => `| ${d.base} (${d.label}) | ${d.airac} | ${d.etat} |`).join('\n')
            + `\n\nVerdict : ${r.ok ? '✅ ' : '⚠️ '}${r.message}\n`);
    }
    console.log((r.ok ? '::notice::' : '::error::') + r.message);
    for (const d of r.details) console.log(`  ${d.base}=${d.airac} ${d.etat}`);
    process.exit(r.ok ? 0 : 1);
}
