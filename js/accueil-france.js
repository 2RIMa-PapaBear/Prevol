const EN = document.documentElement.lang === 'en';
const t = (fr, en) => EN ? en : fr;
const carte = document.querySelector('.france-carte');
const panneau = document.querySelector('.panneau');
const points = [...document.querySelectorAll('.point-terrain')];
const reduit = matchMedia('(prefers-reduced-motion: reduce)');
const LARGEUR = 1368, HAUTEUR = 1334;
const LEGENDE = {
    VMC: t('VMC : VFR possible', 'VMC: VFR possible'),
    MARGINAL: t('Limite : minima proches', 'Marginal: close to minima'),
    IMC: t('IMC : VFR non autorisé', 'IMC: VFR not permitted'),
};
const RANG = { VMC: 0, NONE: 1, MARGINAL: 2, IMC: 3 };
const classe = (cat) => `cat-${cat.toLowerCase()}`;

const terrains = points.map(bouton => ({
    bouton, icao: bouton.dataset.icao, nom: bouton.dataset.nom, lat: +bouton.dataset.lat, lon: +bouton.dataset.lon,
    pistes: bouton.dataset.pistes.split(' ').map(p => { const [id, axe] = p.split(':'); return { id, axe: +axe }; }),
    x: parseFloat(bouton.style.left) / 100, y: parseFloat(bouton.style.top) / 100,
    brut: null, cat: 'NONE', nuit: false,
}));
let choisi = terrains[0], etat = 'attente', modules = null;

const heureUtc = (ms) => {
    const [h, m] = new Date(ms).toISOString().slice(11, 16).split(':');
    return EN ? `${h}:${m} UTC` : `${+h} h ${m} UTC`;
};

// De nuit, la carte applique les minima de nuit, plus stricts, dans le pire des deux cas (contrôlé ou non)
function categorie(brut, nuit) {
    const { metarCategorie } = modules;
    if (!nuit) return metarCategorie(brut);
    return [true, false].map(controlled => metarCategorie(brut, { controlled, isNight: true }))
        .sort((a, b) => RANG[b.cat] - RANG[a.cat])[0];
}

function classer(x, maintenant) {
    x.nuit = modules.isAeroNight(x.lat, x.lon, new Date(maintenant));
    x.obs = modules.metarObsTimeMs(x.brut, maintenant);
    x.age = modules.metarAgeMin(x.obs, maintenant);
    x.perime = x.brut != null && modules.ageLevel(x.age) === 'old';
    const c = x.brut ? categorie(x.brut, x.nuit) : null;
    Object.assign(x, { visiM: c?.visiM ?? null, ceilHund: c?.ceilHund ?? null, visiInconnue: c == null || c.visiM == null });
    x.cat = !c || x.perime ? 'NONE' : c.cat;
    x.plafondInconnu = c == null || Boolean(modules.metarVisiCeilingHund(x.brut)?.ceilUnknown);
}

const texteVerdict = (x) => {
    if (x.cat !== 'NONE') return LEGENDE[x.cat] + (x.nuit ? t(', minima de nuit', ', night minima') : '');
    if (!x.brut) return t('Sans METAR', 'No METAR');
    if (x.perime) return t('METAR trop ancien', 'METAR too old');
    return t('Visibilité ou plafond non mesuré', 'Visibility or ceiling not measured');
};

function lignes(x) {
    const { lireMetar, textes } = modules;
    const { groupes } = textes ? lireMetar(x.brut, textes) : lireMetar(x.brut);
    return groupes.filter(g => !/^(METAR|SPECI|COR|AUTO|\d{6}Z)$/.test(g.code) && g.code !== x.icao);
}

function afficher(anime) {
    const x = choisi, liste = panneau.querySelector('.metar'), verdict = panneau.querySelector('.verdict');
    panneau.querySelector('.panneau-nom').textContent = `${x.nom} (${x.icao})`;
    const lien = panneau.querySelector('.panneau-nav');
    lien.textContent = t(`Préparer ma nav depuis ${x.icao}`, `Prepare my flight from ${x.icao}`);
    lien.href = lien.getAttribute('href').replace(/icao=\w+/, `icao=${x.icao}`);
    for (const { bouton } of terrains) bouton.setAttribute('aria-pressed', String(bouton === x.bouton));
    const heure = panneau.querySelector('.panneau-heure');
    liste.replaceChildren();
    verdict.hidden = etat !== 'prete';
    if (etat === 'attente') heure.textContent = t('Lecture du dernier METAR', 'Reading the latest METAR');
    else if (etat === 'erreur') heure.textContent = t("Météo indisponible. Vérifiez votre connexion, puis rechargez la page.", 'Weather unavailable. Check your connection, then reload the page.');
    else {
        heure.textContent = x.brut
            ? t(`METAR de ${heureUtc(x.obs)}, il y a ${modules.fmtAge(x.age)}`, `METAR of ${heureUtc(x.obs)}, ${modules.fmtAge(x.age)} ago`)
            : t('Aucun METAR reçu pour ce terrain.', 'No METAR received for this airfield.');
        verdict.className = `verdict ${classe(x.cat)}`;
        verdict.textContent = texteVerdict(x);
        const g = x.brut ? lignes(x) : [];
        const pas = Math.min(90, 460 / Math.max(1, g.length));
        liste.append(...g.map(({ code, sens }, i) => {
            const d = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
            dt.textContent = code; dd.textContent = sens;
            d.style.setProperty('--retard', `${Math.round(120 + i * pas)}ms`);
            d.append(dt, dd);
            return d;
        }));
        verdict.style.setProperty('--retard', `${Math.round(260 + g.length * pas)}ms`);
    }
    panneau.classList.toggle('decode', false);
    if (anime) { void panneau.offsetWidth; panneau.classList.add('decode'); }
    document.dispatchEvent(new CustomEvent('terrain', { detail: { ...x, etat } }));
}

