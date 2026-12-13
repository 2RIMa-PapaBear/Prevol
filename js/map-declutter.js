const PRIO_ZONE = 0;
const _chevauche = (a, b, m) => a.x < b.x + b.l + m && b.x < a.x + a.l + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;

export function etiquettesAMasquer(items, marge = 2) {
    const ordre = items
        .map((it, i) => ({ ...it, i }))
        .filter(it => it.rect && it.rect.l > 0 && it.rect.h > 0)
        .sort((a, b) => (a.prio - b.prio) || (a.i - b.i));
    const poses = [];
    const masques = new Set();
    for (const it of ordre) {
        if (it.prio !== PRIO_ZONE && poses.some(p => _chevauche(it.rect, p, marge))) {
            masques.add(it.id);
            continue;
        }
        poses.push(it.rect);
    }
    return masques;
}

export const SOURCES = [
    { prio: 0, sel: '.siv-lab', cible: (el) => el },
    { prio: 1, sel: '.oaci-label .oaci-in', cible: (el) => el },
    { prio: 2, sel: '.rn-marker .rn-ann', cible: (el) => el.closest('.rn-marker') },
    { prio: 2, sel: '.rp-label', cible: (el) => el },
];

export function enCoursDeRetrait(el) {
    const bulle = el?.closest?.('.leaflet-tooltip, .leaflet-popup');
    return !!bulle && (bulle.style.opacity === '0' || !bulle.parentNode);
}

export function decluttrerCarte(map) {
    const cont = map?.getContainer?.();
    if (!cont || !cont.isConnected) return;
    cont.querySelectorAll('.lbl-masque').forEach(el => el.classList.remove('lbl-masque'));
    const items = [];
    const cibles = [];
    for (const s of SOURCES) {
        cont.querySelectorAll(s.sel).forEach(el => {
            if (enCoursDeRetrait(el)) return;
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height) return;
            cibles.push(s.cible(el));
            items.push({ id: cibles.length - 1, prio: s.prio, rect: { x: r.left, y: r.top, l: r.width, h: r.height } });
        });
    }
    for (const id of etiquettesAMasquer(items)) cibles[id]?.classList.add('lbl-masque');
    map.fire?.('etiquettesplacees');
}

export function installerDeclutter(map) {
    if (!map || map._declutter) return;
    let t = null;
    const plus_tard = () => { clearTimeout(t); t = setTimeout(() => requestAnimationFrame(() => decluttrerCarte(map)), 150); };
    map._declutter = plus_tard;
    map.on('moveend zoomend layeradd', plus_tard);
    plus_tard();
}
