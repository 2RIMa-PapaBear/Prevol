export function mergeNotamLists(a = [], b = []) {
    const seen = new Set((a || []).map(n => String(n?.id ?? '')));
    return [...(a || []), ...(b || []).filter(n => n && !seen.has(String(n.id ?? '')))];
}
const countAdBlock = (blk) => Object.values(blk || {})
    .reduce((s, v) => s + (Array.isArray(v) ? v.length : 0), 0);
function mergeAdBlock(ex, blk) {
    const ids = new Set(Object.values(ex).filter(Array.isArray).flat().map(n => String(n?.id ?? '')));
    for (const [k, v] of Object.entries(blk)) {
        if (!Array.isArray(v)) continue;
        for (const n of v) {
            const key = String(n?.id ?? '');
            if (!n || ids.has(key)) continue;
            ids.add(key);
            (ex[k] = ex[k] || []).push(n);
        }
    }
    return ex;
}
export function mergePibChunks(chunks) {
    const valid = (chunks || []).filter(c => c && c.listnotams);
    if (!valid.length) throw new Error('aucun tronçon exploitable');
    const first = valid[0], last = valid[valid.length - 1];

    const L = {};
    L.ADDep = first.listnotams.ADDep || {};
    L.ADDes = last.listnotams.ADDes || {};
    for (const key of ['ADDeg', 'ADSur', 'Other']) {
        const blocks = [];
        for (const c of valid) {
            for (const blk of (c.listnotams[key] || [])) {
                const ex = blocks.find(x => (x.code || '') === (blk.code || ''));
                if (ex) mergeAdBlock(ex, blk);
                // Copie (listes comprises) : la fusion ne doit pas écrire dans le tronçon reçu.
                else blocks.push(Object.fromEntries(Object.entries(blk).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v])));
            }
        }
        const cat = {};
        for (const blk of blocks)
            for (const [k, list] of Object.entries(blk))
                if (Array.isArray(list)) cat[k] = mergeNotamLists(cat[k] || [], list);
        L[key] = cat;
    }
    const fir = {};
    for (const c of valid) {
        for (const [cat, groups] of Object.entries(c.listnotams.FIR || {})) {
            const arr = fir[cat] = fir[cat] || [];
            for (const grp of (Array.isArray(groups) ? groups : [])) {
                let ex = arr.find(g => g.code23 === grp.code23);
                if (!ex) {
                    ex = { ...grp, sortedNotamsByImpactedAerodromes: [] };
                    arr.push(ex);
                }
                for (const ae of (grp.sortedNotamsByImpactedAerodromes || [])) {
                    let exAe = ex.sortedNotamsByImpactedAerodromes.find(x => x.code === ae.code);
                    if (!exAe) {
                        exAe = { ...ae, sortedNotamsByPurpose: [], notam: [] };
                        ex.sortedNotamsByImpactedAerodromes.push(exAe);
                    }
                    for (const pu of (ae.sortedNotamsByPurpose || [])) {
                        let exPu = exAe.sortedNotamsByPurpose.find(x => x.purpose === pu.purpose);
                        if (!exPu) { exPu = { ...pu, notam: [] }; exAe.sortedNotamsByPurpose.push(exPu); }
                        exPu.notam = mergeNotamLists(exPu.notam, pu.notam);
                    }
                    exAe.notam = mergeNotamLists(exAe.notam, ae.notam);
                }
            }
        }
    }
    L.FIR = fir;
    const ids = new Set();
    const tally = (list) => (list || []).forEach(n => n?.id && ids.add(String(n.id)));
    tally(Object.values(L.ADDep).flat());
    tally(Object.values(L.ADDes).flat());
    for (const key of ['ADDeg', 'ADSur', 'Other'])
        tally(Object.values(L[key]).flat());
    for (const groups of Object.values(fir))
        for (const grp of groups)
            for (const ae of (grp.sortedNotamsByImpactedAerodromes || [])) {
                tally(ae.notam);
                for (const pu of (ae.sortedNotamsByPurpose || [])) tally(pu.notam);
            }

    return { ...first, listnotams: L, nbNotams: ids.size };
}

// N5 : ajoute au PIB de route les PIB de zone des tronçons à points libres. Départ et arrivée
// restent ceux de la route ; les NOTAM de zone rejoignent les groupes en route (dédoublonnés).
export function ajouterZonesPib(route, zones) {
    const valides = (zones || []).filter(z => z && z.listnotams);
    if (!valides.length) return route;
    const arrivee = { listnotams: { ADDes: route.listnotams?.ADDes || {} } };
    return mergePibChunks([route, ...valides, arrivee]);
}
