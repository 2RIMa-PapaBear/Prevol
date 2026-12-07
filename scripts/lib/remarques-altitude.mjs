const decodeXml = (s) => String(s || '').replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const PHRASE_ALTITUDE = /(\bFL\s?\d{2,3}\b|\d[\d ]{1,5}\s?ft\b|\bplafond|\bplancher|\bceiling|\bfloor|\bASFC\b|\bAMSL\b|\bAGL\b)/i;
export function remarquesAltitude(remarque) {
    const seg = decodeXml(remarque).split('#').map(t => t.trim()).filter(Boolean);
    const out = [];
    seg.forEach((t, i) => {
        if (!PHRASE_ALTITUDE.test(t)) return;
        out.push(/:$/.test(t) && seg[i + 1] && !PHRASE_ALTITUDE.test(seg[i + 1]) ? `${t} ${seg[i + 1]}` : t);
    });
    return out;
}
export function altitudeMaxRemarque(phrases) {
    for (const t of phrases) {
        if (/limites lat|lorsque|\bsous\b|\bdans\b/i.test(t)) continue;
        const m = t.match(/^Altitude max(?:imale|i)\b[^:\d]*:?\s*(\d[\d ]*\d)\s*(?:ft\s*)?AMSL/i);
        if (m) return Number(m[1].replace(/\s/g, ''));
    }
    return null;
}
export function frequencesCentresMilitaires(xml) {
    const out = new Map();
    for (const m of String(xml).matchAll(/<Frequence pk="\d+" lk="\[[A-Z]+\]\[[^\]]*\]\[([^\]]*)\]\[(\d{3}\.\d{2,3})\]">/g)) {
        if (!/\bCCM\b/.test(m[1])) continue;
        for (const mot of m[1].split(/\s+/)) if (/^[A-Z]{3,}$/.test(mot) && mot !== 'CCM' && !out.has(mot)) out.set(mot, m[2]);
    }
    return out;
}
export function frequenceGestionnaire(remarque, centres = new Map()) {
    const m = decodeXml(remarque).match(/Gestionnaire\s*:?\s*([^#]*)/i);
    if (!m) return null;
    const g = m[1];
    const fq = g.match(/(\d{3})[.,](\d{2,3})/);
    const par = g.match(/\(([A-Z][A-Z ]*?)\)/);
    let indicatif = par ? par[1].trim().split(/\s+/)[0] : null;
    if (!indicatif && fq) {
        const mot = g.slice(0, fq.index).trim().split(/\s+/).pop();
        if (/^[A-Z]{3,}$/.test(mot)) indicatif = mot;
    }
    if (!indicatif) return null;
    const f = fq ? `${fq[1]}.${fq[2]}` : centres.get(indicatif);
    if (!f) return null;
    const [a, b] = f.split('.');
    return [`${a}.${b.padEnd(3, '0')}`, indicatif];
}
