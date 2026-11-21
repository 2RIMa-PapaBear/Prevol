// Diagramme « Température / Point de rosée » de l'AESA (Piston Engine Icing), repris par la FFA
// (docs/2022-12-RP Temps d'hiver.pdf), redessiné en SVG à partir des zones de carb-icing.js.
// Même présentation que l'original : température en abscisse, point de rosée sur l'axe de droite,
// même échelle sur les deux axes, droite de saturation « Nuages / brouillard », lignes d'humidité
// relative, zones bleue, verte, jaune et orange. Sans DOM : renvoie une chaîne SVG.
// Les couleurs des zones sont celles du diagramme ; le reste suit le thème par les classes cic-* de style.css.
import { ZONES_GIVRAGE_CARBU, evaluateCarbIcing } from './carb-icing.js';

export const COULEURS_ZONES_CARBU = {
    serious: '#1A7BF2',
    moderate: '#12A82E',
    descent: '#F7E70F',
    light: '#F57C12',
};

// Bornes du tracé en °C (axe T de −20 à +40, axe Td de −20 à +32, comme l'original).
const T_MIN = -20, T_MAX = 40, TD_MIN = -20, TD_MAX = 32;
const ECH = 9;               // pixels par degré, identique sur les deux axes
const MG = { g: 14, d: 74, h: 12, b: 48 };
const L = (T_MAX - T_MIN) * ECH, H = (TD_MAX - TD_MIN) * ECH;
const _x = t => MG.g + (t - T_MIN) * ECH;
const _y = td => MG.h + (TD_MAX - td) * ECH;
const _r = v => Math.round(v * 10) / 10;
const _pt = (t, td) => `${_r(_x(t))},${_r(_y(td))}`;

// Point de rosée pour une humidité relative donnée (formule de Magnus, sur l'eau).
export function pointDeRoseePourHumidite(t, hr) {
    const b = 17.62, c = 243.12;
    const g = Math.log(hr / 100) + b * t / (c + t);
    return c * g / (b - g);
}

const TXT = {
    fr: {
        serious: ['Givrage sévère', '(quelle que soit la puissance)'],
        moderate: ['Givrage modéré (croisière)', 'Givrage sévère (puissance descente)'],
        descent: ['Givrage sévère', '(puissance descente)'],
        light: ['Givrage léger', '(puissance croisière et descente)'],
        axeT: 'TEMPÉRATURE °C', axeTd: 'POINT DE ROSÉE °C', nuages: 'NUAGES / BROUILLARD', hr: 'HUMIDITÉ RELATIVE',
        hors: 'hors échelle',
    },
    en: {
        serious: ['Serious icing', '(any power)'],
        moderate: ['Moderate icing (cruise power)', 'Serious icing (descent power)'],
        descent: ['Serious icing', '(descent power)'],
        light: ['Light icing', '(cruise or descent power)'],
        axeT: 'TEMPERATURE °C', axeTd: 'DEW POINT °C', nuages: 'CLOUD / FOG', hr: 'RELATIVE HUMIDITY',
        hors: 'off scale',
    },
};

function _polygone(bords) {
    const bas = bords.map(([t, b]) => _pt(t, b));
    const haut = bords.slice().reverse().map(([t, , h]) => _pt(t, h));
    return bas.concat(haut).join(' ');
}

const _signe = v => (v > 0 ? `+${v}` : `${v}`);

