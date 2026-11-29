// Icônes d'interface Prévol, style carte OACI : trait fin à angles vifs, formes fermées teintées.
// Elles remplacent, au moment où Lucide dessine la page, les icônes Lucide de même sens (vent, carte, carburant…).
// Couleur héritée du texte (currentColor) : le contraste reste celui du bouton ou du titre qui les porte.
// Chaque icône : [forme teintée, traits, transformation de la forme, échelle de la transformation].

const AVION = 'M12 2c.8 0 1.5.7 1.5 1.5V9l7.5 4.5V16l-7.5-2.3V18l2 1.5V21L12 20l-3.5 1v-1.5l2-1.5v-4.3L3 16v-2.5L10.5 9V3.5C10.5 2.7 11.2 2 12 2Z';

export const ICONES_PREVOL = {
    metar: ['M7 17a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 16.9 8.6 4.25 4.25 0 0 1 17 17Z', 'M4 21h16'],
    taf: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0Z', 'M12 7v5l3.5 2'],
    vent: ['', 'M3 8h9.5a2.5 2.5 0 1 0-2.5-2.5M3 12h14.5a2.5 2.5 0 1 1-2.5 2.5M3 16h8'],
    qnh: ['M3.5 17a8.5 8.5 0 1 1 17 0Z', 'M12 17l3.5-5M12 10.5v1M7.2 13.2l.9.6M16.8 13.2l-.9.6'],
    temperature: ['M10 4.5a2 2 0 0 1 4 0v9.6a4 4 0 1 1-4 0Z', 'M12 9v8'],
    givrage: ['', 'M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17M9.5 3.5L12 5l2.5-1.5M9.5 20.5L12 19l2.5 1.5'],
    visi: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z', 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Z'],
    carte: ['M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2Z', 'M9 4v14M15 6v14'],
    route: ['M6 15.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5ZM18 3.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Z', 'M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5'],
    log: ['M6 4h12v17H6Z', 'M9 2.5h6v3H9ZM9 10h6M9 14h6M9 18h3'],
    carburant: ['M4 21V5a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v16Z', 'M2.5 21h12M7 8h3M13 10h2a2 2 0 0 1 2 2v3.5a1.5 1.5 0 0 0 3 0V8l-3-3'],
    centrage: ['M1.5 14h5a2.5 2.5 0 0 1-5 0ZM17.5 14h5a2.5 2.5 0 0 1-5 0Z', 'M12 3v18M7 21h10M4 7h16M4 7l-2.5 7M4 7l2.5 7M20 7l-2.5 7M20 7l2.5 7'],
    avion: [AVION, ''],
    decollage: [AVION, 'M3 21h18', 'translate(13 10) rotate(45) scale(.66) translate(-12 -12)', 0.66],
    atterrissage: [AVION, 'M3 21h18', 'translate(11 11) rotate(135) scale(.66) translate(-12 -12)', 0.66],
    gps: ['M12 2.5l7 18.5-7-4-7 4Z', ''],
    radio: ['M12 7.5a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5Z', 'M12 11v10M8.5 21h7M8 5.2a5.5 5.5 0 0 0 0 7.6M16 5.2a5.5 5.5 0 0 1 0 7.6M5.2 2.6a9.5 9.5 0 0 0 0 12.8M18.8 2.6a9.5 9.5 0 0 1 0 12.8'],
    alerte: ['M12 3L2 20.5h20Z', 'M12 9v5.5M11.5 16.5h1v1h-1Z'],
    soleil: ['M6.5 17a5.5 5.5 0 0 1 11 0Z', 'M2.5 17h19M12 4.5v3M5.3 7.8l1.8 1.8M18.7 7.8l-1.8 1.8M2.5 13h1.5M20 13h1.5M7 21h10'],
    partager: ['M18 2.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5ZM6 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5ZM18 16.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Z', 'M8.2 10.8l7.6-4.3M8.2 13.2l7.6 4.3'],
    imprimer: ['M3 9h18v8H3Z', 'M7 9V3h10v6M7 14h10v7H7Z'],
    reglages: ['M16 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM9 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM17 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z', 'M3 6h11M18 6h3M3 12h4M11 12h10M3 18h12M19 18h2'],
    dossier: ['M6 4h12v17H6Z', 'M9 2.5h6v3H9ZM9 13l2 2 4-4.5'],
};

// Nom Lucide → icône Prévol. Les icônes génériques (fermer, flèches, chevrons, corbeille…) restent Lucide.
export const LUCIDE_VERS_PREVOL = {
    'cloud-sun': 'metar', 'download-cloud': 'metar',
    wind: 'vent', gauge: 'qnh', thermometer: 'temperature', snowflake: 'givrage', eye: 'visi',
    map: 'carte', route: 'route', 'notebook-pen': 'log', 'clipboard-check': 'dossier',
    fuel: 'carburant', scale: 'centrage',
    plane: 'avion', 'plane-takeoff': 'decollage', 'plane-landing': 'atterrissage',
    navigation: 'gps', 'radio-tower': 'radio',
    'alert-triangle': 'alerte', 'triangle-alert': 'alerte',
    sunrise: 'soleil', sunset: 'soleil',
    'share-2': 'partager', printer: 'imprimer', settings: 'reglages', 'settings-2': 'reglages',
};

const SW = 1.75;
export function iconePrevolSvg(nom, attrs = '') {
    const ic = ICONES_PREVOL[nom];
    if (!ic) return '';
    const [f, l, t, s] = ic;
    const swf = s ? SW / s : SW;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${SW}" stroke-linecap="butt" stroke-linejoin="miter" aria-hidden="true"${attrs}>`
        + (f ? `<path d="${f}"${t ? ` transform="${t}"` : ''} stroke-width="${swf.toFixed(3)}" fill="currentColor" fill-opacity=".16"/>` : '')
        + (l ? `<path d="${l}"/>` : '')
        + `</svg>`;
}

// Remplace les <i data-lucide="…"> qui ont une icône Prévol, en gardant classes, style et attributs.
export function remplacerIconesPrevol(root = document) {
    if (!root?.querySelectorAll) return;
    root.querySelectorAll('[data-lucide]').forEach((el) => {
        const lucide = el.getAttribute('data-lucide');
        const nom = LUCIDE_VERS_PREVOL[lucide];
        if (!nom) return;
        const tpl = document.createElement('template');
        tpl.innerHTML = iconePrevolSvg(nom);
        const svg = tpl.content.firstElementChild;
        for (const a of el.attributes) {
            if (a.name === 'data-lucide' || a.name === 'stroke-width') continue;
            if (a.name === 'class') continue;
            svg.setAttribute(a.name, a.value);
        }
        svg.setAttribute('class', `lucide lucide-${lucide} ic-prevol ${el.getAttribute('class') || ''}`.trim());
        svg.setAttribute('data-ic-prevol', nom);
        el.replaceWith(svg);
    });
}

// Branche le remplacement devant lucide.createIcons, une seule fois.
export function installerIconesPrevol() {
    const lu = typeof window !== 'undefined' ? window.lucide : null;
    if (!lu || lu.__iconesPrevol) return false;
    const orig = lu.createIcons.bind(lu);
    lu.createIcons = (opts = {}) => {
        remplacerIconesPrevol(opts.root || document);
        return orig(opts);
    };
    lu.__iconesPrevol = true;
    return true;
}
