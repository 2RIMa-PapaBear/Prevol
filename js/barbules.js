const HAMPE = 26;
const ENVERGURE = 12;
const PENTE = 5;
const ECART = 6;
const FANION = 8;
const RAYON_CALME = 5;
const HALO = 'rgb(0 0 0 / 0.85)';

export const couleurVent = (kt) => kt < 10 ? '#94A3B8' : kt < 20 ? '#4ADE80' : kt < 30 ? '#F59E0B' : '#EF4444';

export function composerBarbule(kt) {
    const arrondi = Math.round(kt / 5) * 5;
    return {
        calme: arrondi === 0,
        fanions: Math.floor(arrondi / 50),
        longues: Math.floor((arrondi % 50) / 10),
        demi: arrondi % 10 === 5,
    };
}

export function tracerBarbule(kt, lat = 45) {
    const { calme, fanions, longues, demi } = composerBarbule(kt);
    if (calme) return { cercle: RAYON_CALME, traits: [], fanions: [] };
    const cote = lat < 0 ? -1 : 1;
    const hauteur = Math.max(HAMPE, fanions * FANION + (longues + (demi ? 1 : 0)) * ECART + 8);
    const traits = [[0, 0, 0, -hauteur]], triangles = [];
    let y = -hauteur;
    for (let i = 0; i < fanions; i++, y += FANION) triangles.push([[0, y], [cote * ENVERGURE, y], [0, y + FANION]]);
    if (fanions) y += PENTE;
    else if (!longues) y += ECART;
    const plume = (longueur) => {
        traits.push([0, y, cote * longueur, y - PENTE * longueur / ENVERGURE]);
        y += ECART;
    };
    for (let i = 0; i < longues; i++) plume(ENVERGURE);
    if (demi) plume(ENVERGURE / 2);
    return { cercle: 0, traits, fanions: triangles };
}

export function positionVitesse(angleDeg, kt) {
    if (composerBarbule(kt).calme) return { x: 0, y: 14 };
    const a = angleDeg * Math.PI / 180;
    return { x: -Math.sin(a) * 15, y: Math.cos(a) * 12 };
}

export function dessinerBarbule(ctx, { x, y, dir, speedKt, lat }, capCarte = 0) {
    const angle = dir + capCarte, couleur = couleurVent(speedKt);
    const { cercle, traits, fanions } = tracerBarbule(speedKt, lat);
    ctx.save();
    ctx.translate(x, y);
    ctx.save();
    ctx.rotate(angle * Math.PI / 180);
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const [teinte, epaisseur] of [[HALO, 4], [couleur, 2]]) {
        ctx.strokeStyle = ctx.fillStyle = teinte;
        ctx.lineWidth = epaisseur;
        ctx.beginPath();
        for (const [x1, y1, x2, y2] of traits) { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
        for (const [a, b, c] of fanions) { ctx.moveTo(...a); ctx.lineTo(...b); ctx.lineTo(...c); ctx.closePath(); }
        if (cercle) { ctx.moveTo(cercle, 0); ctx.arc(0, 0, cercle, 0, 2 * Math.PI); }
        ctx.stroke();
        if (fanions.length) ctx.fill();
    }
    ctx.restore();
    const texte = positionVitesse(angle, speedKt);
    ctx.font = "700 12px 'DM Mono', monospace";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = HALO;
    ctx.fillStyle = couleur;
    ctx.strokeText(String(speedKt), texte.x, texte.y);
    ctx.fillText(String(speedKt), texte.x, texte.y);
    ctx.restore();
}

const ZOOM_REPERE = 6;
const PAS_LON = 1.2;
const PAS_LAT = 0.8;
const LATITUDE_SERREE = 35;

function graduations(debut, fin, pas) {
    const out = [];
    for (let k = Math.ceil(debut / pas - 1e-9); k * pas <= fin + 1e-9; k++) out.push(+(k * pas).toFixed(6));
    return out;
}

export function grilleVent({ sud, ouest, nord, est }, zoom, maximum = 240) {
    if (!(nord > sud) || !(est > ouest)) return [];
    const pasLat = Math.abs(sud + nord) / 2 > LATITUDE_SERREE ? PAS_LAT : PAS_LON;
    for (let echelle = 2 ** (ZOOM_REPERE - Math.round(zoom)); ; echelle *= 2) {
        const lats = graduations(sud, nord, pasLat * echelle), lons = graduations(ouest, est, PAS_LON * echelle);
        if (lats.length * lons.length <= maximum) return lats.flatMap(lat => lons.map(lon => ({ lat, lon })));
    }
}

export function delaiBudget(journal, cout, maintenant, plafond = 360) {
    const recents = journal.filter(j => maintenant - j.ms < 60e3);
    let total = recents.reduce((somme, j) => somme + j.cout, 0);
    if (!recents.length || total + cout <= plafond) return 0;
    const liberant = recents.find(j => (total -= j.cout) + cout <= plafond) ?? recents.at(-1);
    return liberant.ms + 60e3 - maintenant;
}
