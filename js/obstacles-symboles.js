// Légende SCAN OACI 2026, obstacles : seuls ceux de 300 ft sol et plus sont représentés ; symbole « élevé » à
// partir de 500 ft sol, double pour un groupe, rayons s'il est balisé de nuit ; étiquette : altitude du sommet
// en gras italique, hauteur sol entre parenthèses (ft).
export const OBSTACLE_SEUIL_FT = 300;
export const OBSTACLE_ELEVE_FT = 500;
export const OBSTACLE_VB = { x: 0, y: 0, w: 24, h: 32, cx: 12, cy: 30 };
export const CABLE_VB = { x: 0, y: 12, w: 24, h: 16, cx: 12, cy: 20 };
export const FEU_VB = { x: 0, y: 0, w: 20, h: 20, cx: 10, cy: 10 };

export const obstacleRepresente = (o) => Number.isFinite(o?.hFt) && o.hFt >= OBSTACLE_SEUIL_FT;

export function symboleObstacle(o) {
    const forme = o.cat === 0 ? 'eolienne' : /^c[âa]ble/i.test(o.type || '') ? 'cable' : 'obstacle';
    return { forme, eleve: (o.hFt ?? 0) >= OBSTACLE_ELEVE_FT, groupe: !!o.grp, balise: !!o.lgt };
}

export function etiquettesObstacle(o) {
    return {
        sommet: Number.isFinite(o?.elevFt) ? String(Math.round(o.elevFt)) : null,
        hauteur: Number.isFinite(o?.hFt) ? `(${Math.round(o.hFt)})` : null,
    };
}

const _f = (v) => +v.toFixed(2);

function _rayons(x, y, c) {
    return [-90, -30, -150].map((a) => {
        const r = a * Math.PI / 180;
        return `<path d="M${_f(x + Math.cos(r) * 3)} ${_f(y + Math.sin(r) * 3)} L${_f(x + Math.cos(r) * 7)} ${_f(y + Math.sin(r) * 7)}" fill="none" stroke="${c}" stroke-width="1.4" stroke-linecap="round"/>`;
    }).join('');
}

function _pic(dx, eleve, demi, c) {
    const x = 12 + dx, haut = eleve ? 7 : 15;
    const d = eleve
        ? `M${_f(x - demi)} 30 L${_f(x - 0.9)} 15 L${x} ${haut} L${_f(x + 0.9)} 15 L${_f(x + demi)} 30`
        : `M${_f(x - demi)} 30 L${x} ${haut} L${_f(x + demi)} 30`;
    return { haut, x, svg: `<path d="${d}" fill="none" stroke="${c}" stroke-width="1.9" stroke-linecap="round"/><path d="M${_f(x - 1.6)} 30 L${_f(x + 1.6)} 30" fill="none" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/>` };
}

export function obstacleTraces(sym, c) {
    if (sym.forme === 'eolienne') {
        const pale = (a) => {
            const r = a * Math.PI / 180, ex = 12 + Math.cos(r) * 8, ey = 16 + Math.sin(r) * 8, px = -Math.sin(r) * 1.4, py = Math.cos(r) * 1.4;
            return `<path d="M12 16 L${_f(ex + px)} ${_f(ey + py)} L${_f(ex)} ${_f(ey)} Z" fill="${c}"/>`;
        };
        return `<path d="M12 30 L12 16 M9.5 30 L14.5 30" fill="none" stroke="${c}" stroke-width="1.9" stroke-linecap="round"/>`
            + [-90, 30, 150].map(pale).join('')
            + `<circle cx="12" cy="16" r="1.7" fill="#ffffff"/><circle cx="12" cy="16" r="1.7" fill="none" stroke="${c}" stroke-width="1.2"/>`;
    }
    if (sym.forme === 'cable') {
        return `<path d="M1 20 Q3.75 15 6.5 20 Q9.25 25 12 20 Q14.75 15 17.5 20 Q20.25 25 23 20" fill="none" stroke="${c}" stroke-width="1.6" stroke-linecap="round"/>`;
    }
    const pics = sym.groupe ? [_pic(-4, sym.eleve, 3.6, c), _pic(4, sym.eleve, 3.6, c)] : [_pic(0, sym.eleve, 5, c)];
    return pics.map((p) => p.svg + (sym.balise ? _rayons(p.x, p.haut, c) : '')).join('');
}

export function vbObstacle(sym) {
    return sym.forme === 'cable' ? CABLE_VB : OBSTACLE_VB;
}

export function feuTraces(c) {
    const pts = [];
    for (let i = 0; i < 12; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 6, r = i % 2 ? 3.4 : 8.4;
        pts.push(`${_f(10 + Math.cos(a) * r)} ${_f(10 + Math.sin(a) * r)}`);
    }
    return `<path d="M${pts.join(' L')} Z" fill="none" stroke="${c}" stroke-width="1.4"/><circle cx="10" cy="10" r="1.4" fill="${c}"/>`;
}
