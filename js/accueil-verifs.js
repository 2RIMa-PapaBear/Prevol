import { aeroNightWindow, isAeroNight } from './nuit-aero.js';

const EN = document.documentElement.lang === 'en';
const t = (fr, en) => EN ? en : fr;
const liste = document.querySelector('.verifs');
const vues = [...document.querySelectorAll('.verif')];
const q = (s) => document.querySelector(s);
const reduit = matchMedia('(prefers-reduced-motion: reduce)').matches;
const MIN = 60000, JOUR = 864e5;
const premier = q('.point-terrain')?.dataset;
let terrain = premier && { nom: premier.nom, icao: premier.icao, lat: +premier.lat, lon: +premier.lon, pistes: [], etat: 'attente', brut: null };

const heure = (d) => {
    const [h, m] = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d).split(':');
    return EN ? `${h}:${m}` : `${+h} h ${m}`;
};
const duree = (ms) => {
    const n = Math.floor(ms / MIN), h = Math.floor(n / 60), m = n % 60;
    if (n < 1) return t("moins d'une minute", 'less than a minute');
    if (!h) return `${m} min`;
    return m ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h`;
};

export function etatDuJour(maintenant, lat, lon) {
    const w = aeroNightWindow(lat, lon, maintenant);
    if (!w) return null;
    const nuit = isAeroNight(lat, lon, maintenant);
    const rasant = !nuit && (maintenant - w.sunrise < 30 * MIN || w.sunset - maintenant < 30 * MIN);
    const jusqua = !nuit ? w.nightStart : maintenant < w.nightEnd ? w.nightEnd : aeroNightWindow(lat, lon, new Date(+maintenant + JOUR)).nightEnd;
    return { w, nuit, lumiere: nuit ? 'nuit' : rasant ? 'soir' : 'jour', jusqua };
}

const X = 720, Y = 150, HORIZON = 96, HAUT = 84;
let decor = null, soleilLeve = reduit;

function dessinerCourbe({ w }, lat, lon) {
    const debut = (+w.sunrise + +w.sunset) / 2 - JOUR / 2;
    const altitude = (ms) => SunCalc.getPosition(new Date(ms), lat, lon).altitude;
    const maxi = altitude(debut + JOUR / 2);
    const x = (ms) => (ms - debut) / JOUR * X;
    const y = (ms) => { const v = altitude(ms) / maxi; return HORIZON - (v > 0 ? v * HAUT : v / (1 - v) * 58); };
    let d = '';
    for (let i = 0; i <= 96; i++) { const ms = debut + i / 96 * JOUR; d += `${i ? 'L' : 'M'}${x(ms).toFixed(1)} ${y(ms).toFixed(1)}`; }
    const a = x(+w.nightEnd), b = x(+w.nightStart);
    q('.nuit-courbe').innerHTML = `<rect class="nuit-zone" x="0" y="0" width="${a}" height="${Y}"/><rect class="nuit-zone" x="${b}" y="0" width="${X - b}" height="${Y}"/><path class="nuit-horizon" d="M0 ${HORIZON}H${X}"/><path class="nuit-soleil" d="${d}"/><path class="nuit-limite" d="M${a} 0V${Y}M${b} 0V${Y}"/><circle class="nuit-astre" r="9"/>`;
    for (const [s, ms, px] of [['.nuit-aube', w.nightEnd, a], ['.nuit-debut', w.nightStart, b]]) {
        q(s).textContent = heure(ms);
        q(s).style.left = `${px / X * 100}%`;
    }
    const astre = q('.nuit-astre');
    return { debut, poser: (ms) => astre.setAttribute('transform', `translate(${x(ms).toFixed(1)} ${y(ms).toFixed(1)})`) };
}

function actualiserNuit() {
    const maintenant = new Date(), { lat, lon, nom } = terrain, e = etatDuJour(maintenant, lat, lon);
    if (!e) return;
    document.documentElement.dataset.lumiere = e.lumiere;
    const reste = duree(e.jusqua - maintenant), h = heure(e.jusqua);
    q('.nuit-reste').textContent = e.nuit ? t(`Nuit jusqu'à ${h}`, `Night until ${h}`) : t(`Nuit dans ${reste}`, `Night in ${reste}`);
    q('.nuit-detail').textContent = e.nuit
        ? t(`${nom}, heure de Paris. Retour du jour dans ${reste}.`, `${nom}, Paris time. Day returns in ${reste}.`)
        : t(`${nom}, à partir de ${h}, heure de Paris.`, `${nom}, from ${h}, Paris time.`);
    decor = dessinerCourbe(e, lat, lon);
    decor.poser(soleilLeve ? +maintenant : decor.debut);
}

function leverSoleil() {
    if (soleilLeve || !decor) return;
    let t0;
    requestAnimationFrame(function pas(ts) {
        t0 ??= ts;
        const p = Math.min(1, (ts - t0) / 1200), a = 1 - (1 - p) ** 3;
        decor.poser(decor.debut + (Date.now() - decor.debut) * a);
        if (p < 1) requestAnimationFrame(pas); else soleilLeve = true;
    });
}

const milliers = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, EN ? ',' : '\u00A0');
const ABSENT = { attente: t('en attente', 'loading'), erreur: t('météo indisponible', 'weather unavailable'), prete: t('non mesuré', 'not measured') };

