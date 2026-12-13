import { anneauxExterieurs, _limitFt } from './espaces-decodage.js';
import { destinationPoint } from './geo.js';
import { profondeurBrute } from './manche-a-air.js';

const KM_PAR_DEGRE = 111.195;
const KM_PAR_NM = 1.852;
const KM_PAR_FT = 0.0003048;
const SOMMETS_CERCLE = 48;
export const ELEVATION_VUE_COUPE = 40;
export const LIGNE_TEXTE_PX = 15;

export function repereLocal(lat0, lon0) {
    const kx = KM_PAR_DEGRE * Math.cos(lat0 * Math.PI / 180);
    return {
        versXY: (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * KM_PAR_DEGRE],
        versLatLon: (x, y) => ({ lat: lat0 + y / KM_PAR_DEGRE, lon: lon0 + x / kx }),
    };
}

export function hauteurScene(ft, exag) {
    return ft * KM_PAR_FT * exag;
}

export function decouperConvexe(polygone, fenetre) {
    let sortie = polygone;
    const n = fenetre.length;
    for (let i = 0; i < n && sortie.length; i++) {
        const a = fenetre[i], b = fenetre[(i + 1) % n];
        const cote = p => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        const entree = sortie;
        sortie = [];
        for (let j = 0; j < entree.length; j++) {
            const p = entree[j], q = entree[(j + 1) % entree.length];
            const cp = cote(p), cq = cote(q);
            if (cp >= 0) sortie.push(p);
            if ((cp >= 0) !== (cq >= 0)) {
                const t = cp / (cp - cq);
                sortie.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
            }
        }
    }
    return sortie.length < 3 ? [] : sortie;
}

function rayonKm(as) {
    return typeof as.radius?.value === 'number' ? as.radius.value : 5;
}

function cercleEnGeometrie(as) {
    const [lon, lat] = as.geometry.coordinates;
    const anneau = [];
    for (let i = 0; i < SOMMETS_CERCLE; i++) {
        const p = destinationPoint(lat, lon, (i / SOMMETS_CERCLE) * 360, rayonKm(as) / KM_PAR_NM);
        anneau.push([p.lon, p.lat]);
    }
    anneau.push(anneau[0]);
    return { type: 'Polygon', coordinates: [anneau] };
}

export function anneauxEspace(as, repere) {
    const g = as?.geometry;
    if (!g) return [];
    const geometrie = g.type === 'Point' && Array.isArray(g.coordinates)
        ? cercleEnGeometrie(as)
        : g;
    return anneauxExterieurs(geometrie).map(anneau => {
        const pts = anneau.map(([lon, lat]) => repere.versXY(lat, lon));
        const premier = pts[0], dernier = pts[pts.length - 1];
        if (pts.length > 1 && premier[0] === dernier[0] && premier[1] === dernier[1]) pts.pop();
        return pts;
    });
}

export function limitesEspaceFt(as, solFt) {
    const bas = _limitFt(as?.lowerLimit ?? as?.lower);
    const haut = _limitFt(as?.upperLimit ?? as?.upper);
    if (bas == null || haut == null) return null;
    const sol = Number.isFinite(solFt) ? solFt : 0;
    const basFt = (as.lowerLimit ?? as.lower).ref === 'ASFC' ? bas + sol : bas;
    const hautFt = (as.upperLimit ?? as.upper).ref === 'ASFC' ? haut + sol : haut;
    return hautFt > basFt ? { bas: basFt, haut: hautFt } : null;
}

export function prisme(contour, basZ, hautZ) {
    const pts = contour.slice();
    if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
    const zBas = typeof basZ === 'function' ? basZ : () => basZ;
    const bas = pts.map(([x, y]) => [x, y, zBas(x, y)]);
    const haut = pts.map(([x, y]) => [x, y, hautZ]);
    const faces = [];
    for (let i = 0; i < pts.length; i++) {
        const j = (i + 1) % pts.length;
        faces.push([bas[i], bas[j], haut[j], haut[i]]);
    }
    const dessous = bas.slice().reverse();
    faces.push(haut, dessous);
    return { faces, dessus: haut, dessous };
}

export function grilleRelief(nx, ny, coin, pasX, pasY, altitudesKm) {
    const sommets = [];
    for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
            sommets.push([
                coin[0] + i * pasX[0] + j * pasY[0],
                coin[1] + i * pasX[1] + j * pasY[1],
                altitudesKm[j * nx + i],
            ]);
        }
    }
    const facettes = [];
    for (let j = 0; j < ny - 1; j++) {
        for (let i = 0; i < nx - 1; i++) {
            const coins = [sommets[j * nx + i], sommets[j * nx + i + 1], sommets[(j + 1) * nx + i + 1], sommets[(j + 1) * nx + i]];
            const moyenneKm = coins.reduce((s, c) => s + c[2], 0) / 4;
            facettes.push({ coins, altMoyFt: moyenneKm / KM_PAR_FT });
        }
    }
    return { sommets, facettes };
}

export function trierFaces(faces, cam) {
    return faces
        .map(f => ({ ...f, profondeur: f.points3D.reduce((s, p) => s + profondeurBrute(p, cam), 0) / f.points3D.length }))
        .sort((a, b) => b.profondeur - a.profondeur);
}