async function charger() {
    try {
        const [vfr, age, lecture, lectureEn, nuit, { config }] = await Promise.all([
            import('./vfr-minima.js'), import('./data-age.js'), import('./metar-lecture.js'),
            EN ? import('./metar-lecture-en.js') : null, import('./nuit-aero.js'), import('./config.js'),
        ]);
        modules = { ...vfr, ...age, ...lecture, ...nuit, textes: lectureEn?.EN };
        const awc = `https://aviationweather.gov/api/data/metar?ids=${terrains.map(x => x.icao).join(',')}&format=json`;
        const lire = async (ttl) => {
            const reponse = await fetch(`${config.PROXY_URL}/?url=${encodeURIComponent(awc)}&ttl=${ttl}`, { signal: AbortSignal.timeout(12000) });
            if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
            const recus = new Map();
            for (const m of await reponse.json()) {
                const deja = recus.get(m.icaoId);
                if (m.rawOb && (!deja || m.obsTime > deja.obsTime)) recus.set(m.icaoId, m);
            }
            if (!recus.size) throw new Error('aucun METAR');
            const maintenant = Date.now();
            for (const x of terrains) { x.brut = recus.get(x.icao)?.rawOb ?? null; classer(x, maintenant); }
        };
        await lire(240);
        if (terrains.filter(x => x.perime).length > terrains.length / 2) await lire(60);
        etat = 'prete';
        carte.classList.add('en-direct');
        for (const x of terrains) {
            x.bouton.classList.add(classe(x.cat));
            x.bouton.style.setProperty('--retard', `${Math.round((x.x + x.y) * 220)}ms`);
            x.bouton.setAttribute('aria-label', `${x.nom} (${x.icao}), ${texteVerdict(x)}`);
        }
    } catch {
        etat = 'erreur';
    }
    afficher(true);
}

const AVION = '<path d="M0-17C1.9-17 2.7-13.5 2.7-9.5V-6L19-4Q20.5-3.7 20.5-2V.2Q20.5 1.4 19 1.4L2.6 2.4 1.5 11 7 12.7V15.4L0 14.6-7 15.4V12.7L-1.5 11-2.6 2.4-19 1.4Q-20.5 1.4-20.5.2V-2Q-20.5-3.7-19-4L-2.7-6V-9.5C-2.7-13.5-1.9-17 0-17Z"/>';
const borner = (v, min, max) => Math.min(max, Math.max(min, v));
const palier = (v) => { const p = borner(v, 0, 1); return p * p * (3 - 2 * p); };
const adoucir = (p) => p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;

