#!/usr/bin/env node
// Base des immatriculations (OpenSky Network, toutes nationalités) → data/immat/<2 car.>.json.
// npm run immat                 : télécharge la dernière base « aircraft-database-complete » publiée
// npm run immat -- fichier.csv  : relit un CSV déjà téléchargé
// Une tranche par les deux premiers caractères de l'immatriculation sans tiret (F-GABC → FG.json ;
// trois pour les N américains et les C canadiens),
// chargée à la demande par js/immat.js : rien n'est précaché.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fichesOpenSky } from './lib/opensky-csv.mjs';
import { trancheImmat, fichierTranche } from '../js/immat.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SORTIE = path.join(ROOT, 'data', 'immat');
const S3 = 'https://s3.opensky-network.org/data-samples';

async function derniereBase() {
    const r = await fetch(`${S3}?list-type=2&prefix=metadata/aircraft-database-complete-`);
    if (!r.ok) throw new Error(`liste OpenSky : HTTP ${r.status}`);
    const cles = [...(await r.text()).matchAll(/<Key>([^<]+\.csv)<\/Key>/g)].map(m => m[1]).sort();
    if (!cles.length) throw new Error('aucune base OpenSky publiée');
    return cles.at(-1);
}

async function main() {
    const arg = process.argv[2];
    let texte, source;
    if (arg) {
        texte = fs.readFileSync(arg, 'utf8');
        source = path.basename(arg);
    } else {
        const cle = await derniereBase();
        console.log(`Téléchargement ${cle}…`);
        const r = await fetch(`${S3}/${cle}`);
        if (!r.ok) throw new Error(`base OpenSky : HTTP ${r.status}`);
        texte = await r.text();
        source = path.basename(cle);
    }
    const date = source.match(/(\d{4}-\d{2})/)?.[1] || '';
    const fiches = fichesOpenSky(texte);
    if (fiches.size < 100000) throw new Error(`base OpenSky trop petite (${fiches.size} fiches) : fichier tronqué ?`);

    const tranches = new Map();
    for (const [cle, f] of [...fiches].sort(([a], [b]) => a.localeCompare(b))) {
        const t = trancheImmat(cle);
        if (!/^[A-Z0-9]{2,3}$/.test(t)) continue;
        if (!tranches.has(t)) tranches.set(t, {});
        const r = [f.immat, f.type, f.constructeur, f.modele];
        while (r.length > 2 && !r.at(-1)) r.pop();
        tranches.get(t)[cle] = r;
    }

    fs.rmSync(SORTIE, { recursive: true, force: true });
    fs.mkdirSync(SORTIE, { recursive: true });
    let octets = 0;
    for (const [t, liste] of tranches) {
        const json = JSON.stringify({ source: `OpenSky Network ${date}`.trim(), fiches: liste });
        fs.writeFileSync(path.join(ROOT, fichierTranche(t)), json);
        octets += json.length;
    }
    fs.writeFileSync(path.join(SORTIE, 'index.json'), JSON.stringify({
        source: 'OpenSky Network — aircraft database', fichier: source, date, fiches: fiches.size,
        tranches: [...tranches.keys()],
    }));
    console.log(`${fiches.size} immatriculations, ${tranches.size} tranches, ${(octets / 1e6).toFixed(1)} Mo → data/immat/`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
