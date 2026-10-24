#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { airacInForce as _airacInForce } from '../js/sia-data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function airacInForce(now = Date.now()) {
    return _airacInForce(now);
}
export function checkObstaclesAirac(obstacles, freqSia, now = Date.now()) {
    const reference = freqSia?.airac || airacInForce(now);
    const srcRef = freqSia?.airac ? 'freq-sia.json (édition sondée)' : 'série SIA 28 j (repli)';

    if (!obstacles || !Array.isArray(obstacles.obstacles) || !obstacles.obstacles.length) {
        return {
            ok: false, level: 'alerte', airac: '?', reference,
            message: `data/obstacles.json absent ou vide — générer la base : télécharger AIXM4.5_all_FR_OM_<date>.xml (portail SIA) dans « telechargement AIRAC/ », puis node scripts/fetch-obstacles.mjs + pub.`,
        };
    }
    const airac = obstacles.airac || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(airac)) {
        return {
            ok: false, level: 'alerte', airac: airac || '?', reference,
            message: `data/obstacles.json sans date AIRAC (${airac || 'absente'}) — régénérer via node scripts/fetch-obstacles.mjs.`,
        };
    }
    if (airac < reference) {
        return {
            ok: false, level: 'alerte', airac, reference,
            message: `Obstacles SIA EN RETARD : base AIRAC ${airac} < cycle en vigueur ${reference} (${srcRef}). Télécharger le nouvel AIXM4.5_all_FR_OM sur le portail SIA dans « telechargement AIRAC/ », puis node scripts/fetch-obstacles.mjs + pub.`,
        };
    }
    const etat = airac > reference ? `en avance (${airac} > ${reference} — édition publiée en anticipation)` : `à jour (${airac})`;
    return { ok: true, level: 'ok', airac, reference, message: `Obstacles SIA ${etat}.` };
}
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8')); } catch { return null; } };
    const r = checkObstaclesAirac(read('obstacles.json'), read('freq-sia.json'));
    if (process.env.GITHUB_STEP_SUMMARY) {
        fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
            `### Garde-fou obstacles SIA\n\n| | |\n|---|---|\n| Base obstacles | AIRAC **${r.airac}** |\n| Cycle en vigueur | **${r.reference}** |\n| Verdict | ${r.ok ? '✅ ' : '⚠️ ' }${r.message} |\n`);
    }
    console.log((r.ok ? '::notice::' : '::error::') + r.message);
    console.log(`base=${r.airac} référence=${r.reference} (${r.ok ? 'OK' : 'ALERTE'})`);
    process.exit(r.ok ? 0 : 1);
}
