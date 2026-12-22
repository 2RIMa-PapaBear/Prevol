const HEURE_MS = 3600e3;
export const HORIZON_H = 12;
export const ZONE_NUAGES = { sud: 41, nord: 51.5, ouest: -6, est: 10 };
export const ETAGES_NUAGES = [
    { id: 'haut', cle: 'nuagesHaut', parametre: 5, teinte: [225, 80, 145], opacite: 0.26 },
    { id: 'moyen', cle: 'nuagesMoyen', parametre: 4, teinte: [139, 92, 246], opacite: 0.32 },
    { id: 'bas', cle: 'nuagesBas', parametre: 3, teinte: [51, 65, 85], opacite: 0.55 },
];
const CATEGORIE_NUAGES = 6;
const COUVERTURE_MIN = 10;

export function heuresProposees(maintenant) {
    const debut = Math.floor(maintenant / HEURE_MS) * HEURE_MS;
    return Array.from({ length: HORIZON_H + 1 }, (_, i) => debut + i * HEURE_MS);
}

export const heureRelais = (ms) => new Date(ms).toISOString().slice(0, 13) + 'Z';
export const heureZ = (ms) => new Date(ms).toISOString().slice(11, 16) + ' Z';

export function heuresEncadrantes(ms) {
    const debut = Math.floor(ms / HEURE_MS) * HEURE_MS;
    return ms === debut ? [debut] : [debut, debut + HEURE_MS];
}

export function heuresCouvrantes(debutMs, finMs) {
    const premiere = heuresEncadrantes(debutMs)[0], derniere = heuresEncadrantes(finMs).at(-1);
    return Array.from({ length: (derniere - premiere) / HEURE_MS + 1 }, (_, i) => premiere + i * HEURE_MS);
}

export function heureLaPlusProche(ms, heures) {
    return heures.reduce((a, b) => (Math.abs(b - ms) < Math.abs(a - ms) ? b : a));
}

export function champAlInstant([avant, apres], ms) {
    if (!apres) return avant;
    const part = (ms - avant.echeance) / (apres.echeance - avant.echeance);
    return {
        ...avant,
        calcul: Math.min(avant.calcul, apres.calcul),
        valeurs: avant.valeurs.map((v, i) => v * (1 - part) + apres.valeurs[i] * part),
    };
}

export function champAttendu(champ, etage, heureMs) {
    return champ.categorie === CATEGORIE_NUAGES && champ.parametre === etage.parametre && champ.echeance === heureMs;
}

export function couverture(champ, lat, lon) {
    const x = (lon - champ.ouest) / champ.pasLon, y = (champ.nord - lat) / champ.pasLat;
    if (!(x >= 0 && y >= 0 && x <= champ.ni - 1 && y <= champ.nj - 1)) return NaN;
    const x0 = Math.min(Math.floor(x), champ.ni - 2), y0 = Math.min(Math.floor(y), champ.nj - 2);
    const fx = x - x0, fy = y - y0, i = y0 * champ.ni + x0, v = champ.valeurs;
    const v1 = v[i] * (1 - fx) + v[i + 1] * fx, v2 = v[i + champ.ni] * (1 - fx) + v[i + champ.ni + 1] * fx;
    return Math.max(0, Math.min(100, v1 * (1 - fy) + v2 * fy));
}

export function opaciteNuages(pourcent, maximum) {
    return pourcent >= COUVERTURE_MIN ? maximum * pourcent / 100 : 0;
}

const lonPixel = (px, monde) => px / monde * 360 - 180;
const latPixel = (py, monde) => Math.atan(Math.sinh(Math.PI * (1 - 2 * py / monde))) * 180 / Math.PI;

export function peindreTuile(couches, { x, y, z }, taille) {
    const monde = taille * 2 ** z;
    const pixels = new Uint8ClampedArray(taille * taille * 4);
    const lons = Array.from({ length: taille }, (_, i) => lonPixel(x * taille + i + 0.5, monde));
    for (let j = 0, o = 0; j < taille; j++) {
        const lat = latPixel(y * taille + j + 0.5, monde);
        for (let i = 0; i < taille; i++, o += 4) {
            let r = 0, v = 0, b = 0, alpha = 0;
            for (const { champ, teinte, opacite } of couches) {
                const a = opaciteNuages(couverture(champ, lat, lons[i]), opacite);
                if (!a) continue;
                r = teinte[0] * a + r * (1 - a);
                v = teinte[1] * a + v * (1 - a);
                b = teinte[2] * a + b * (1 - a);
                alpha = a + alpha * (1 - a);
            }
            if (!alpha) continue;
            pixels[o] = r / alpha;
            pixels[o + 1] = v / alpha;
            pixels[o + 2] = b / alpha;
            pixels[o + 3] = alpha * 255;
        }
    }
    return pixels;
}

export function legendeHeure({ heureMs, champs, enCours, absents, radar = false }, tr) {
    const noms = (etages) => etages.map(e => tr[e.cle]).join(', ');
    const parties = radar ? [] : [heureZ(heureMs)];
    if (champs.length) parties.push(tr.nuagesSource.replace('{calcul}', heureZ(Math.min(...champs.map(c => c.calcul)))));
    if (enCours.length) parties.push(tr.nuagesCharge);
    if (absents.length) parties.push(tr.nuagesAbsents.replace('{etages}', noms(absents)));
    return parties.join(' · ');
}
