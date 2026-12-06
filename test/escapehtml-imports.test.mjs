import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JS_DIR = path.join(ROOT, 'js');

test("escapeHtml : tout module js/ qui l'appelle l'importe depuis core.js", () => {
    const fichiers = fs.readdirSync(JS_DIR).filter(f => f.endsWith('.js'));
    assert.ok(fichiers.length > 0, 'répertoire js/ illisible');
    const coupables = [];
    for (const f of fichiers) {
        const src = fs.readFileSync(path.join(JS_DIR, f), 'utf8');
        const appelle = /\bescapeHtml\s*\(/.test(src) && !/function escapeHtml/.test(src);
        if (!appelle) continue;
        const importe = /import\s*\{[^}]*\bescapeHtml\b[^}]*\}\s*from\s*['"]\.\/core\.js['"]/.test(src);
        if (!importe) coupables.push(f);
    }
    assert.deepEqual(coupables, [],
        `escapeHtml appelé sans import : ${coupables.join(', ')} — ajouter escapeHtml à l'import depuis ./core.js (piège audit 26-27/09, cf. permalink.js 08/10)`);
});

// Une fonction exportée par un module de js/ et appelée dans un autre module doit y être importée (ou définie) :
// sinon l'appel lève « x is not defined » au premier usage seulement, hors de portée des tests qui n'y passent pas
// (frequencePrincipale dans flight-planner-ui.js, PDF du dossier de vol en panne du 05 au 06/12/2026).
test("fonctions exportées : tout module js/ qui en appelle une l'importe ou la définit", () => {
    const fichiers = fs.readdirSync(JS_DIR).filter(f => f.endsWith('.js'));
    const sources = Object.fromEntries(fichiers.map(f => [f, fs.readFileSync(path.join(JS_DIR, f), 'utf8')]));
    const exportes = new Map();
    for (const [f, src] of Object.entries(sources)) {
        for (const m of src.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g)) {
            if (!exportes.has(m[1])) exportes.set(m[1], []);
            exportes.get(m[1]).push(f);
        }
    }
    // Commentaires et chaînes retirés : un nom cité dans un texte n'est pas un appel.
    const nettoyer = (src) => src
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/(^|[^:\\])\/\/.*$/gm, '$1')
        .replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, '""');
    const coupables = [];
    for (const [f, src0] of Object.entries(sources)) {
        const src = nettoyer(src0);
        // Noms importés (import statique) ou définis dans le module (fonction, variable, déstructuration d'un import dynamique).
        const connus = new Set();
        for (const m of src0.matchAll(/import\s*\{([^}]*)\}\s*from/g)) {
            for (const s of m[1].split(',')) { const n = s.trim().split(/\s+as\s+/).pop(); if (n) connus.add(n); }
        }
        for (const m of src.matchAll(/(?:function\s*\*?\s*|(?:const|let|var)\s+)([A-Za-z_$][\w$]*)/g)) connus.add(m[1]);
        for (const m of src.matchAll(/\{([^{}]*)\}\s*(?:=|\)\s*=>)/g)) {
            for (const s of m[1].split(',')) { const n = s.trim().split(/\s*:\s*/).pop().split('=')[0].trim(); if (n) connus.add(n); }
        }
        // const [{ a, b }, { c }] = await Promise.all([import(…), …])
        for (const m of src.matchAll(/(?:const|let|var)\s*\[([^\]]*)\]\s*=/g)) {
            for (const n of m[1].match(/[A-Za-z_$][\w$]*/g) || []) connus.add(n);
        }
        for (const [nom, origines] of exportes) {
            if (origines.includes(f) || connus.has(nom)) continue;
            if (!new RegExp(`(?:^|[^\\w$.])${nom.replace(/\$/g, '\\$')}\\s*\\(`, 'm').test(src)) continue;
            coupables.push(`${f} : ${nom} (exporté par ${origines.join(', ')})`);
        }
    }
    assert.deepEqual(coupables, [], `appel sans import : ${coupables.join(' ; ')}`);
});

