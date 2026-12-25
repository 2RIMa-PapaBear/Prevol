import { ATTENTE_MAX, envoiValide, jourUtc, lundiDe, premierDuMois } from '../js/compteur-core.js';
import { reseauClient } from './reseau.mjs';
import { sha256Hex } from './sync.mjs';

export const ENVOIS_PAR_JOUR = 200;
export const RETARD_MAX_JOURS = 62;
export const CONSERVATION_MOIS = 25;
const CORPS_MAX = 4096;

const vide = (code) => new Response(null, { status: code, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

export function limiteConservation(ms) {
    const d = new Date(ms);
    return jourUtc(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - CONSERVATION_MOIS, 1));
}

function envoisRetenus(envois, ms) {
    const min = jourUtc(ms - RETARD_MAX_JOURS * 86400000);
    const max = jourUtc(ms + 86400000);
    return [...new Map(envois.filter(e => e.jour >= min && e.jour <= max).map(e => [e.jour, e])).values()];
}

export const lignesFidelite = (envois, ms) => envoisRetenus(envois, ms).filter(e => e.mois && e.arrivee)
    .map(e => ({ arrivee: e.arrivee, mois: premierDuMois(e.jour) }));

export function lignesACompter(envois, ms) {
    return envoisRetenus(envois, ms).flatMap(e => {
        const mode = e.installee ? 'installee' : 'navigateur';
        return [
            { type: 'jour', debut: e.jour, mode },
            ...(e.semaine ? [{ type: 'semaine', debut: lundiDe(e.jour), mode }] : []),
            ...(e.mois ? [{ type: 'mois', debut: premierDuMois(e.jour), mode }] : []),
        ];
    });
}

async function lireEnvois(request) {
    if (Number(request.headers.get('Content-Length')) > CORPS_MAX) return { code: 413 };
    const texte = await request.text();
    if (texte.length > CORPS_MAX) return { code: 413 };
    let envois;
    try { envois = JSON.parse(texte)?.envois; } catch { return { code: 400 }; }
    if (!Array.isArray(envois) || !envois.length || envois.length > ATTENTE_MAX || !envois.every(envoiValide)) return { code: 400 };
    return { envois };
}

async function sousLaLimite(db, adresse, nombre, minute) {
    const finDuJour = (Math.floor(minute / 1440) + 1) * 1440;
    const reseau = await sha256Hex('prevol-compteur|jour|' + reseauClient(adresse));
    const { results } = await db.prepare(
        `INSERT INTO debit (ip, minute, n) VALUES (?1, ?2, ?3)
         ON CONFLICT(ip, minute) DO UPDATE SET n = n + ?3 WHERE debit.n + ?3 <= ?4 RETURNING n`,
    ).bind(reseau, finDuJour, nombre, ENVOIS_PAR_JOUR).all();
    return results.length > 0;
}

export async function traiterCompteur(request, db, { maintenant = Date.now } = {}) {
    if (request.method !== 'POST') return vide(405);
    if (request.headers.get('Origin') !== new URL(request.url).origin) return vide(403);
    try {
        const { envois, code } = await lireEnvois(request);
        if (code) return vide(code);
        const ms = maintenant();
        const lignes = lignesACompter(envois, ms);
        if (!lignes.length) return vide(204);
        const minute = Math.floor(ms / 60000);
        if (!await sousLaLimite(db, request.headers.get('CF-Connecting-IP'), envois.length, minute)) return vide(429);
        await db.batch([
            ...lignes.map(l => db.prepare(
                'INSERT INTO compteur (type, debut, mode, n) VALUES (?, ?, ?, 1) ON CONFLICT(type, debut, mode) DO UPDATE SET n = n + 1',
            ).bind(l.type, l.debut, l.mode)),
            ...lignesFidelite(envois, ms).map(l => db.prepare(
                'INSERT INTO fidelite (arrivee, mois, n) VALUES (?, ?, 1) ON CONFLICT(arrivee, mois) DO UPDATE SET n = n + 1',
            ).bind(l.arrivee, l.mois)),
            db.prepare('DELETE FROM compteur WHERE debut < ?').bind(limiteConservation(ms)),
            db.prepare('DELETE FROM fidelite WHERE mois < ?').bind(limiteConservation(ms)),
            db.prepare('DELETE FROM debit WHERE minute < ?').bind(minute),
        ]);
        return vide(204);
    } catch (e) {
        console.error('prevol-compteur : ' + (e?.message ?? e));
        return vide(503);
    }
}
