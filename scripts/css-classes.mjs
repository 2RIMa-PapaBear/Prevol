#!/usr/bin/env node
// Classes CSS mortes : déclarées dans css/*.css sans aucune trace dans le code qui pose les classes.
// Une classe est vivante si son nom figure en entier dans js/, dev/, vendor/ (Leaflet…), sw.js ou une page
// HTML de la racine, ou si un morceau du nom peut servir à la fabriquer : début suivi de `${` ou d'une fin de
// chaîne ('prefixe-' + x, `prefixe-${x}`), fin précédée de `}` ou d'un début de chaîne (`${base}-actif`).
// Le retrait n'ôte que les sélecteurs qui exigent une classe morte, donc qui ne ciblent plus rien. Une classe
// citée entre parenthèses (:not(.x), :is(.x, .y)) laisse le sélecteur en place : il peut encore s'appliquer.
//   node scripts/css-classes.mjs             liste les classes mortes
//   node scripts/css-classes.mjs --appliquer retire leurs règles de css/*.css
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function lireSources(root = ROOT) {
    const fichiers = [];
    for (const dir of ['js', 'dev', 'vendor']) {
        const d = path.join(root, dir);
        if (!fs.existsSync(d)) continue;
        for (const f of fs.readdirSync(d)) if (/\.(m?js|css)$/.test(f) && !(dir === 'vendor' && f.endsWith('.css'))) fichiers.push(path.join(d, f));
    }
    for (const f of fs.readdirSync(root)) if (/\.html$/.test(f) || f === 'sw.js') fichiers.push(path.join(root, f));
    return fichiers.map(f => fs.readFileSync(f, 'utf8')).join('\n');
}

const sansCommentaires = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
const echapper = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Noms de classe d'un sélecteur ou d'une feuille entière (hors url(...) et valeurs).
export function classesDeclarees(css) {
    const out = new Set();
    for (const sel of selecteursDe(css)) for (const m of sel.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) out.add(m[1]);
    return out;
}

export function classeVivante(c, sources) {
    const borne = '[\\w-]';
    if (new RegExp(`(?<!${borne})${echapper(c)}(?!${borne})`).test(sources)) return true;
    const parts = c.split(/(?=-)/);
    for (let i = 1; i < parts.length; i++) {
        const debut = parts.slice(0, i).join('');
        if (new RegExp(`(?<!${borne})${echapper(debut)}-*(\\$\\{|['"\`])`).test(sources)) return true;
        if (new RegExp(`(?<![\\w])${echapper(debut)}-?['"\`]\\s*\\+`).test(sources)) return true;
        const fin = parts.slice(i).join('');
        if (new RegExp(`(\\}|['"\`])${echapper(fin)}(?!${borne})`).test(sources)) return true;
    }
    return false;
}

export function classesMortes(css, sources) {
    return [...classesDeclarees(css)].filter(c => !classeVivante(c, sources)).sort();
}

// Découpe une feuille en blocs { debut, fin, prelude, corps } au premier niveau (récursif pour les @media).
function blocs(css, depart = 0, finTexte = css.length) {
    const net = sansCommentaires(css);
    const out = [];
    let i = depart;
    while (i < finTexte) {
        const ouvre = net.indexOf('{', i);
        if (ouvre < 0 || ouvre >= finTexte) break;
        const ferme = net.indexOf('}', i);
        if (ferme >= 0 && ferme < ouvre) { i = ferme + 1; continue; }
        let prof = 1, j = ouvre + 1;
        while (j < finTexte && prof > 0) { if (net[j] === '{') prof++; else if (net[j] === '}') prof--; j++; }
        const debutPrelude = Math.max(net.lastIndexOf('}', ouvre) + 1, net.lastIndexOf(';', ouvre) + 1, i);
        out.push({ debut: debutPrelude, ouvre, fin: j, prelude: net.slice(debutPrelude, ouvre).trim() });
        i = j;
    }
    return out;
}

function* selecteursDe(css) {
    for (const b of blocs(css)) {
        if (b.prelude.startsWith('@')) {
            if (/^@(media|supports|layer|container)\b/.test(b.prelude)) yield* selecteursDe(css.slice(b.ouvre + 1, b.fin - 1));
            continue;
        }
        yield* decouperListe(b.prelude);
    }
}

