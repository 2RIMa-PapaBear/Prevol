import { aeroNightWindow, isAeroNight } from './nuit-aero.js';

// Avignon Caumont (LFMV), data/airports.json
const LAT = 43.9067, LON = 4.9019;
const bloc = document.querySelector('.nuit');
const EN = document.documentElement.lang === 'en';
const reduit = matchMedia('(prefers-reduced-motion: reduce)').matches;
const MIN = 60000, JOUR = 864e5;

const heure = (d) => {
    const [h, m] = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d).split(':');
    return EN ? `${h}:${m}` : `${+h} h ${m}`;
};
const duree = (ms) => {
    const t = Math.floor(ms / MIN), h = Math.floor(t / 60), m = t % 60;
    if (t < 1) return EN ? 'less than a minute' : 'moins d\'une minute';
    if (!h) return `${m} min`;
    return m ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h`;
};

export function etatDuJour(maintenant) {
    const w = aeroNightWindow(LAT, LON, maintenant);
    if (!w) return null;
    const nuit = isAeroNight(LAT, LON, maintenant);
    const rasant = !nuit && (maintenant - w.sunrise < 30 * MIN || w.sunset - maintenant < 30 * MIN);
    const jusqua = !nuit ? w.nightStart : maintenant < w.nightEnd ? w.nightEnd : aeroNightWindow(LAT, LON, new Date(+maintenant + JOUR)).nightEnd;
    return { w, nuit, lumiere: nuit ? 'nuit' : rasant ? 'soir' : 'jour', jusqua };
}

const X = 720, Y = 150, HORIZON = 96, HAUT = 84;
let decor = null;

function dessinerCourbe({ w }) {
    const debut = (+w.sunrise + +w.sunset) / 2 - JOUR / 2;
    const altitude = (t) => SunCalc.getPosition(new Date(t), LAT, LON).altitude;
    const maxi = altitude(debut + JOUR / 2);
    const x = (t) => (t - debut) / JOUR * X;
    const y = (t) => { const v = altitude(t) / maxi; return HORIZON - (v > 0 ? v * HAUT : v / (1 - v) * 58); };
    let d = '';
    for (let i = 0; i <= 96; i++) { const t = debut + i / 96 * JOUR; d += `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(t).toFixed(1)}`; }
    const a = x(+w.nightEnd), b = x(+w.nightStart);
    bloc.querySelector('.nuit-courbe').innerHTML = `<rect class="nuit-zone" x="0" y="0" width="${a}" height="${Y}"/><rect class="nuit-zone" x="${b}" y="0" width="${X - b}" height="${Y}"/><path class="nuit-horizon" d="M0 ${HORIZON}H${X}"/><path class="nuit-soleil" d="${d}"/><path class="nuit-limite" d="M${a} 0V${Y}M${b} 0V${Y}"/><circle class="nuit-astre" r="9"/>`;
    bloc.querySelector('.nuit-aube').textContent = heure(w.nightEnd);
    bloc.querySelector('.nuit-aube').style.left = `${a / X * 100}%`;
    bloc.querySelector('.nuit-debut').textContent = heure(w.nightStart);
    bloc.querySelector('.nuit-debut').style.left = `${b / X * 100}%`;
    const astre = bloc.querySelector('.nuit-astre');
    return { debut, poser: (t) => astre.setAttribute('transform', `translate(${x(t).toFixed(1)} ${y(t).toFixed(1)})`) };
}

let monte = reduit;
function actualiser() {
    const maintenant = new Date(), e = etatDuJour(maintenant);
    if (!e) return;
    document.documentElement.dataset.lumiere = e.lumiere;
    const reste = duree(e.jusqua - maintenant);
    bloc.querySelector('.nuit-reste').textContent = e.nuit
        ? (EN ? `Aeronautical night at Avignon until ${heure(e.jusqua)}` : `Nuit aéronautique à Avignon jusqu'à ${heure(e.jusqua)}`)
        : (EN ? `Aeronautical night at Avignon in ${reste}` : `Nuit aéronautique à Avignon dans ${reste}`);
    bloc.querySelector('.nuit-detail').textContent = e.nuit
        ? (EN ? `Day returns in ${reste}.` : `Retour du jour aéronautique dans ${reste}.`)
        : (EN ? `It starts at ${heure(e.jusqua)}, Paris time.` : `Elle commence à ${heure(e.jusqua)}, heure de Paris.`);
    decor = dessinerCourbe(e);
    decor.poser(monte ? +maintenant : decor.debut);
}

if (bloc) {
    actualiser();
    bloc.hidden = !decor;
    setInterval(actualiser, MIN);
    if (!reduit && decor) {
        new IntersectionObserver((entrees, obs) => {
            if (!entrees.some(e => e.isIntersecting)) return;
            obs.disconnect();
            let t0;
            requestAnimationFrame(function pas(t) {
                t0 ??= t;
                const p = Math.min(1, (t - t0) / 1200), a = 1 - (1 - p) ** 3;
                decor.poser(decor.debut + (Date.now() - decor.debut) * a);
                if (p < 1) requestAnimationFrame(pas); else monte = true;
            });
        }, { threshold: 0.6 }).observe(bloc);
    }
}