function installerAvion() {
    carte.insertAdjacentHTML('beforeend', `<svg class="avion ombre" viewBox="-24 -24 48 48" aria-hidden="true">${AVION}</svg><svg class="avion" viewBox="-24 -24 48 48" aria-hidden="true"><path class="helice" d="M-6.5-17.8H6.5"/>${AVION}</svg>`);
    const [ombre, avion] = carte.querySelectorAll('.avion');
    const route = carte.querySelector('.france-route'), trait = route.firstElementChild;
    route.setAttribute('viewBox', `0 0 ${LARGEUR} ${HAUTEUR}`);
    let ici = terrains[0], cap = 200, roulis = 0, vol = null, image = 0, dernier = 0, pause = 0;
    let visible = true, arrete = reduit.matches, libre = true, taille = carte.clientWidth;
    const pos = (x) => ({ x: x.x * LARGEUR, y: x.y * HAUTEUR });

    function poser(p, h) {
        const k = taille / LARGEUR, e = 0.82 + 0.18 * h;
        const orientation = `rotate(${cap}deg) scale(${e * (1 - Math.abs(roulis))}, ${e})`;
        avion.style.transform = `translate3d(${p.x * k}px, ${p.y * k}px, 0) ${orientation}`;
        ombre.style.transform = `translate3d(${p.x * k + 9 * h}px, ${p.y * k + 12 * h}px, 0) ${orientation}`;
    }

    // L'avion part dans l'axe où il est posé, puis vire vers sa destination
    function partir(cible, duree) {
        const a = vol ? vol.p : pos(ici), b = pos(cible), d = Math.hypot(b.x - a.x, b.y - a.y);
        if (d < 1) return;
        const r = cap * Math.PI / 180, avance = Math.min(d * 0.45, 260);
        const c = { x: a.x + Math.sin(r) * avance, y: a.y - Math.cos(r) * avance };
        const h0 = vol ? vol.h : 0;
        trait.setAttribute('d', `M${a.x} ${a.y}Q${c.x} ${c.y} ${b.x} ${b.y}`);
        const longueur = trait.getTotalLength();
        trait.style.strokeDasharray = longueur;
        trait.style.strokeDashoffset = longueur;
        route.classList.add('visible');
        avion.classList.add('en-route');
        vol = { longueur, cible, duree, ecoule: 0, h0, h: h0, p: a };
        demander();
    }

    function suivante() {
        const a = pos(ici);
        const notes = terrains.filter(x => x !== ici).map(x => {
            const b = pos(x), d = Math.hypot(b.x - a.x, b.y - a.y);
            const virage = Math.abs(((Math.atan2(b.x - a.x, a.y - b.y) * 180 / Math.PI - cap) % 360 + 540) % 360 - 180);
            return { x, d, note: virage + Math.random() * 90 + (x === precedent ? 400 : 0) };
        }).filter(n => n.d > 170 && n.d < 480).sort((m, n) => m.note - n.note);
        return notes[0]?.x ?? terrains[0];
    }
    let precedent = null;

    function boucle(ts) {
        const dt = Math.min(50, ts - (dernier || ts - 16));
        dernier = ts; image = 0;
        if (vol) {
            vol.ecoule += dt;
            const brut = borner(vol.ecoule / vol.duree, 0, 1), p = adoucir(brut), l = p * vol.longueur;
            const m = trait.getPointAtLength(Math.max(0, l - 3)), n = trait.getPointAtLength(Math.min(vol.longueur, l + 3));
            vol.p = { x: (m.x + n.x) / 2, y: (m.y + n.y) / 2 };
            const dx = n.x - m.x, dy = n.y - m.y;
            const ecart = ((Math.atan2(dx, -dy) * 180 / Math.PI - cap) % 360 + 540) % 360 - 180;
            cap += ecart;
            roulis += (borner(Math.abs(ecart) / Math.max(1, dt) * 3, 0, 0.32) - roulis) * (1 - Math.exp(-dt / 160));
            vol.h = Math.min(Math.max(vol.h0, palier(p / 0.2)), palier((1 - p) / 0.2));
            trait.style.strokeDashoffset = vol.longueur - l;
            poser(vol.p, vol.h);
            if (brut === 1) {
                precedent = ici; ici = vol.cible; vol = null; pause = 1100;
                avion.classList.remove('en-route');
                route.classList.remove('visible');
                ici.bouton.classList.remove('touche'); void ici.bouton.offsetWidth; ici.bouton.classList.add('touche');
            }
        } else if (libre && !arrete) {
            pause -= dt;
            if (pause <= 0) partir(suivante(), 5200);
        }
        if ((vol || libre) && visible && !arrete) demander(); else dernier = 0;
    }
    const demander = () => { if (!image && visible && !arrete) image = requestAnimationFrame(boucle); };

    new ResizeObserver(() => { taille = carte.clientWidth; if (!vol) poser(pos(ici), 0); }).observe(carte);
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) demander(); }).observe(carte);
    poser(pos(ici), 0);

    if (!reduit.matches) {
        const source = document.querySelector('.france-source');
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'arret';
        const ecrire = () => { b.textContent = arrete ? t("Relancer l'avion", 'Restart the plane') : t("Arrêter l'avion", 'Stop the plane'); };
        b.addEventListener('click', () => { arrete = !arrete; ecrire(); avion.classList.toggle('en-route', !arrete && Boolean(vol)); if (!arrete) { libre = true; demander(); } });
        ecrire(); source.append(b);
        pause = 1200; demander();
    }

    return (cible) => {
        libre = false;
        if (arrete) { ici = cible; vol = null; route.classList.remove('visible'); roulis = 0; poser(pos(ici), 0); return; }
        const a = vol ? vol.p : pos(ici), b = pos(cible);
        if (!vol && cible === ici) return;
        partir(cible, borner(700 + Math.hypot(b.x - a.x, b.y - a.y) * 1.1, 900, 1800));
    };
}

if (carte && panneau) {
    let aller = null;
    for (const x of terrains) x.bouton.addEventListener('click', () => { choisi = x; afficher(true); aller?.(x); });
    afficher(false);
    const lancer = () => { aller = installerAvion(); charger(); };
    const quandLibre = () => 'requestIdleCallback' in window ? requestIdleCallback(lancer, { timeout: 1500 }) : setTimeout(lancer, 200);
    if (document.readyState === 'complete') quandLibre(); else addEventListener('load', quandLibre, { once: true });
}