// t, td : situation à marquer (°C), ou null. lang : 'fr' | 'en'.
// Renvoie { svg, niveau, horsEchelle }.
export function carbIcingChartSvg({ t = null, td = null, lang = 'fr' } = {}) {
    const tx = TXT[lang] || TXT.fr;
    const W = MG.g + L + MG.d, HT = MG.h + H + MG.b;
    const p = [];
    p.push(`<svg class="cic-svg" viewBox="0 0 ${W} ${HT}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${tx.axeT} / ${tx.axeTd}">`);
    p.push(`<defs><clipPath id="cic-clip"><rect x="${MG.g}" y="${MG.h}" width="${L}" height="${H}"/></clipPath></defs>`);
    p.push(`<rect class="cic-fond" x="${MG.g}" y="${MG.h}" width="${L}" height="${H}"/>`);
    p.push('<g clip-path="url(#cic-clip)">');
    // Air sursaturé au-dessus de la droite de saturation : nuages / brouillard.
    p.push(`<polygon class="cic-nuages" points="${_pt(T_MIN, T_MIN)} ${_pt(TD_MAX, TD_MAX)} ${_pt(T_MIN, TD_MAX)}"/>`);
    // Quadrillage aux dizaines.
    for (let v = -10; v <= 30; v += 10) {
        p.push(`<line class="cic-grille" x1="${_x(v)}" y1="${MG.h}" x2="${_x(v)}" y2="${MG.h + H}"/>`);
        p.push(`<line class="cic-grille" x1="${MG.g}" y1="${_y(v)}" x2="${MG.g + L}" y2="${_y(v)}"/>`);
    }
    // Zones, de la moins sévère à la plus sévère : chacune recouvre la précédente, comme sur l'original.
    for (const z of ZONES_GIVRAGE_CARBU.slice().reverse()) {
        p.push(`<polygon class="cic-zone" data-zone="${z.level}" fill="${COULEURS_ZONES_CARBU[z.level]}" points="${_polygone(z.bords)}"/>`);
    }
    // Lignes d'humidité relative 80, 60, 40 et 20 %.
    const etiquettesHr = [];
    for (const hr of [80, 60, 40, 20]) {
        const pts = [];
        for (let t = T_MIN; t <= T_MAX; t += 1) {
            const d = pointDeRoseePourHumidite(t, hr);
            if (d >= TD_MIN - 2) pts.push([t, d]);
        }
        p.push(`<polyline class="cic-hr" points="${pts.map(([t, d]) => _pt(t, d)).join(' ')}"/>`);
        // Étiquette à l'entrée de la ligne par le bas du tracé, inclinée comme elle.
        let t0 = T_MIN;
        while (t0 < T_MAX && pointDeRoseePourHumidite(t0, hr) < TD_MIN + 1.5) t0 += 0.25;
        const d0 = pointDeRoseePourHumidite(t0, hr), d1 = pointDeRoseePourHumidite(t0 + 1, hr);
        const ang = -Math.atan2((d1 - d0) * ECH, ECH) * 180 / Math.PI;
        etiquettesHr.push(`<text class="cic-hr-txt" x="${_r(_x(t0))}" y="${_r(_y(d0))}" transform="rotate(${_r(ang)} ${_r(_x(t0))} ${_r(_y(d0))})" dy="-2">${hr} %</text>`);
    }
    p.push(...etiquettesHr);
    // Repères 0 °C : verticale T = 0 sous la saturation, horizontale Td = 0 à droite de la saturation.
    p.push(`<line class="cic-zero" x1="${_x(0)}" y1="${_y(0)}" x2="${_x(0)}" y2="${MG.h + H}"/>`);
    p.push(`<line class="cic-zero" x1="${_x(0)}" y1="${_y(0)}" x2="${MG.g + L}" y2="${_y(0)}"/>`);
    p.push('</g>');
    // Droite de saturation (100 %).
    p.push(`<line class="cic-satur" x1="${_x(T_MIN)}" y1="${_y(T_MIN)}" x2="${_x(TD_MAX)}" y2="${_y(TD_MAX)}"/>`);
    // Libellé au-dessus de la droite, au-delà de la zone bleue où tombent la plupart des points d'hiver.
    const xs = _x(17), ys = _y(17);
    p.push(`<text class="cic-satur-txt" x="${xs}" y="${ys}" transform="rotate(-45 ${xs} ${ys})" dy="-6">${tx.nuages}</text>`);
    const xh = _x(-17), yh = _y(-17);
    p.push(`<text class="cic-hr-titre" x="${xh}" y="${yh}" transform="rotate(-45 ${xh} ${yh})" dy="-6">${tx.hr} 100 %</text>`);
    // Cadre et axes : T en bas, Td à droite.
    p.push(`<rect class="cic-cadre" x="${MG.g}" y="${MG.h}" width="${L}" height="${H}"/>`);
    for (let v = -20; v <= 30; v += 10) {
        p.push(`<line class="cic-axe" x1="${_x(v)}" y1="${MG.h + H}" x2="${_x(v)}" y2="${MG.h + H + 5}"/>`);
        p.push(`<text class="cic-graduation" x="${_x(v)}" y="${MG.h + H + 18}" text-anchor="middle">${_signe(v)}</text>`);
        p.push(`<line class="cic-axe" x1="${MG.g + L}" y1="${_y(v)}" x2="${MG.g + L + 5}" y2="${_y(v)}"/>`);
        p.push(`<text class="cic-graduation" x="${MG.g + L + 9}" y="${_y(v)}" dy="4">${_signe(v)}</text>`);
    }
    p.push(`<text class="cic-axe-titre" x="${MG.g + L / 2}" y="${HT - 8}" text-anchor="middle">${tx.axeT}</text>`);
    const xa = MG.g + L + 56, ya = MG.h + H / 2;
    p.push(`<text class="cic-axe-titre" x="${xa}" y="${ya}" transform="rotate(90 ${xa} ${ya})" text-anchor="middle">${tx.axeTd}</text>`);
    // Légende, dans l'angle haut gauche comme sur l'original.
    ['serious', 'moderate', 'descent', 'light'].forEach((lvl, i) => {
        const y0 = MG.h + 12 + i * 34;
        p.push(`<rect class="cic-leg-case" x="${MG.g + 12}" y="${y0}" width="30" height="16" fill="${COULEURS_ZONES_CARBU[lvl]}"/>`);
        p.push(`<text class="cic-leg" x="${MG.g + 50}" y="${y0 + 8}">${tx[lvl][0]}</text>`);
        p.push(`<text class="cic-leg-sous" x="${MG.g + 50}" y="${y0 + 21}">${tx[lvl][1]}</text>`);
    });
    // Situation courante.
    let niveau = null, horsEchelle = false;
    if (Number.isFinite(t) && Number.isFinite(td)) {
        niveau = evaluateCarbIcing(t, td)?.level ?? null;
        const tc = Math.min(T_MAX, Math.max(T_MIN, t)), dc = Math.min(TD_MAX, Math.max(TD_MIN, td));
        horsEchelle = tc !== t || dc !== td;
        const x = _r(_x(tc)), y = _r(_y(dc));
        p.push(`<g class="cic-point" data-t="${t}" data-td="${td}">`);
        p.push(`<line class="cic-guide" x1="${x}" y1="${y}" x2="${x}" y2="${MG.h + H}"/>`);
        p.push(`<line class="cic-guide" x1="${x}" y1="${y}" x2="${MG.g + L}" y2="${y}"/>`);
        p.push(`<circle class="cic-point-halo" cx="${x}" cy="${y}" r="11"/>`);
        p.push(`<circle class="cic-point-disque" cx="${x}" cy="${y}" r="6"/>`);
        const aDroite = tc < 22;
        const etiq = `T ${_signe(t)} / Td ${_signe(td)}${horsEchelle ? ` (${tx.hors})` : ''}`;
        p.push(`<text class="cic-point-txt" x="${aDroite ? x + 16 : x - 16}" y="${y + 22}" text-anchor="${aDroite ? 'start' : 'end'}">${etiq}</text>`);
        p.push('</g>');
    }
    p.push('</svg>');
    return { svg: p.join(''), niveau, horsEchelle };
}
