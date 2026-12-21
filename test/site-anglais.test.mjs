import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES, SITE, adresse, versionAnglaise } from '../scripts/seo-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const FRANCAISES = PAGES.map(p => p.file).filter(f => f !== 'index.html' && f !== 'notice-en.html' && !f.startsWith('en/'));
const corps = (html) => html.slice(html.indexOf('<body')).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<span class="langue">[\s\S]*?<\/a>(?:<span[^>]*>EN<\/span>)?<\/span>/, '');
const blocs = (html) => [...corps(html).matchAll(/<(h[1-6]|section|table|tr|t[dh]|ul|ol|li|p|img|figure|details|form|textarea)\b/g)].map(m => m[1]).join(' ');

test('chaque page publique existe en français et en anglais, même structure, reliées dans les deux sens', () => {
    for (const fr of FRANCAISES) {
        const en = versionAnglaise(fr);
        assert.ok(PAGES.some(p => p.file === en), `${en} absent de PAGES`);
        const [h, e] = [lire(fr), lire(en)];
        assert.match(e, /<html lang="en"/, en);
        if (fr !== 'notice-fr.html') assert.equal(blocs(e), blocs(h), `${en} : structure différente de ${fr}`);
        for (const [f, html] of [[fr, h], [en, e]]) {
            assert.ok(html.includes(`<link rel="alternate" hreflang="fr" href="${adresse(fr)}">`), `${f} : hreflang fr`);
            assert.ok(html.includes(`<link rel="alternate" hreflang="en" href="${adresse(en)}">`), `${f} : hreflang en`);
            assert.ok(html.includes(`<link rel="canonical" href="${adresse(f)}">`), `${f} : canonique`);
            assert.match(html, /js\/langue-site\.js/, f);
        }
        const versEn = h.match(/href="([^"]+)" hreflang="en" lang="en" data-langue="en"/)?.[1];
        const versFr = e.match(/href="([^"]+)" hreflang="fr" lang="fr" data-langue="fr"/)?.[1];
        assert.equal(path.posix.join(path.posix.dirname(fr), versEn ?? ''), en, `${fr} : bouton EN`);
        assert.equal(path.posix.join(path.posix.dirname(en), versFr ?? ''), fr, `${en} : bouton FR`);
    }
});

test('les pages anglaises restent en anglais : liens vers les pages traduites, aucune phrase française', () => {
    for (const { file } of PAGES.filter(p => p.file.startsWith('en/'))) {
        const html = lire(file);
        const versFrancais = [...html.matchAll(/<a\b[^>]*href="\.\.\/((?:guide-|accueil|installer|mentions|confidentialite|notice-fr)[^"]*)"[^>]*>/g)].filter(m => !/hreflang="fr"/.test(m[0]));
        assert.deepEqual(versFrancais.map(m => m[1]), [], file);
        const texte = corps(html).replace(/<[^>]+>/g, ' ');
        assert.doesNotMatch(texte, /\b(?:vous|votre|avec|pour|sont|cette|dans)\b/i, file);
    }
    assert.equal(adresse('en/index.html'), `${SITE}en/`);
});