function decouperListe(prelude) {
    const out = [];
    let prof = 0, cur = '';
    for (const ch of prelude) {
        if (ch === '(') prof++;
        if (ch === ')') prof--;
        if (ch === ',' && prof === 0) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out.map(s => s.trim()).filter(Boolean);
}

// Le sélecteur exige-t-il une classe morte hors de toute parenthèse ?
function exigeMorte(sel, mortes) {
    let hors = '', prof = 0;
    for (const ch of sel) { if (ch === '(') prof++; if (prof === 0) hors += ch; if (ch === ')') prof--; }
    for (const m of hors.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) if (mortes.has(m[1])) return true;
    return false;
}

// Rend la feuille sans les sélecteurs morts ; rapporte le nombre de règles et de sélecteurs ôtés.
export function retirerMortes(css, mortes) {
    const set = mortes instanceof Set ? mortes : new Set(mortes);
    let regles = 0, selecteurs = 0;
    const traiter = (texte) => {
        const bs = blocs(texte);
        let out = '', pos = 0;
        for (const b of bs) {
            if (b.prelude.startsWith('@')) {
                if (/^@(media|supports|layer|container)\b/.test(b.prelude)) {
                    const interieur = traiter(texte.slice(b.ouvre + 1, b.fin - 1));
                    if (!interieur.trim()) { out += texte.slice(pos, b.debut).replace(/\n[ \t]*$/, '\n'); pos = b.fin; regles++; continue; }
                    out += texte.slice(pos, b.ouvre + 1) + interieur + '}';
                    pos = b.fin;
                }
                continue;
            }
            const liste = decouperListe(b.prelude);
            const garde = liste.filter(s => !exigeMorte(s, set));
            if (garde.length === liste.length) continue;
            selecteurs += liste.length - garde.length;
            const avant = texte.slice(pos, b.debut);
            if (!garde.length) {
                regles++;
                // La règle part avec sa ligne ; un commentaire collé juste au-dessus part aussi.
                let coupe = avant.replace(/[ \t]*$/, '');
                const com = coupe.match(/\n?[ \t]*\/\*[^]*?\*\/[ \t]*\n?$/);
                if (com && !/\n\s*\n/.test(com[0].trimEnd()) && /\*\/\s*$/.test(coupe)) coupe = coupe.slice(0, coupe.length - com[0].length) + '\n';
                out += coupe.replace(/\n[ \t]*$/, '\n');
                let fin = b.fin;
                while (texte[fin] === ' ' || texte[fin] === '\t') fin++;
                if (texte[fin] === '\r') fin++;
                if (texte[fin] === '\n') fin++;
                pos = fin;
                if (!out.endsWith('\n') && out.length) out += '\n';
                continue;
            }
            // Retrait chirurgical dans le texte d'origine : chaque sélecteur mort part avec la virgule qui le
            // précède (ou qui le suit s'il est le premier), la mise en page des autres reste intacte.
            const brut = texte.slice(b.debut, b.ouvre);
            const morceaux = [];
            let prof = 0, cur = '';
            for (const ch of brut) {
                if (ch === '(') prof++;
                if (ch === ')') prof--;
                if (ch === ',' && prof === 0) { morceaux.push(cur); cur = ''; } else cur += ch;
            }
            morceaux.push(cur);
            const vivants = morceaux.map(m => !exigeMorte(m.trim(), set));
            let refait = '';
            morceaux.forEach((m, k) => {
                if (!vivants[k]) return;
                if (!refait) refait = k === 0 ? m : (morceaux[0].match(/^\s*/)[0] + m.replace(/^\s+/, ''));
                else refait += ',' + m;
            });
            out += avant + refait.trimEnd() + brut.match(/\s*$/)[0];
            pos = b.ouvre;
        }
        return out + texte.slice(pos);
    };
    const resultat = traiter(css);
    return { css: resultat, regles, selecteurs };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const sources = lireSources();
    const appliquer = process.argv.includes('--appliquer');
    let total = 0;
    for (const f of fs.readdirSync(path.join(ROOT, 'css')).filter(f => f.endsWith('.css'))) {
        const p = path.join(ROOT, 'css', f);
        const css = fs.readFileSync(p, 'utf8');
        const mortes = classesMortes(css, sources);
        if (!mortes.length) continue;
        total += mortes.length;
        console.log(`${f} : ${mortes.length} classe(s) morte(s)\n  ${mortes.join(' ')}`);
        if (appliquer) {
            const r = retirerMortes(css, mortes);
            fs.writeFileSync(p, r.css);
            console.log(`  → ${r.selecteurs} sélecteur(s) retiré(s), ${r.regles} règle(s) supprimée(s)`);
        }
    }
    if (!total) console.log('Aucune classe morte.');
}
