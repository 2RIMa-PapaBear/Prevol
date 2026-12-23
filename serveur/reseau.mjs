export function reseauClient(adresse) {
    const a = String(adresse ?? '').trim().toLowerCase();
    if (!a) return 'inconnu';
    if (!a.includes(':')) return a;
    const [tete, queue = ''] = a.split('::').map(x => x.split(':').filter(Boolean));
    const fin = (queue.length ? queue : tete).at(-1) ?? '';
    if (fin.includes('.')) return fin;
    const groupes = a.includes('::') ? [...tete, ...Array(Math.max(0, 8 - tete.length - queue.length)).fill('0'), ...queue] : tete;
    return groupes.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