function actualiserMinima() {
    const { brut, etat, visiM, visiInconnue, ceilHund, plafondInconnu } = terrain;
    const absent = brut ? ABSENT.prete : etat === 'prete' ? t('sans METAR', 'no METAR') : ABSENT[etat];
    const ecrire = (cle, texte, part) => {
        const n = q(`.mesure-${cle}`), m = n.closest('.mesure');
        n.textContent = texte;
        m.style.setProperty('--niveau', part == null ? 0 : Math.min(1, part));
        m.classList.toggle('dessous', part != null && part < parseFloat(getComputedStyle(m.querySelector('.mesure-barre')).getPropertyValue('--seuil')) / 100);
    };
    const visi = brut && !visiInconnue ? visiM : null;
    ecrire('visi', visi == null ? absent : visi >= 10000 ? t('10 km ou plus', '10 km or more') : `${milliers(visi)} m`, visi == null ? null : visi / 10000);
    const plafond = brut && !plafondInconnu ? ceilHund : null;
    ecrire('plafond', plafond == null ? absent : plafond >= 999 ? t('aucun', 'none') : `${milliers(plafond * 100)} ft`, plafond == null ? null : plafond / 50);
}

async function actualiserVent() {
    const { brut, etat, pistes, icao } = terrain;
    const bloc = q('.vent'), poser = (id, face, travers) => {
        q('.vent-id').textContent = id; q('.vent-face').textContent = face; q('.vent-travers').textContent = travers;
    };
    bloc.classList.add('sans-vent');
    const absent = brut ? t('vent non mesuré', 'wind not measured') : etat === 'prete' ? t('sans METAR', 'no METAR') : ABSENT[etat];
    if (!brut) { poser(absent, '–', '–'); return; }
    const [{ parseWindGroupToKt }, { runwayWindComponents }] = await Promise.all([import('./metar.js'), import('./wind-components.js')]);
    if (terrain.icao !== icao) return;
    const vent = parseWindGroupToKt(brut);
    if (!vent) { poser(absent, '–', '–'); return; }
    if (vent.speed === 0 && !vent.gust) { poser(t('vent calme', 'calm wind'), '0 kt', '0 kt'); return; }
    if (vent.dir == null) { poser(t('aucune, vent variable', 'none, variable wind'), '–', t(`${vent.gust || vent.speed} kt au plus`, `${vent.gust || vent.speed} kt at most`)); return; }
    // Vent du METAR et axes de piste en degrés vrais : pas de déclinaison à retirer
    const notes = pistes.map(p => ({ ...p, ...runwayWindComponents(vent, p.axe) }))
        .sort((a, b) => b.headwindKt - a.headwindKt || a.crosswindKt - b.crosswindKt);
    const p = notes[0];
    if (!p) return;
    const face = Math.round(p.headwindKt), travers = Math.round(p.crosswindKt);
    const cote = !travers || !p.side ? '' : p.side === 'D' ? t(' de droite', ' from the right') : t(' de gauche', ' from the left');
    poser(p.id, face < 0 ? t(`${-face} kt arrière`, `${-face} kt tailwind`) : `${face} kt`, `${travers} kt${cote}`);
    bloc.classList.remove('sans-vent');
    bloc.style.setProperty('--axe', `${p.axe}deg`);
    bloc.style.setProperty('--vent', `${vent.dir}deg`);
    q('.vent-qfu').textContent = p.id.replace(/\D/g, '');
}

function actualiser() {
    q('.verifs-terrain').textContent = `${terrain.nom} (${terrain.icao})`;
    actualiserNuit();
    actualiserMinima();
    actualiserVent();
}

function voler(coupe) {
    coupe.insertAdjacentHTML('beforeend', '<svg class="coupe-vol" viewBox="0 0 1552 655" aria-hidden="true"><circle r="15"/></svg>');
    const point = coupe.querySelector('circle');
    const route = [[110, 610], [323, 118], [1249, 118], [1539, 603]];
    const longueurs = route.slice(1).map((p, i) => Math.hypot(p[0] - route[i][0], p[1] - route[i][1]));
    const total = longueurs.reduce((a, b) => a + b);
    return (avance) => {
        let reste = avance * total, i = 0;
        while (i < 2 && reste > longueurs[i]) reste -= longueurs[i++];
        const f = Math.min(1, reste / longueurs[i]), [a, b] = [route[i], route[i + 1]];
        const x = a[0] + (b[0] - a[0]) * f;
        point.setAttribute('transform', `translate(${x} ${a[1] + (b[1] - a[1]) * f})`);
        coupe.style.setProperty('--volet', `${(1 - x / 1552) * 100}%`);
    };
}

if (liste && terrain) {
    document.addEventListener('terrain', (e) => { terrain = e.detail; actualiser(); });
    actualiser();
    setInterval(actualiserNuit, MIN);

    if (!reduit) {
        document.documentElement.classList.add('anime');
        const compte = q('.verifs-compte'), coupe = q('.coupe'), poser = voler(coupe);
        poser(0);
        const compter = () => { compte.textContent = `${liste.querySelectorAll('.cochee').length}/${vues.length}`; };
        compter();
        const DUREES = { espaces: 1700, nuit: 1100, carburant: 1000 };
        const jouer = (v) => {
            const quoi = v.dataset.verif, d = DUREES[quoi] ?? 700;
            v.classList.add('vue');
            if (quoi === 'nuit') leverSoleil();
            if (quoi === 'espaces') {
                let t0;
                requestAnimationFrame(function pas(ts) {
                    t0 ??= ts;
                    const p = Math.min(1, (ts - t0) / d);
                    poser(p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);
                    if (p < 1) requestAnimationFrame(pas); else { coupe.classList.add('finie'); coupe.style.setProperty('--volet', '0%'); }
                });
            }
            setTimeout(() => { v.classList.add('cochee'); compter(); }, d);
        };
        const vus = new IntersectionObserver((entrees) => {
            for (const e of entrees) if (e.isIntersecting) { vus.unobserve(e.target); jouer(e.target); }
        }, { threshold: 0.45 });
        vues.forEach(v => vus.observe(v));
    }
}
