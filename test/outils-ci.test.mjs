import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RACINE = new URL('../', import.meta.url);
const lire = (f) => fs.readFileSync(new URL(f, RACINE), 'utf8');
const lister = (d, fin) => fs.readdirSync(new URL(d, RACINE)).filter(f => f.endsWith(fin)).map(f => d + f);
const etapes = (yml) => yml.split(/\r?\n/).filter(l => !/^\s*#/.test(l)).join('\n').split(/\n(?=\s*- (?:name|uses|run|id):)/);
const VERROUILLES = ['.', 'dev/verif-code', 'dev/wrangler', 'dev/lighthouse'];

test('Audit 23/12, A-10 : la CI n’installe que des versions verrouillées, sans scripts d’installation ni secret à portée', () => {
    let installations = 0;
    for (const f of lister('.github/workflows/', '.yml')) {
        for (const etape of etapes(lire(f))) {
            assert.doesNotMatch(etape, /\bnpx\b|\bnpm (?:i|install|exec|x)\b/, `${f} : ${etape}`);
            const poses = etape.match(/npm ci[^\n]*/g) ?? [];
            installations += poses.length;
            for (const p of poses) assert.match(p, /--ignore-scripts/, `${f} : ${p}`);
            if (poses.length) assert.doesNotMatch(etape, /secrets\./, `${f} : ${etape}`);
        }
    }
    assert.ok(installations >= 4, `${installations} installations trouvées`);
});

test('Audit 23/12, A-10 : chaque outil a une version exacte et un verrou complet', () => {
    for (const d of VERROUILLES) {
        const { dependencies, devDependencies } = JSON.parse(lire(`${d}/package.json`));
        const { packages } = JSON.parse(lire(`${d}/package-lock.json`));
        const voulus = Object.entries({ ...dependencies, ...devDependencies });
        assert.ok(voulus.length, d);
        for (const [nom, version] of voulus) {
            assert.match(version, /^\d+\.\d+\.\d+$/, `${d} : ${nom} ${version}`);
            assert.equal(packages[`node_modules/${nom}`]?.version, version, `${d} : ${nom}`);
        }
        for (const [chemin, p] of Object.entries(packages)) {
            if (!chemin || p.inBundle) continue;
            assert.match(p.resolved ?? '', /^https:\/\/registry\.npmjs\.org\//, `${d} : ${chemin}`);
            assert.match(p.integrity ?? '', /^sha512-/, `${d} : ${chemin}`);
        }
    }
});

test('Audit 23/12, A-10 : les scripts lancent les outils verrouillés, jamais une version prise en ligne', () => {
    for (const f of lister('scripts/', '.mjs')) assert.doesNotMatch(lire(f), /\bnpx\b|(?:wrangler|lighthouse|esbuild|basic-ftp)@/, f);
});

test('Audit 23/12, A-10 : un outil absent, ou d’une autre version que le verrou, est à réinstaller', async () => {
    const { outilAJour } = await import('../scripts/outil-verrouille.mjs');
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'prevol-outil-'));
    try {
        const poser = (version) => {
            fs.mkdirSync(path.join(dossier, 'node_modules', 'outil'), { recursive: true });
            fs.writeFileSync(path.join(dossier, 'node_modules', 'outil', 'package.json'), JSON.stringify({ version }));
        };
        assert.equal(outilAJour(dossier, 'outil'), false);
        fs.writeFileSync(path.join(dossier, 'package.json'), JSON.stringify({ dependencies: { outil: '1.2.3' } }));
        assert.equal(outilAJour(dossier, 'outil'), false);
        poser('1.2.2');
        assert.equal(outilAJour(dossier, 'outil'), false);
        poser('1.2.3');
        assert.equal(outilAJour(dossier, 'outil'), true);
        assert.equal(outilAJour(dossier, 'autre'), false);
    } finally { fs.rmSync(dossier, { recursive: true, force: true }); }
});

test('Audit 23/12, A-08 : basic-ftp et jsPDF ne redescendent pas sous les versions corrigées', () => {
    const auMoins = (version, minimum) => version.localeCompare(minimum, 'en', { numeric: true }) >= 0;
    assert.equal(auMoins('6.2.10', '6.2.6'), true);
    assert.equal(auMoins('6.2.3', '6.2.6'), false);
    const ftp = JSON.parse(lire('package.json')).devDependencies['basic-ftp'];
    assert.ok(auMoins(ftp, '6.2.6'), `basic-ftp ${ftp}`);
    const jspdf = lire('vendor/jspdf.umd.min.js').match(/^ \* Version (\d+\.\d+\.\d+) /m)?.[1];
    assert.ok(jspdf && auMoins(jspdf, '4.2.1'), `jsPDF ${jspdf}`);
});
