// Activité du RTBA (zones AZBA) et des zones R ou D activées par NOTAM pour toute la métropole,
// indépendamment de la route prévue.
//
// Source : NOTAM SOFIA. Les créneaux réels du RTBA sont publiés la veille à partir de 17 h par des NOTAM
// de série Z, code Q RRCA, dont l'item E liste chaque tronçon et ses créneaux UTC :
//     ZONES AIRFORCE RTBA ACT
//     ZONE R45S2 LANGRES
//     0830-1100:ACTIVE
// (constaté le 19/11/2026 sur un dossier de zone SOFIA). Un seul dossier de zone de 400 NM centré sur la
// France les contient tous ; au-delà, SOFIA répond « Nombre maximum de FIR dépassé ».

export const AZBA_ZONE = { lat: '4630N', long: '00230E', radiusNm: 400 };
// 36 h : couvre le lendemain, publié dès 17 h la veille.
export const AZBA_DUREE_MIN = 36 * 60;
export const AZBA_CACHE_SEC = 30 * 60;

export function estNotamRtba(n) {
    const q = n?.qLine || {};
    if (q.code23 !== 'RR' || q.code45 !== 'CA') return false;
    return /\bRTBA\b/i.test(`${n.itemE || ''} ${n.multiLanguage?.itemE || ''}`);
}

// Activation d'une zone R ou D française par NOTAM (code Q RRCA ou RDCA, FIR LFxx à l'item A), par
// exemple « LF-R203C LA COURTINE ACTIVATED » ou « LF-D596 A/B/C ACTIVATED » (constatés le 20/11/2026).
// Les ZRT (code RTCA) sont écartées : elles sont décrites par leurs coordonnées dans le NOTAM et
// n'existent pas dans les données de zones de l'appli, qui ne pourrait pas les allumer.
export function estNotamActivationZone(n) {
    const q = n?.qLine || {};
    if (q.code45 !== 'CA' || (q.code23 !== 'RR' && q.code23 !== 'RD')) return false;
    return /(^|\s)LF[A-Z]{2}(\s|$)/.test(String(n.itemA || '').toUpperCase());
}

// NOTAM RTBA et NOTAM d'activation de zones R ou D françaises d'un dossier SOFIA, sans doublon (un même
// NOTAM figure dans plusieurs rubriques), réduits aux champs utiles à l'appli.
export function filtrerAzba(pib) {
    const vus = new Map();
    const parcourir = (o) => {
        if (Array.isArray(o)) { o.forEach(parcourir); return; }
        if (!o || typeof o !== 'object') return;
        if (o.itemE && o.series) {
            if (estNotamRtba(o) || estNotamActivationZone(o)) vus.set(`${o.series}${o.number}/${o.year}`, o);
            return;
        }
        Object.values(o).forEach(parcourir);
    };
    parcourir(pib?.listnotams || pib);
    return [...vus.values()]
        .map(n => ({
            id: n.id ?? `${n.series}${n.number}/${n.year}`,
            series: n.series, number: n.number, year: n.year,
            itemA: n.itemA || '',
            startValidity: n.startValidity, endValidity: n.endValidity,
            itemD: n.itemD || '',
            itemE: n.itemE || '',
            itemF: n.itemF || '',
            itemG: n.itemG || '',
            qLine: {
                code23: n.qLine?.code23, code45: n.qLine?.code45, traffic: n.qLine?.traffic,
                lower: n.qLine?.lower, upper: n.qLine?.upper,
            },
        }))
        .sort((a, b) => String(a.startValidity).localeCompare(String(b.startValidity)));
}
