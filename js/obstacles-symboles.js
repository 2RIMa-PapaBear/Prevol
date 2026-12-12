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
    return [-90, -45, -135, 0, 180].map((a) => {
        const r = a * Math.PI / 180;
        return `<path d="M${_f(x + Math.cos(r) * 3)} ${_f(y + Math.sin(r) * 3)} L${_f(x + Math.cos(r) * 6.5)} ${_f(y + Math.sin(r) * 6.5)}" fill="none" stroke="${c}" stroke-width="1.4"/>`;
    }).join('');
}

function _pic(dx, eleve, demi, c) {
    const x = 12 + dx, haut = eleve ? 8 : 16;
    const d = eleve
        ? `M${_f(x - demi)} 30 Q${_f(x - 1)} 24 ${x} ${haut} Q${_f(x + 1)} 24 ${_f(x + demi)} 30`
        : `M${_f(x - demi)} 30 L${x} ${haut} L${_f(x + demi)} 30`;
    return { haut, x, svg: `<path d="${d}" fill="none" stroke="${c}" stroke-width="2"/><circle cx="${x}" cy="29" r="1.6" fill="${c}"/>` };
}

export function obstacleTraces(sym, c) {
    if (sym.forme === 'eolienne') {
        return `<path d="M12 30 L12 17" fill="none" stroke="${c}" stroke-width="2"/>`
            + `<path d="M9 30 L15 30" fill="none" stroke="${c}" stroke-width="1.8"/>`
            + `<path d="M12 17 L12 9 M12 17 L5.5 20.5 M12 17 L18.5 20.5" fill="none" stroke="${c}" stroke-width="1.8"/>`
            + `<circle cx="12" cy="17" r="1.5" fill="${c}"/>`;
    }
    if (sym.forme === 'cable') {
        let d = 'M1 20';
        for (let i = 1; i <= 8; i++) d += ` L${_f(1 + i * 2.75)} ${i % 2 ? 17.5 : 22.5}`;
        return `<path d="${d}" fill="none" stroke="${c}" stroke-width="1.6"/>`;
    }
    const pics = sym.groupe ? [_pic(-4, sym.eleve, 3.6, c), _pic(4, sym.eleve, 3.6, c)] : [_pic(0, sym.eleve, 5, c)];
    return pics.map((p) => p.svg + (sym.balise ? _rayons(p.x, p.haut, c) : '')).join('');
}

export function vbObstacle(sym) {
    return sym.forme === 'cable' ? CABLE_VB : OBSTACLE_VB;
}

export function feuTraces(c) {
    const pts = [];
    for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 3.6 : 8.6;
        pts.push(`${_f(10 + Math.cos(a) * r)} ${_f(10.6 + Math.sin(a) * r)}`);
    }
    return `<path d="M${pts.join(' L')} Z" fill="none" stroke="${c}" stroke-width="1.6"/>`;
}
