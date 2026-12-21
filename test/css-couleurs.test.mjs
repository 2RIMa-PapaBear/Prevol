// Couleurs du CSS : toutes passent par des variables. Une couleur en dur n'est admise que dans les blocs qui
// définissent les jetons (:root, html.theme-light) et dans les règles propres au thème clair. Les replis
// var(--x, #y) ne comptent pas. Pour une nouvelle couleur : un jeton dans :root (palette fixe, ou valeur
// sombre + redéfinition sous html.theme-light), ou un canal --rgb-* employé en rgb(var(--rgb-x) / 0.12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function couleursEnDur(css) {
    const net = css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
    const out = [];
    for (const m of net.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sel = m[1].trim().replace(/\s+/g, ' ');
        if (/theme-light/.test(sel) || /^:root$/.test(sel) || /^(from|to|[\d.]+%)/.test(sel)) continue;
        for (const d of m[2].split(';')) {
            const p = d.match(/^\s*([\w-]+)\s*:([\s\S]*)$/);
            if (!p || p[1].startsWith('--')) continue;
            let v = p[2], prec;
            do { prec = v; v = v.replace(/var\(\s*--[\w-]+\s*,(?:[^()]|\([^()]*\))*\)/g, 'VAR'); } while (prec !== v);
            for (const c of v.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\(\s*\d[^)]*\)/g)) {
                out.push(`ligne ${net.slice(0, m.index).split('\n').length} : ${sel.slice(0, 60)} { ${p[1]}: ${c[0]} }`);
            }
        }
    }
    return out;
}

for (const f of fs.readdirSync(path.join(ROOT, 'css')).filter(f => f.endsWith('.css'))) {
    test(`css/${f} : aucune couleur en dur hors des jetons`, () => {
        assert.deepEqual(couleursEnDur(fs.readFileSync(path.join(ROOT, 'css', f), 'utf8')), []);
    });
}

test('le détecteur voit une couleur en dur et ignore jetons, replis et canaux', () => {
    const css = ':root { --x: #FFF; }\n.a { color: #123456; }\n.b { color: var(--y, #FFF); background: rgb(var(--rgb-ciel) / 0.1); }\nhtml.theme-light .c { color: #000; }\n';
    assert.equal(couleursEnDur(css).length, 1);
});

test('chaque jeton employé est défini', () => {
    const style = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
    for (const [f, defs] of [['style.css', style], ['wind-compass-styles.css', style], ['chart.css', fs.readFileSync(path.join(ROOT, 'css', 'chart.css'), 'utf8')]]) {
        const css = fs.readFileSync(path.join(ROOT, 'css', f), 'utf8');
        const definis = new Set([...defs.matchAll(/(--(?:rgb-)?[\w-]+)\s*:/g)].map(m => m[1]));
        const palette = [...css.matchAll(/var\((--(?:rgb-[\w-]+|blanc|noir|ardoise-\d+|[a-z]+-\d{2,3}|carte-[\w-]+|drapeau-[\w-]+|gris-impression-[\w-]+|rouge-impression|hydro-fonce|texte-(?:ciel|violet|rose)))\)/g)].map(m => m[1]);
        const manquants = [...new Set(palette.filter(t => !definis.has(t)))];
        assert.deepEqual(manquants, [], f);
    }
});

test('menu Réglages : au-dessus du bloc de route, et chacun de ses boutons a le style du menu', () => {
    const lire = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const css = lire('css/style.css');
    const niveaux = (sel) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter(m => m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim() === sel)
        .map(m => m[2].match(/z-index:\s*(\d+)/)?.[1]).filter(Boolean).map(Number);
    const barre = Math.max(...niveaux('.header-util'));
    const route = Math.max(...niveaux('.route-planner'), ...niveaux('header.card > .route-planner'));
    assert.ok(barre > route, `barre d'outils ${barre}, bloc de route ${route}`);
    const menu = lire('index.html').match(/<div id="settings-menu"[\s\S]*?<\/div>/)[0];
    const boutons = [...menu.matchAll(/<button id="([\w-]+)"/g)].map(m => m[1]);
    assert.match(lire('js/sync-ui.js'), /b\.id = 'btn-sync'/);
    const stylees = css.match(/:root \.header-util \.settings-menu :is\(([^)]*)\) \{/)[1];
    for (const id of [...boutons, 'btn-sync']) assert.ok(stylees.includes(`#${id}`), id);
});

test('aucun jeton ne se définit par lui-même', () => {
    for (const f of fs.readdirSync(path.join(ROOT, 'css')).filter(f => f.endsWith('.css'))) {
        const css = fs.readFileSync(path.join(ROOT, 'css', f), 'utf8');
        assert.deepEqual([...css.matchAll(/(--[\w-]+)\s*:\s*var\(\1\)/g)].map(m => m[0]), [], f);
    }
});
