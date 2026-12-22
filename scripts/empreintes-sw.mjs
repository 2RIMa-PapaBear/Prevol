import crypto from 'node:crypto';

const RE = /const EMPREINTES = \{[^}]*\};/;

export const empreinte = (contenu) => crypto.createHash('sha256').update(contenu).digest('hex').slice(0, 16);

export function poserEmpreintes(sw, lireFichier) {
    if (!RE.test(sw)) throw new Error('constante EMPREINTES introuvable dans sw.js');
    const liste = sw.match(/const PRECACHE = \[([\s\S]*?)\];/);
    if (!liste) throw new Error('constante PRECACHE introuvable dans sw.js');
    const fichiers = [...liste[1].matchAll(/'((?:js|css|vendor)\/[^'?]+)'/g)].map((m) => m[1]);
    const table = Object.fromEntries(fichiers.map((f) => [f, empreinte(lireFichier(f))]));
    return sw.replace(RE, () => `const EMPREINTES = ${JSON.stringify(table)};`);
}
