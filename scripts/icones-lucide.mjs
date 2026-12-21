import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SORTIE = 'vendor/lucide-reduit.js';
const SOURCES = [['js', /\.js$/], ['dev', /\.js$/]];
const PAGES = ['index.html', 'notice-fr.html', 'notice-en.html'];

const pascal = (n) => {
    const c = n.replace(/^([A-Z])|[\s-_]+(\w)/g, (_, d, e) => (e ? e.toUpperCase() : d.toLowerCase()));
    return c.charAt(0).toUpperCase() + c.slice(1);
};

function iconesLucide(root) {
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(root, 'vendor', 'lucide.min.js'), 'utf8'), ctx);
    return { icones: ctx.lucide.icons, version: /lucide v([\d.]+)/.exec(fs.readFileSync(path.join(root, 'vendor', 'lucide.min.js'), 'utf8'))?.[1] || '?' };
}

function textesSources(root) {
    const textes = [];
    for (const [dir, re] of SOURCES) {
        const abs = path.join(root, dir);
        if (!fs.existsSync(abs)) continue;
        for (const f of fs.readdirSync(abs).sort()) if (re.test(f)) textes.push(fs.readFileSync(path.join(abs, f), 'utf8'));
    }
    for (const p of PAGES) textes.push(fs.readFileSync(path.join(root, p), 'utf8'));
    return textes;
}

export function nomsUtilises(root = ROOT) {
    const { icones } = iconesLucide(root);
    const noms = new Set();
    for (const t of textesSources(root)) {
        for (const m of t.matchAll(/['"`]([a-z][a-z0-9]*(?:-[a-z0-9]+)*)['"`]/g)) {
            if (icones[pascal(m[1])]) noms.add(m[1]);
        }
    }
    return [...noms].sort();
}

export function contenuLucideReduit(root = ROOT) {
    const { icones, version } = iconesLucide(root);
    const table = {};
    for (const n of nomsUtilises(root)) table[pascal(n)] = JSON.parse(JSON.stringify(icones[pascal(n)]));
    const cles = Object.keys(table).sort();
    const json = '{' + cles.map((k) => `${JSON.stringify(k)}:${JSON.stringify(table[k])}`).join(',\n') + '}';
    return `/*! lucide v${version} - ISC - jeu réduit généré par scripts/icones-lucide.mjs (npm run precache) */
(function () {
'use strict';
var ICONES = ${json};
var DEFAUT = { xmlns: 'http://www.w3.org/2000/svg', width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
var URL_COMPLET = (function () { try { return new URL('lucide.min.js', document.currentScript.src).href; } catch (e) { return 'vendor/lucide.min.js'; } })();
var chargement = null;
var completTente = false;
var pascal = function (n) {
    var c = n.replace(/^([A-Z])|[\\s-_]+(\\w)/g, function (_, d, e) { return e ? e.toUpperCase() : d.toLowerCase(); });
    return c.charAt(0).toUpperCase() + c.slice(1);
};
var creer = function (noeud) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', noeud[0]);
    Object.keys(noeud[1]).forEach(function (k) { el.setAttribute(k, String(noeud[1][k])); });
    if (noeud[2]) noeud[2].forEach(function (e) { el.appendChild(creer(e)); });
    return el;
};
var createElement = function (enfants, attrs) {
    return creer(['svg', Object.assign({}, DEFAUT, attrs || {}), enfants]);
};
var classes = function (v) {
    if (typeof v === 'string') return v.split(' ');
    if (v && typeof v.class === 'string') return v.class.split(' ');
    if (v && Array.isArray(v.class)) return v.class;
    return [];
};
var accessible = function (a) {
    for (var k in a) if (k.indexOf('aria-') === 0 || k === 'role' || k === 'title') return true;
    return false;
};
var remplacer = function (el, nomAttr, icones, attrs) {
    var nom = el.getAttribute(nomAttr);
    if (nom == null) return true;
    var enfants = icones[pascal(nom)];
    if (!enfants) return false;
    var propres = {};
    Array.prototype.forEach.call(el.attributes, function (a) { propres[a.name] = a.value; });
    var tout = Object.assign({}, DEFAUT, { 'data-lucide': nom }, accessible(propres) ? {} : { 'aria-hidden': 'true' }, attrs, propres);
    var cls = ['lucide', 'lucide-' + nom].concat(classes(propres), classes(attrs))
        .filter(function (c, i, t) { return !!c && c.trim() !== '' && t.indexOf(c) === i; }).join(' ').trim();
    if (cls) tout.class = cls;
    var svg = createElement(enfants, tout);
    if (el.parentNode) el.parentNode.replaceChild(svg, el);
    return true;
};
var chargerComplet = function () {
    if (chargement) return chargement;
    chargement = new Promise(function (ok) {
        var s = document.createElement('script');
        s.src = URL_COMPLET;
        s.onload = function () {
            var complet = window.lucide;
            window.lucide = api;
            completTente = true;
            if (complet && complet.icons) Object.keys(complet.icons).forEach(function (k) { if (!ICONES[k]) ICONES[k] = complet.icons[k]; });
            ok(true);
        };
        s.onerror = function () { window.lucide = api; completTente = true; ok(false); };
        document.head.appendChild(s);
    });
    return chargement;
};
var createIcons = function (opts) {
    opts = opts || {};
    var icones = opts.icons || ICONES;
    var nomAttr = opts.nameAttr || 'data-lucide';
    var attrs = opts.attrs || {};
    var racine = opts.root || document;
    var manque = false;
    Array.prototype.forEach.call(racine.querySelectorAll('[' + nomAttr + ']'), function (el) {
        if (!remplacer(el, nomAttr, icones, attrs)) manque = true;
    });
    if (opts.inTemplates) Array.prototype.forEach.call(racine.querySelectorAll('template'), function (t) {
        createIcons(Object.assign({}, opts, { root: t.content }));
    });
    if (manque && !opts.icons && !completTente) chargerComplet().then(function (ok) { if (ok) window.lucide.createIcons(opts); });
};
var api = { createIcons: createIcons, createElement: createElement, icons: ICONES };
window.lucide = api;
})();
`;
}

export function ecrireLucideReduit(root = ROOT) {
    const p = path.join(root, SORTIE);
    const contenu = contenuLucideReduit(root);
    const avant = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
    if (avant === contenu) return false;
    fs.writeFileSync(p, contenu);
    return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const n = nomsUtilises().length;
    console.log(ecrireLucideReduit() ? `${SORTIE} : ${n} icônes, mis à jour` : `${SORTIE} : ${n} icônes, déjà à jour`);
}
