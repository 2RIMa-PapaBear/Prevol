import { state, I18N, escapeHtml, fetchAvecRelais, memoGet, parseMetarQnhOat, parseWindGroupToKt, signalerModuleIndisponible, defilement, chargerModule } from './core.js';
import { getAirportByICAO, enrichAirport } from './ui-module.js';
if (typeof document !== 'undefined') {
    // Bouton « Inverser » du champ Waypoints et de la carte Trajet du panneau Route de la carte.
    document.addEventListener('click', (e) => {
        if (!e.target?.closest?.('.fp-invert-btn:not(.fp-return-btn), .mrp-inverser')) return;
        inverserPlanDeVol();
    });
    // Pastille « +N » de la barre de route : amène au champ Waypoints, où se règlent les autres arrêts.
    document.addEventListener('click', (e) => {
        if (!e.target?.closest?.('#route-escale-autres')) return;
        const wp = document.getElementById('fp-waypoints');
        if (!wp) return;
        wp.scrollIntoView({ behavior: defilement(), block: 'center' });
        wp.focus({ preventScroll: true });
    });
    document.addEventListener('click', (e) => {
        const btn = e.target?.closest?.('.fp-return-btn');
        if (!btn) return;
        // Le bouton de la barre de route est une bascule : actif, il rétablit l'aller simple.
        if (btn.id === 'route-return-btn' && btn.getAttribute('aria-pressed') === 'true') annulerRetour();
        else retourAuDepart({ miroir: btn.dataset.mode === 'miroir' });
    });
}
// Inverser le plan entier : le départ et l'arrivée s'échangent aussi. Sans cela, seuls les points
// intermédiaires changeaient d'ordre et la route faisait des allers-retours (145 NM devenaient 231 NM).
// Boucle (départ = arrivée, aller-retour) : seul l'ordre des points s'inverse, escales comprises.
export function inverserPlanDeVol() {
    const wpInput = document.getElementById('fp-waypoints');
    const fromInput = document.getElementById('route-from-input');
    const toInput = document.getElementById('route-to-input');
    const wps = parseWaypointsField(wpInput?.value || '');
    const inverse = [...wps].reverse();
    const dep = (fromInput?.value || '').trim().toUpperCase();
    const arr = (toInput?.value || '').trim().toUpperCase();
    const code = /^[A-Z][A-Z0-9]{3}$/;
    if (fromInput && toInput && code.test(dep) && code.test(arr) && dep !== arr) {
        _inverserPlanComplet(arr, inverse, dep);
        return;
    }
    if (!wpInput || wps.length < 2) return;
    const seq = [dep, ...inverse, arr];
    state.routePoses = inverserEscales(state.routePoses || [], seq);
    state.routeTouches = inverserEscales(state.routeTouches || [], seq);
    state.route = seq;
    wpInput.value = formatWaypointsField(inverse);
    wpInput.dispatchEvent(new Event('change'));
}
// Même enchaînement que la restauration d'un plan (flight-plan-io.js) : changer le départ et l'arrivée efface les
// points de passage, qui sont donc remis, avec les escales posées, une fois le plan du nouveau sens affiché.
function _inverserPlanComplet(nouveauDep, points, nouvelleArr) {
    const seq = [nouveauDep, ...points, nouvelleArr];
    // Les passages numérotés (« LFXX#2 ») suivent le sens inverse du vol.
    const poses = inverserEscales(state.routePoses || [], seq);
    const touches = inverserEscales(state.routeTouches || [], seq);
    const icaoInput = document.getElementById('icaoInput');
    const fromInput = document.getElementById('route-from-input');
    const toInput = document.getElementById('route-to-input');
    if (fromInput) fromInput.value = nouveauDep;
    if (icaoInput) {
        icaoInput.value = nouveauDep;
        document.getElementById('btn-fetch-metar')?.click();
    }
    state.route = seq;
    toInput.value = nouvelleArr;
    toInput.dispatchEvent(new Event('input'));
    state.route = seq;
    const appliquer = (essais) => {
        const fp = document.getElementById('flight-planner-panel');
        const wpInput = document.getElementById('fp-waypoints');
        const tete = fp?.querySelector('.fp-route')?.textContent || '';
        if (!wpInput || !tete.includes(nouveauDep) || !tete.includes(nouvelleArr)) {
            if (essais > 0) setTimeout(() => appliquer(essais - 1), 800);
            return;
        }
        state.route = seq;
        state.routePoses = poses;
        state.routeTouches = touches;
        wpInput.value = formatWaypointsField(points);
        wpInput.dispatchEvent(new Event('change'));
    };
    setTimeout(() => appliquer(20), 800);
}
let _lastPlanFrom = null;
let _lastPlanTo = null;
// Aller-retour : l'arrivée actuelle devient une étape posée et le départ devient l'arrivée.
// miroir : le retour repasse par les points de l'aller en sens inverse ; sinon retour direct.
export function retourAuDepart({ miroir = false } = {}) {
    const toInput = document.getElementById('route-to-input');
    const wpInput = document.getElementById('fp-waypoints');
    const dep = String(_lastPlanFrom || '').toUpperCase();
    const cur = (toInput?.value || '').trim().toUpperCase();
    if (!toInput || !/^[A-Z][A-Z0-9]{3}$/.test(dep) || !/^[A-Z][A-Z0-9]{3}$/.test(cur) || cur === dep) return;
    const wps = parseWaypointsField(wpInput?.value || '');
    // Photo de l'aller simple, pour que le bouton A/R puisse le rétablir d'un second clic.
    _allerSimple = {
        from: dep, to: cur, miroir, wps: wpInput?.value || '',
        poses: [...(state.routePoses || [])], touches: [...(state.routeTouches || [])],
        route: Array.isArray(state.route) ? [...state.route] : null,
    };
    const next = [...wps, cur, ...(miroir ? [...wps].reverse() : [])];
    // Retour en miroir : une escale de l'aller ne vaut que pour l'aller (1ᵉʳ passage) ; le retour reste en survol,
    // chaque passage se règle ensuite à part avec son bouton.
    const aller = (l) => (l || []).map(c => String(c).toUpperCase())
        .map(c => (miroir && wps.includes(c) ? `${c}#1` : c));
    state.routePoses = [...new Set([...aller(state.routePoses), cur])];
    state.routeTouches = aller(state.routeTouches).filter(c => escaleCode(c) !== cur);
    if (wpInput) wpInput.value = formatWaypointsField(next);
    state.route = [dep, ...next, dep];
    toInput.value = dep;
    toInput.dataset.leg2Posee = '1';
    toInput.dispatchEvent(new Event('input', { bubbles: true }));
    const isFr = state.lang === 'fr';
    _messageRoute(isFr
        ? `Aller-retour : escale à ${cur}, retour ${miroir ? 'par la même route' : 'direct'} à ${dep}`
        : `Round trip: stopover at ${cur}, ${miroir ? 'same route' : 'direct'} back to ${dep}`);
}
let _allerSimple = null;
// Second clic sur le bouton A/R : l'aller simple d'avant l'aller-retour revient tel quel (destination, points, escales).
export function annulerRetour() {
    const snap = _allerSimple;
    const toInput = document.getElementById('route-to-input');
    if (!snap || !toInput) return;
    _allerSimple = null;
    const wpInput = document.getElementById('fp-waypoints');
    if (wpInput) wpInput.value = snap.wps;
    state.routePoses = snap.poses;
    state.routeTouches = snap.touches;
    state.route = snap.route;
    toInput.value = snap.to;
    toInput.dataset.leg2Posee = '1';
    toInput.dispatchEvent(new Event('input', { bubbles: true }));
    const isFr = state.lang === 'fr';
    _messageRoute(isFr ? `Aller simple rétabli : ${snap.from} → ${snap.to}` : `One-way restored: ${snap.from} → ${snap.to}`);
}
// Arrêts de la route autres que le demi-tour, dans l'ordre de passage (un terrain repassé au retour compte deux fois).
function _autresArrets(demiTour) {
    const seq = Array.isArray(state.route) ? state.route.map(c => String(c).toUpperCase()) : [];
    const poses = (state.routePoses || []).map(c => String(c).toUpperCase());
    const touches = (state.routeTouches || []).map(c => String(c).toUpperCase());
    const vus = {};
    const out = [];
    for (const c of seq.slice(1, -1)) {
        vus[c] = (vus[c] || 0) + 1;
        const cle = [c, `${c}#${vus[c]}`];
        if (c === demiTour) continue;
        if (cle.some(k => poses.includes(k))) out.push({ code: c, tg: false });
        else if (cle.some(k => touches.includes(k))) out.push({ code: c, tg: true });
    }
    return out;
}
// Aller-retour restauré sans sa photo (page rechargée, plan importé) : l'aller simple se déduit de la route.
// Retour en miroir : points symétriques autour d'une escale posée au centre ; retour direct : dernier point posé.
function _deduireAllerSimple(dep) {
    const seq = Array.isArray(state.route) ? state.route.map(c => String(c).toUpperCase()) : [];
    if (seq.length < 3 || seq[0] !== dep || seq[seq.length - 1] !== dep) return null;
    const wps = seq.slice(1, -1), n = wps.length;
    const poses = (state.routePoses || []).map(c => String(c).toUpperCase());
    const touches = (state.routeTouches || []).map(c => String(c).toUpperCase());
    const pose = (c) => poses.includes(c) || poses.includes(`${c}#1`);
    const mid = (n - 1) / 2;
    const miroir = n >= 3 && n % 2 === 1 && pose(wps[mid]) && wps.every((c, i) => c === wps[n - 1 - i]);
    const escale = miroir ? wps[mid] : wps[n - 1];
    if (!escale || escale === dep || (!miroir && !poses.includes(escale))) return null;
    const allerWps = miroir ? wps.slice(0, mid) : wps.slice(0, -1);
    const versAller = (l) => [...new Set(l.filter(c => escaleCode(c) !== escale && !c.endsWith('#2'))
        .map(c => (c.endsWith('#1') ? escaleCode(c) : c)))];
    return {
        from: dep, to: escale, miroir, wps: formatWaypointsField(allerWps),
        poses: versAller(poses), touches: versAller(touches),
        route: allerWps.length ? [dep, ...allerWps, escale] : null,
    };
}
// Escale de l'aller-retour modifiée dans la barre de route : l'aller simple est repris avec la nouvelle
// escale pour destination, puis l'aller-retour est reconstruit (même mode, direct ou miroir).
export function changerEscale(icao) {
    const snap = _allerSimple;
    const code = String(icao || '').trim().toUpperCase();
    const inp = document.getElementById('route-escale-input');
    const toInput = document.getElementById('route-to-input');
    if (!snap || !toInput) return;
    if (!/^[A-Z][A-Z0-9]{3}$/.test(code) || code === snap.from || !getAirportByICAO(code)) {
        if (inp) inp.value = snap.to;
        if (code && code !== snap.to) {
            _messageRoute(state.lang === 'fr' ? `Escale refusée : ${code} n'est pas un terrain connu ou c'est le départ` : `Stopover rejected: ${code} is unknown or is the departure`);
        }
        return;
    }
    if (code === snap.to) return;
    const wpInput = document.getElementById('fp-waypoints');
    if (wpInput) wpInput.value = snap.wps;
    state.routePoses = [...snap.poses];
    state.routeTouches = [...snap.touches];
    const wps = parseWaypointsField(snap.wps);
    state.route = wps.length ? [snap.from, ...wps, code] : null;
    toInput.value = code;
    retourAuDepart({ miroir: !!snap.miroir });
}
// Message bref en bas de l'écran, lu par les lecteurs d'écran (role="status").
let _messageTimer = null;
function _messageRoute(texte) {
    let el = document.getElementById('route-message');
    if (!el) {
        el = document.createElement('div');
        el.id = 'route-message';
        el.className = 'route-message';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        document.body.appendChild(el);
    }
    el.textContent = texte;
    el.classList.add('visible');
    clearTimeout(_messageTimer);
    _messageTimer = setTimeout(() => el.classList.remove('visible'), 3500);
}
// Bouton « A/R » de la barre de route, à bascule : visible quand un plan aller est affiché (inactif),
// ou quand l'aller-retour qu'il a créé est affiché (actif, un clic rétablit l'aller simple).
export function majBoutonRetour(fromIcao, toIcao) {
    const btn = document.getElementById('route-return-btn');
    if (!btn) return;
    const from = String(fromIcao || '').toUpperCase(), to = String(toIcao || '').toUpperCase();
    const valides = /^[A-Z][A-Z0-9]{3}$/.test(from) && /^[A-Z][A-Z0-9]{3}$/.test(to);
    const aller = valides && from !== to;
    if (valides && from === to && _allerSimple?.from !== from) _allerSimple = _deduireAllerSimple(from);
    const actif = valides && from === to && _allerSimple?.from === from;
    // Un nouvel aller (autre destination ou autre départ) rend la photo caduque.
    if (aller || (valides && !actif)) _allerSimple = null;
    btn.hidden = !(aller || actif);
    btn.setAttribute('aria-pressed', actif ? 'true' : 'false');
    btn.classList.toggle('active', actif);
    const isFr = state.lang === 'fr';
    const lbl = btn.querySelector('.route-ar-lbl');
    if (lbl) lbl.textContent = isFr ? 'A/R' : 'R/T';
    if (aller) {
        btn.title = isFr
            ? `Faire un aller-retour : ${to} devient une escale et le vol revient à ${from} en direct`
            : `Make it a round trip: ${to} becomes a stopover and the flight returns direct to ${from}`;
    } else if (actif) {
        btn.title = isFr
            ? `Annuler l'aller-retour : revenir à l'aller simple ${from} → ${_allerSimple.to}`
            : `Undo the round trip: back to one-way ${from} → ${_allerSimple.to}`;
    }
    if (!btn.hidden) btn.setAttribute('aria-label', btn.title);
    // Escale de l'aller-retour, affichée entre le départ et la destination.
    const esc = document.getElementById('route-escale');
    if (esc) {
        esc.hidden = !actif;
        if (actif) {
            const code = _allerSimple.to;
            const nom = getAirportByICAO(code)?.name || '';
            esc.querySelector('.route-escale-lbl').textContent = isFr ? 'Posé' : 'Stop';
            const inp = esc.querySelector('#route-escale-input');
            if (inp && document.activeElement !== inp) inp.value = code;
            if (inp) inp.setAttribute('aria-label', isFr ? 'Escale de l’aller-retour' : 'Round-trip stopover');
            esc.title = (isFr ? `Escale posée à ${code}` : `Full-stop at ${code}`) + (nom ? ` (${nom})` : '')
                + (isFr ? ' : saisissez un autre terrain pour la changer' : ': type another airfield to change it');
        }
        // Pastille « +N » : les autres arrêts (posés ou touch-and-go) de la route, réglés dans le champ Waypoints.
        const autresBtn = esc.querySelector('#route-escale-autres');
        if (autresBtn) {
            const autres = actif ? _autresArrets(_allerSimple.to) : [];
            autresBtn.hidden = !autres.length;
            if (autres.length) {
                autresBtn.textContent = `+${autres.length}`;
                const liste = autres.map(a => `${a.code} (${a.tg ? 'T&G' : (isFr ? 'posé' : 'full stop')})`).join(', ');
                autresBtn.title = isFr
                    ? `${autres.length > 1 ? 'Autres arrêts' : 'Autre arrêt'} : ${liste}. Cliquez pour les modifier dans les waypoints.`
                    : `Other stop${autres.length > 1 ? 's' : ''}: ${liste}. Click to edit them in the waypoints.`;
                autresBtn.setAttribute('aria-label', autresBtn.title);
            }
        }
    }
}
import { getActiveAircraftId, getActiveAircraft, getFleet, updateAircraft, fuelCapacityOf } from './aircraft-fleet.js';
import { getActiveRunwayNameForIcao, evaluateTakeoffFromRaw, evaluateLandingFromRaw, evaluateLandingAtDestination, fetchTafWithFallback, getAircraftRef, stopoverIcaos, ftToMNeed, ftToMAvail } from './takeoff-performance.js';
import { showTakeoffWidget } from './takeoff-ui.js';
import { takeoffProfileSvg, landingProfileSvg, svgForPrint } from './takeoff-profile.js';
import { showFrequenciesWidget } from './frequencies-ui.js';
import { collectFileInputs, computeFileTiles, showFlightFile } from './flight-file.js';
import { getVacIndexInfo, getVacConsultedTs } from './vac-viewer.js';
import { getLastMetarObsMs } from './data-age.js';
import { getLastNotamFetchTs } from './notam.js';
import { getSelectedNotams, getCurrentNotams } from './notam.js';
import { computeWb, resolveLoads, stopBurnsL } from './wb-core.js';
import { makeCollapsible } from './collapsible.js';
import { nightCoverRows, computeFlightPlan, computeMultiLegFlightPlan, getDefaultAircraftPerf, greatCircleDistanceNm, leg2Bilan, RESERVES, computeLocalFuelDevis, localFlightIsNight, heureDuVolMs, vfrCruiseLevel, magneticTrackDeg, navLogLegs, meanGroundSpeedKt, routeTitleCodes, legMapLabel, escaleCode, basculerEscale, inverserEscales, passagesEscale, minutesJusquAtterrissage } from './flight-planner.js';
// Angle sur trois chiffres (000-359), vide si inconnu.
// Schéma de piste du PDF : le SVG de l'écran (takeoff-profile.js) rendu en image, pour que
// le dossier imprimé montre exactement la même représentation.
const PROFILE_PRINT_W = 600;
async function _profilePng(svg) {
    try {
        const src = svgForPrint(svg);
        const vb = src.match(/viewBox="0 0 ([0-9.]+) ([0-9.]+)"/);
        if (!vb) return null;
        const w = Number(vb[1]), h = Number(vb[2]), k = 3;
        const url = URL.createObjectURL(new Blob([src], { type: 'image/svg+xml' }));
        try {
            const img = new Image();
            await new Promise((ok, ko) => { img.onload = ok; img.onerror = ko; img.src = url; });
            const cv = document.createElement('canvas');
            cv.width = Math.round(w * k); cv.height = Math.round(h * k);
            const c = cv.getContext('2d');
            c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, cv.width, cv.height);
            c.drawImage(img, 0, 0, cv.width, cv.height);
            return { url: cv.toDataURL('image/png'), ratio: h / w };
        } finally { URL.revokeObjectURL(url); }
    } catch { return null; }
}
// Étapes posées d'un plan multi-tronçons (codes OACI, dans l'ordre du vol).
const _stopsPosees = (plan) => (Array.isArray(plan?.waypoints) && plan.waypoints.length > 2)
    ? stopoverIcaos(plan.waypoints.map(w => w.icao),
        plan.waypoints.slice(1).filter((w, i) => plan.legPoses?.[i]).map(w => w.icao))
    : [];
// Profil vertical par tronçon (écran et PDF), tiré des mêmes tronçons que le log.
const _legProfile = (plan) => navLogLegs(plan).filter(r => !r.diversion)
    .map(r => ({ altFt: r.zRetFt, gsKt: r.gsKt, nm: r.distNm, poseEnd: r.poseEnd }));
const _deg3 = v => (Number.isFinite(v) ? String(Math.round(v) % 360).padStart(3, '0') : '');
import { profileLengthKm } from './route-elevation.js';
import { flightIsNight } from './engine.js';
import { fenetreVol } from './notam-hazards.js';
import { evaluateVfrMinima, collectVfrMinima } from './vfr-minima.js';
import { getActiveRunwaySurfaceInfo, isSoftSurface } from './runway-surface.js';
import { getEnRouteAlternates } from './alternates.js';
import { renderElevationChart, clearElevationChart, setCloudSection } from './elevation-chart.js';
import { fetchCloudSection } from './cloud-section.js';
import { effectiveLegAltitudes } from './leg-altitudes.js';
import { renderAgglomerationSection } from './agglomerations-ui.js';
import { renderObstacleSection } from './obstacles-route-ui.js';
import { renderParcsSection } from './parcs-nationaux-ui.js';
import { setMapRoutePlan } from './map-route-panel.js';
import { retirerPoint } from './retrait-point.js';
import { fetchAirportByIcao } from './openaip.js';
import { loadFreqSources, getAirportFreqs, frequencePrincipale } from './freq-sia.js';
import { getSiaAirfield } from './sia-data.js';

const LS_PERF_PREFIX = 'ac-perf-';
function _coordsOf(icao) {
    const memo = memoGet(icao);
    const apt = memo?.lat == null ? getAirportByICAO(icao) : null;
    const lat = memo?.lat ?? apt?.lat ?? null;
    const lon = memo?.lon ?? apt?.lon ?? null;
    return (lat != null && lon != null) ? { lat, lon } : null;
}
// Heure de départ du plan : celle du champ « Départ (UTC) », sinon maintenant. Une heure déjà passée de plus
// d'une heure désigne le lendemain (même règle que la fenêtre des NOTAM).
const _departPlanMs = () => fenetreVol(Date.now(), state.planDepartHour).fromMs;
const _hZ = (ms) => { const d = new Date(ms); return String(d.getUTCHours()).padStart(2, '0') + 'h' + String(d.getUTCMinutes()).padStart(2, '0') + 'Z'; };
// Heure de départ saisie, pour le log de nav PDF : jour (JJ/MM) et heure UTC, vides si le champ est vide.
function _departPourPdf() {
    if (state.planDepartHour == null) return { departJour: '', departHeure: '' };
    const ms = _departPlanMs();
    const d = new Date(ms);
    return {
        departJour: String(d.getUTCDate()).padStart(2, '0') + '/' + String(d.getUTCMonth() + 1).padStart(2, '0'),
        departHeure: _hZ(ms),
    };
}
function _renderDepartHint(body, plan, isFr) {
    const depMs = _departPlanMs();
    const d = new Date(depMs);
    const h = _hZ(depMs);
    const dur = minutesJusquAtterrissage(plan);
    const arr = _hZ(depMs + dur * 60000);
    const jour = d.toLocaleDateString(isFr ? 'fr-FR' : 'en-GB', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
    const hint = document.createElement('div');
    hint.id = 'fp-depart-hint';
    hint.style.cssText = 'margin:6px 0 10px;font-size:var(--fs-legende);color:var(--text-muted);';
    hint.textContent = isFr
        ? `Départ le ${jour} à ${h}, arrivée estimée ${arr} : vent en altitude, nuit et nuages calculés pour ces heures.`
        : `Departure on ${jour} at ${h}, estimated arrival ${arr}: winds aloft, night and clouds computed for these times.`;
    const first = body.querySelector('.fp-result') || body.firstElementChild;
    body.insertBefore(hint, first);
}
function _nightAtEndpoints(plan, fromIcao, toIcao) {
    try {
        const wps = (plan?.isMultiLeg && Array.isArray(plan.waypoints) && plan.waypoints.length)
            ? plan.waypoints : null;
        const dep = wps ? wps[0] : _coordsOf(fromIcao);
        const dest = wps ? wps[wps.length - 1] : _coordsOf(toIcao);
        const dur = minutesJusquAtterrissage(plan);
        return flightIsNight(dep, dest, _departPlanMs(), dur, RESERVES.DAY_MIN) === true;
    } catch { return false; }
}
function _renderNightHint(body, isFr) {
    const hint = document.createElement('div');
    hint.id = 'fp-night-hint';
    hint.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:6px 0 10px;padding:8px 10px;border:1px solid #F59E0B;border-radius:8px;background:rgba(245,158,11,0.12);font-size:var(--fs-legende);';
    const txt = document.createElement('span');
    txt.style.cssText = 'flex:1 1 220px;color:var(--text-color);';
    txt.textContent = isFr
        ? 'Nuit détectée (départ, arrivée ou réserve dans la nuit aéronautique) — calcul « jour » choisi à la main (réserve 30 min, marge 1000 ft).'
        : 'Night detected (departure, arrival or reserve within aeronautical night) — “day” calculation chosen by hand (30 min reserve, 1000 ft clearance).';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = isFr ? 'Passer en calcul nuit (45 min)' : 'Switch to night (45 min)';
    btn.style.cssText = 'flex:0 0 auto;background:#F59E0B;color:#111A2C;border:none;border-radius:6px;padding:6px 10px;font-weight:700;font-size:var(--fs-legende);cursor:pointer;';
    btn.addEventListener('click', () => {
        _nightChoice = null;
        const night = document.querySelector('#fp-night');
        if (night) {
            night.checked = true;
            night.dispatchEvent(new Event('change'));
        }
        _nightChoice = null;
    });
    hint.append(txt, btn);
    const first = body.querySelector('.fp-result') || body.firstElementChild;
    body.insertBefore(hint, first);
}
// Avion limité au VFR de jour (manuel de vol) et vol de nuit : alerte rouge en tête du résultat, au-dessus de l'avis « nuit détectée »
function _renderDayOnlyAlert(body, isFr) {
    const ac = getActiveAircraft() || {};
    const alert = document.createElement('div');
    alert.id = 'fp-dayonly-alert';
    alert.setAttribute('role', 'alert');
    alert.style.cssText = 'margin:6px 0 10px;padding:8px 10px;border:1px solid #EF4444;border-radius:8px;background:rgba(239,68,68,0.12);color:var(--text-color);font-size:var(--fs-legende);';
    const nom = escapeHtml(ac.registration || ac.name || '');
    alert.innerHTML = isFr
        ? `<strong>${nom}</strong> est limité au <strong>VFR de jour</strong> par son manuel de vol : ce vol se fait en partie de nuit. Choisissez un autre avion ou un autre horaire.`
        : `<strong>${nom}</strong> is limited to <strong>day VFR</strong> by its flight manual: part of this flight is at night. Choose another aircraft or another time.`;
    const first = body.querySelector('#fp-night-hint') || body.querySelector('.fp-result') || body.firstElementChild;
    body.insertBefore(alert, first);
}
function _getMainFreq(icao) {
    const apt = getAirportByICAO(icao);
    if (!apt?.frequencies?.length) return null;
    const primary = apt.frequencies.find(f => f.primary) || apt.frequencies.find(f => f.type === 'TWR' || f.type === 'AFIS');
    return primary || apt.frequencies[0];
}
function _legMainFreq(icao) {
    const { freqs } = getAirportFreqs(icao, getAirportByICAO(icao)?.frequencies || []);
    return frequencePrincipale(freqs, getAirportByICAO(icao)?.name || '');
}
function _preloadWaypointFreqs(plan, reRenderFn) {
    if (!plan?.waypoints) return;
    const missing = plan.waypoints.filter(w => !_getMainFreq(w.icao) && !getAirportByICAO(w.icao)?.freeWp);
    if (!missing.length) return;
    Promise.all(missing.map(w =>
        fetchAirportByIcao(w.icao).then(e => { if (e) enrichAirport(w.icao, e); }).catch(() => {})
    )).then(() => { if (typeof reRenderFn === 'function') reRenderFn(); });
}
function _readPerf(acId) {
    const def = getDefaultAircraftPerf();
    if (!acId) return def;
    const ac = getFleet().find(a => a.id === acId) || {};
    let tasKt = typeof ac.cruiseSpeedKt === 'number' ? ac.cruiseSpeedKt : null;
    let fuelBurnLph = typeof ac.fuelBurnLph === 'number' ? ac.fuelBurnLph : null;
    if (tasKt == null || fuelBurnLph == null) {
        try {
            const raw = localStorage.getItem(LS_PERF_PREFIX + acId);
            if (raw) {
                const p = JSON.parse(raw);
                if (tasKt == null && typeof p.tasKt === 'number') tasKt = p.tasKt;
                if (fuelBurnLph == null && typeof p.fuelBurnLph === 'number') fuelBurnLph = p.fuelBurnLph;
            }
        } catch {   }
    }
    return {
        tasKt: tasKt ?? def.tasKt,
        fuelBurnLph: fuelBurnLph ?? def.fuelBurnLph,
        tasDefaut: tasKt == null,
        burnDefaut: fuelBurnLph == null,
        reserveExtraMin: Number.isFinite(ac.reserveExtraMin) ? ac.reserveExtraMin : (def.reserveExtraMin ?? 0),
        unusableFuelL: (ac.unusableFuelL > 0) ? ac.unusableFuelL : (def.unusableFuelL ?? 0),
        isULM: !!ac.isULM,
    };
}

function _writePerf(acId, tasKt, fuelBurnLph) {
    if (!acId) return;
    updateAircraft(acId, { cruiseSpeedKt: tasKt, fuelBurnLph });
    try { localStorage.removeItem(LS_PERF_PREFIX + acId); } catch {   }
}
let _recalculating = false;
let _plannerToken = 0;
let _tasManual = null;
let _nightChoice = null;

export async function showFlightPlanner(fromIcao, toIcao) {
    const dest = String(toIcao || '').toUpperCase();
    if (/^[A-Z][A-Z0-9]{3}$/.test(dest) && dest !== String(fromIcao || '').toUpperCase()) {
        evaluateLandingAtDestination(dest).catch(() => {});
    }
    const container = document.getElementById('flight-planner-panel');
    if (!container) return;
    loadFreqSources();
    const seq0 = Array.isArray(state.route) ? state.route : [];
    const boucle = String(fromIcao || '').toUpperCase() === String(toIcao || '').toUpperCase()
        && seq0.length >= 3
        && String(seq0[0]).toUpperCase() === String(fromIcao).toUpperCase()
        && String(seq0[seq0.length - 1]).toUpperCase() === String(toIcao).toUpperCase();
    if (!fromIcao || !toIcao || (fromIcao === toIcao && !boucle)) {
        majBoutonRetour(null, null);
        container.style.display = 'none';
        setMapRoutePlan(null);
        // Plus de trajet (boucle ramenée au seul terrain de départ) : le profil d'élévation de l'ancien s'efface aussi.
        clearElevationChart('elevation-profile-container');
        if (state._navIsNight) {
            state._navIsNight = false;
            chargerModule('./go-nogo.js').then(m => m.renderGoNoGo()).catch(() => {});
        }
        return;
    }
    _lastPlanFrom = String(fromIcao).toUpperCase();
    _lastPlanTo = String(toIcao).toUpperCase();
    majBoutonRetour(fromIcao, toIcao);
    const myToken = ++_plannerToken;

    const isFr = state.lang === 'fr';
    const acId = getActiveAircraftId();
    const perf = _readPerf(acId);

    const body = makeCollapsible(container, isFr ? 'Calcul de navigation' : 'Flight plan', 'route');

    let cruiseAlt = 2500;
    const altInput = body.querySelector('#fp-cruise-alt');
    if (altInput && altInput.value) cruiseAlt = parseInt(altInput.value, 10);
    const tasManual = _tasManual && _tasManual.acId === acId ? _tasManual.value : null;
    let tasKt = tasManual ?? perf.tasKt;
    const burn = perf.fuelBurnLph;
    const nightKey = `${String(fromIcao).toUpperCase()}|${String(toIcao).toUpperCase()}`;
    if (_nightChoice && _nightChoice.key !== nightKey) _nightChoice = null;
    let isNight = _nightChoice ? _nightChoice.night : !!state._navIsNight;

    _renderLoading(body, fromIcao, toIcao, cruiseAlt, tasKt, burn, isNight, isFr);
    const seq = Array.isArray(state.route) ? state.route : [];
    const route = (seq.length >= 3
        && String(seq[0]).toUpperCase() === fromIcao.toUpperCase()
        && String(seq[seq.length - 1]).toUpperCase() === toIcao.toUpperCase())
        ? seq : [fromIcao, toIcao];
    const legAltitudesFt = effectiveLegAltitudes(route, cruiseAlt);
    const departMs = _departPlanMs();
    const _compute = (night) => route.length >= 3
        ? computeMultiLegFlightPlan(route, { cruiseAltFt: cruiseAlt, legAltitudesFt, tasKt, fuelBurnLph: burn, isNight: night, isULM: !!perf.isULM, diversionIcao: state.diversionIcao || null, reserveExtraMin: perf.reserveExtraMin ?? 0, unusableFuelL: perf.unusableFuelL ?? 0, climbFpm: perf.climbFpm, climbBurnLph: perf.climbBurnLph, departMs, poses: state.routePoses || [], touches: state.routeTouches || [] })
        : computeFlightPlan(fromIcao, toIcao, { cruiseAltFt: cruiseAlt, legAltitudesFt, tasKt, fuelBurnLph: burn, isNight: night, isULM: !!perf.isULM, diversionIcao: state.diversionIcao || null, reserveExtraMin: perf.reserveExtraMin ?? 0, unusableFuelL: perf.unusableFuelL ?? 0, climbFpm: perf.climbFpm, climbBurnLph: perf.climbBurnLph, departMs });
    let plan = await _compute(isNight);
    if (myToken !== _plannerToken) return;
    const autoNight = !!plan && _nightAtEndpoints(plan, fromIcao, toIcao);
    if (!_nightChoice && plan && autoNight !== isNight) {
        isNight = autoNight;
        plan = await _compute(isNight);
        if (myToken !== _plannerToken) return;
    }
    if (plan) {
        plan.nightAuto = autoNight;
        plan.nightSource = _nightChoice ? 'manual' : 'auto';
        plan.tasSource = tasManual != null ? 'manual' : 'aircraft';
        plan.perfDefauts = { tas: tasManual == null && !!perf.tasDefaut, burn: !!perf.burnDefaut };
    }
    const navNightBefore = state._navIsNight === true;
    state._navIsNight = !!plan && (isNight || autoNight);
    if (navNightBefore !== state._navIsNight) {
        chargerModule('./go-nogo.js').then(m => m.renderGoNoGo()).catch(() => {});
    }

    setMapRoutePlan(plan, isFr);
    if (!plan) {
        _renderError(body, fromIcao, toIcao, isFr);
        container.style.display = 'block';
        return;
    }

    if (tasManual != null) _writePerf(acId, tasKt, burn);

    _renderResult(body, plan, isFr, isNight, cruiseAlt, tasKt, burn);
    container.style.display = 'block';
    if (plan.isMultiLeg && plan.waypoints) {
        _preloadWaypointFreqs(plan, () => {
            if (!_recalculating && myToken === _plannerToken) _renderResult(body, plan, isFr, isNight, cruiseAlt, tasKt, burn);
        });
    }

    if (plan.elevationProfile) {
        const waypoints = (plan.isMultiLeg && plan.waypoints)
            ? plan.waypoints.map(w => ({ icao: w.icao, name: _wpDisplayName(w.icao), lat: w.lat, lon: w.lon }))
            : null;
        const legProfile = _legProfile(plan);
        renderElevationChart('elevation-profile-container', plan.elevationProfile, cruiseAlt, fromIcao, toIcao, waypoints, plan.routeAirspaces, legProfile, plan.clearanceRegFt, plan.clearanceLegalFt);
        const prof = plan.elevationProfile;
        const totalMin = plan.isMultiLeg ? (plan.totalTimeMin || 0) : (plan.legTimeMin || 0);
        fetchCloudSection(prof.points, { totalMinutes: totalMin, departMs })
            .then(sec => { if (myToken === _plannerToken && sec) setCloudSection(sec, prof); })
            .catch(() => { });
    } else {
        clearElevationChart('elevation-profile-container');
    }
    showTakeoffWidget(state.requestedIcao || fromIcao);
    showFrequenciesWidget(state.requestedIcao || fromIcao);
    showFlightFile();
    try { document.dispatchEvent(new CustomEvent('windlayer:plan-alt')); } catch {   }
}
if (typeof document !== 'undefined') {
    document.addEventListener('fleet-changed', () => {
        const id = getActiveAircraftId();
        if (_tasManual && _tasManual.acId !== id) _tasManual = null;
        const panel = document.getElementById('flight-planner-panel');
        if (_lastPlanFrom && _lastPlanTo && panel && panel.style.display !== 'none' && !_recalculating) {
            showFlightPlanner(_lastPlanFrom, _lastPlanTo);
        }
    });
    document.addEventListener('diversion-changed', (e) => {
        const { from, to } = e.detail || {};
        if (from && to) showFlightPlanner(from, to);
    });
    window.addEventListener('leg-alt-changed', (e) => {
        const { from, to } = e.detail || {};
        if (from && to) showFlightPlanner(String(from).toUpperCase(), String(to).toUpperCase());
    });
}

function _renderLoading(container, from, to, alt, tas, burn, isNight, isFr) {
    const fromName = getAirportByICAO(from)?.name || from;
    const toName = getAirportByICAO(to)?.name || to;

    container.innerHTML = `
        <div class="fp-route-line">${escapeHtml(from)} → ${escapeHtml(to)}</div>
        ${_renderInputs(from, to, fromName, toName, alt, tas, burn, isNight, isFr)}
        <div class="fp-loading fp-empty">
            <i data-lucide="loader-2" style="width:20px;height:20px;animation:spin 1s linear infinite;vertical-align:middle;margin-right:6px;"></i>
            ${isFr ? 'Récupération des vents et du relief...' : 'Fetching winds and terrain...'}
        </div>
    `;
    if (window.lucide) window.lucide.createIcons({ root: container });
    _wireInputs(container, from, to);
}
function _divWindTxt(isFr) {
    return isFr
        ? 'Tronçon impossible avec ce vent : vent plus fort que la TAS (de face ou de travers) sur la branche de dégagement — pas de calcul carburant'
        : 'Leg impossible with this wind: wind (head or cross) stronger than TAS on the alternate leg — no fuel computed';
}
export function impossibleLegsLabel(plan, isFr) {
    const legs = plan?.isMultiLeg ? (plan.legs || []) : (plan ? [plan] : []);
    const ko = legs.filter(l => l.gsFallback).map(l => `${l.from?.icao || ''} → ${l.to?.icao || ''}`);
    if (plan?.fuel?.diversion?.impossible) ko.push(`${isFr ? 'dégagement' : 'alternate'} ${plan.fuel.diversion.icao}`);
    if (!ko.length) return '';
    return isFr
        ? `Tronçon impossible avec ce vent (${ko.join(', ')}) : vent plus fort que la vitesse propre (de face ou de travers) — pas de calcul carburant.`
        : `Leg impossible with this wind (${ko.join(', ')}): wind (head or cross) stronger than true airspeed — no fuel computed.`;
}
async function _generateNavLogPdf(opts = {}) {
    try {
        await _generateNavLogPdfInto(opts);
    } catch (err) {
        console.error('Nav log PDF generation failed:', err);
        signalerModuleIndisponible(err);
    }
}
export async function printFlightFile({ fuelShort = null, onStart = null } = {}) {
    const isFr = state.lang === 'fr';
    const local = !(typeof document !== 'undefined' && document.body?.classList.contains('mode-nav'));
    const ok = await _confirmNavLogPdf(isFr, { file: true, local, fuelShort });
    if (!ok) return;
    onStart?.();
    await _generateNavLogPdf({ file: true, local });
}

async function _generateNavLogPdfInto({ file = false, local = false } = {}) {
    const { drawNavLogPdf, drawNotamAnnex, drawFileCover, drawWeatherPage, drawVacPages, drawElevationProfilePage, drawSigwxPages, drawSigwxAbsence, sigwxManquantes, poserChampsLog, CHAMP_HEA, CHAMP_HRA } = await import('./navlog-pdf.js');
    // Ce qu'il faut à la saisie en vol : point d'arrivée de chaque ligne (passage GPS) et temps
    // de branche (HEA). La ligne de dégagement n'est pas suivie : on n'y va qu'en cas de besoin.
    const _metaSaisie = (lignesNav, branches, volLocal) => {
        if (volLocal) return { points: [], lignes: [] };
        const lignes = lignesNav.map((r, i) => ({ champHea: CHAMP_HEA(i), champHra: CHAMP_HRA(i), tavMin: r.tavMin ?? null, diversion: !!r.diversion }));
        const points = [];
        lignesNav.forEach((r, i) => {
            if (r.diversion) return;
            const to = branches[i]?.to;
            const apt = to?.lat == null ? getAirportByICAO(r.toIcao) : null;
            const lat = to?.lat ?? apt?.lat, lon = to?.lon ?? apt?.lon;
            if (Number.isFinite(lat) && Number.isFinite(lon)) points.push({ champ: CHAMP_HRA(i), code: r.toIcao || '', lat, lon });
        });
        return { points, lignes: lignes.filter(l => !l.diversion) };
    };
    const { drawFlightMapPage } = await import('./flight-map-pdf.js');
    const { buildFlightMapData } = await import('./flight-map-collect.js');
    let stash = state._lastNavPlan;
    if (local) {
        const icao = String(state.requestedIcao || '').toUpperCase();
        const apt = getAirportByICAO(icao);
        const memo = memoGet(icao);
        const lat = memo?.lat ?? apt?.lat ?? null;
        const lon = memo?.lon ?? apt?.lon ?? null;
        if (!/^[A-Z][A-Z0-9]{3}$/.test(icao) || lat == null || lon == null) return;
        const ac0 = getActiveAircraft() || {};
        const burn = ac0.fuelBurnLph ?? 35;
        const min = parseInt(document.getElementById('wb-local-min')?.value, 10) || 0;
        const devis = computeLocalFuelDevis(min, ac0, localFlightIsNight(icao, min));
        stash = {
            plan: {
                from: { icao, lat, lon, elevFt: apt?.elevation ?? null },
                to: { icao, lat, lon, elevFt: apt?.elevation ?? null },
                distanceNm: null, distanceKm: null,
                trueCourse: null, magHeading: null, trueHeading: null,
                wind: null, windCorrection: {}, groundSpeed: null,
                legTimeMin: min,
                fuel: {
                    tripFuelL: devis.tripFuelL, groundMin: devis.groundMin, groundL: devis.groundL,
                    reserveMin: devis.reserveMin, reserveL: devis.reserveL, unusableL: devis.unusableL,
                    totalL: devis.totalL,
                    diversionL: 0, diversion: null,
                },
                cruiseAltFt: null, tasKt: null, declination: null,
                elevationProfile: null, obstacles: [], clearance: null,
                routeAirspaces: null, waypoints: null, legs: null,
            },
            tas: null, alt: null, burn, isNight: false, isFr: state.lang === 'fr',
        };
    }
    if (!stash?.plan) return;
    const { plan, tas } = stash;
    if (!window.jspdf?.jsPDF) {
        try { await window.__chargerLib('vendor/jspdf.umd.min.js'); }
        catch { console.warn('jsPDF indisponible (vendor/jspdf.umd.min.js)'); return; }
    }
    let vacPagesData = [];
    // Cartes VAC de tous les terrains du vol : départ, étapes posées, arrivée, dégagement.
    async function _collectVacPages() {
        const out = [];
        try {
            const { vacPageImages } = await import('./vac-viewer.js');
            const fr = state.lang === 'fr';
            const stops = (!local && isMulti) ? _stopsPosees(plan).filter(c => c !== toIcao) : [];
            const terrains = [
                [fromIcao, fr ? 'Départ' : 'Dep.'],
                ...stops.map(c => [c, fr ? 'Étape' : 'Stop']),
                [toIcao, fr ? 'Arrivée' : 'Arr.'],
                [state.diversionIcao, fr ? 'Dégagement' : 'Alt.'],
            ];
            const vus = new Set();
            for (const [icao, role] of terrains) {
                if (!icao || vus.has(icao)) continue;
                vus.add(icao);
                const r = await vacPageImages(icao);
                if (r?.pages?.length) out.push({ icao, label: `${role} ${icao}`, airac: r.airac, pages: r.pages });
            }
        } catch (e) { console.warn('cartes VAC ignorées :', e.message); }
        return out;
    }

    const isMulti = Array.isArray(plan.legs) && plan.legs.length > 0;
    const legs = isMulti ? plan.legs : [{
        from: plan.from, to: plan.to, distanceNm: plan.distanceNm,
        trueCourse: plan.trueCourse, magHeading: plan.magHeading, legTimeMin: plan.legTimeMin,
    }];
    const fromIcao = legs[0].from.icao;
    const toIcao = legs[legs.length - 1].to.icao;
    const totalNm = isMulti ? plan.totalDistanceNm : plan.distanceNm;
    const totalMin = isMulti ? plan.totalTimeMin : plan.legTimeMin;
    let metarRaw = '', qnh = null, windDir = null, windKt = null;
    try {
        metarRaw = String(await fetchAvecRelais(`https://aviationweather.gov/api/data/metar?ids=${fromIcao}&format=raw`) || '').trim().split('\n')[0] || '';
        qnh = parseMetarQnhOat(metarRaw).qnh ?? null;
        const wGrp = parseWindGroupToKt(metarRaw);
        if (wGrp) { windDir = wGrp.variable ? 'VRB' : wGrp.dir; windKt = wGrp.speed; }
    } catch {  }

    const ac = getActiveAircraft() || {};
    const decl = plan.declination ?? 0;
    const rwyWind = (windKt != null && windDir != null)
        ? { dir: windDir === 'VRB' ? null : windDir, speed: windKt }
        : null;
    const runway = getActiveRunwayNameForIcao(fromIcao, rwyWind, decl) || '';
    const prof = plan.elevationProfile;
    // Tronçons : même source que l'écran (navLogLegs), seule la mise en forme est faite ici.
    const navLegs = navLogLegs(plan, { tasKt: tas });
    const _v = v => v ?? '';
    const rows = local ? [] : navLegs.map(r => ({
        from: _wpDisplayName(r.fromIcao), to: _wpDisplayName(r.toIcao), diversion: r.diversion || undefined,
        distRemain: r.distRemainNm != null ? Math.round(r.distRemainNm) : '', dist: r.distNm != null ? Math.round(r.distNm) : '',
        zSecu: _v(r.zSecuFt), zRet: _v(r.zRetFt),
        rm: _deg3(r.rmDeg), cm: _deg3(r.cmDeg),
        tsv: _v(r.tsvMin), tav: _v(r.tavMin),
        pose: r.pose, touch: r.touch,
    }));
    const div = plan.fuel?.diversion;

    const h = Math.floor((totalMin || 0) / 60), m = Math.round((totalMin || 0) % 60);
    const timeLabel = totalMin ? (h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`) : '';
    const firstLeg = legs[0];
    const wc = (isMulti ? firstLeg.windCorrection : plan.windCorrection) || {};
    const fuel = plan.fuel || {};
    const fmtEte = (min) => {
        if (!min || min < 0) return '—';
        const eh = Math.floor(min / 60), em = Math.round(min % 60);
        return eh > 0 ? `${eh}h${String(em).padStart(2, '0')}` : `${em} min`;
    };
    const legFreq = (icao) => {
        const f = _legMainFreq(icao);
        return f ? `${f.freq.toFixed(3)}${f.type ? ' ' + f.type : ''}` : '';
    };
    const calc = {
        isFr: state.lang === 'fr',
        local,
        fromIcao, toIcao,
        routeTitle: routeTitleCodes(plan).map(_wpDisplayName).join(' - '),
        fromName: getAirportByICAO(fromIcao)?.name || fromIcao,
        toName: getAirportByICAO(toIcao)?.name || toIcao,
        waypoints: (isMulti && plan.waypoints?.length > 2)
            ? plan.waypoints.slice(1, -1).map(w => _wpDisplayName(w.icao)).join(' · ') : '',
        cruiseAltFt: stash.alt ?? plan.cruiseAltFt, tasKt: tas,
        fuelBurnLph: stash.burn ?? '', isNight: !!stash.isNight,
        ..._departPourPdf(),
        perfSource: plan.tasSource === 'manual' ? 'manual' : 'aircraft',
        aircraftName: getActiveAircraft()?.registration || getActiveAircraft()?.name || '',
        distanceNm: totalNm != null ? Math.round(totalNm) : '',
        distanceKm: (() => { const km = isMulti ? plan.totalDistanceKm : plan.distanceKm; return km != null ? Math.round(km) : ''; })(),
        trueCourse: firstLeg.trueCourse ?? '', magHeading: firstLeg.magHeading ?? '',
        declination: plan.declination ?? 0,
        wind: plan.wind || null, ventIndisponible: !!plan.ventIndisponible, driftDeg: wc.driftDeg,
        groundSpeed: meanGroundSpeedKt(isMulti ? plan.legs : [plan]) ?? '',
        timeLabel,
        fuel: {
            tripL: fuel.tripFuelL, reserveL: fuel.reserveL, totalL: fuel.totalL,
            legsL: navLogLegs(plan).totalFuelL ?? fuel.tripFuelL,
            reserveMin: fuel.reserveMin ?? (stash.isNight ? RESERVES.NIGHT_MIN : RESERVES.DAY_MIN),
            groundMin: fuel.groundMin ?? 0, groundL: fuel.groundL ?? 0,
            diversionL: fuel.diversionL || 0,
            unusableL: fuel.unusableL || 0,
            divIcao: fuel.diversion?.icao || null,
            divDistNm: fuel.diversion?.distNm ?? null,
            divTimeMin: fuel.diversion?.timeMin ?? null,
        },
        clearance: plan.clearance ? {
            maxFt: plan.elevationProfile?.maxFt ?? '',
            minClearanceFt: plan.clearance.minClearanceFt, level: plan.clearance.level,
            clearanceRegFt: plan.clearanceRegFt ?? 1000,
            clearanceLegalFt: plan.clearanceLegalFt ?? 500,
            belowTerrain: !!plan.clearance.belowTerrain,
        } : null,
        isMultiLeg: isMulti,
        legs: navLegs.map(r => ({
            from: _wpDisplayName(r.fromIcao), to: _wpDisplayName(r.toIcao), dist: r.distNm != null ? Math.round(r.distNm) : '',
            hdg: r.cmDeg ?? '', eteLabel: fmtEte(r.tavMin),
            fuelL: r.fuelL ?? '', freq: legFreq(r.toIcao),
            pose: r.pose, touch: r.touch, diversion: r.diversion || undefined,
        })),
    };
    const FT_TO_M = ft => ftToMNeed(ft);
    const FT_TO_M_DISPO = ft => ftToMAvail(ft);
    const isFr3 = state.lang === 'fr';
    let takeoff = null;
    const mT = metarRaw.match(/\s(M?\d{2})\/M?\d{2}\s/);
    const oat = mT ? (mT[1].startsWith('M') ? -parseInt(mT[1].slice(1), 10) : parseInt(mT[1], 10)) : null;
    if (qnh != null && oat != null) {
        const t = evaluateTakeoffFromRaw(fromIcao, {
            raw: metarRaw, qnh, oat,
            elevationFt: getSiaAirfield(fromIcao)?.elevFt ?? getAirportByICAO(fromIcao)?.elevation ?? null,
        });
        if (t) {
            const surf = getActiveRunwaySurfaceInfo(fromIcao);
            const acRef = getAircraftRef();
            takeoff = {
                da: t.da,
                groundRollM: FT_TO_M(t.groundRoll), fiftyFtM: FT_TO_M(t.fiftyFt),
                fiftyMarM: FT_TO_M(t.fiftyMargined ?? t.fiftyFt * 1.2), marginPct: t.marginPct ?? 20,
                runwayLengthM: t.runwayLength != null ? FT_TO_M_DISPO(t.runwayLength) : null,
                distLabel: t.declared ? `TORA ${t.declared.tora} / TODA ${t.declared.toda}` : null,
                marginM: t.margin != null ? FT_TO_M_DISPO(t.margin) : null,
                level: t.level, message: t.message,
                refLabel: `${FT_TO_M(acRef.groundRoll)}/${FT_TO_M(acRef.fiftyFt)}`,
                surfaceLabel: surf ? surf.label : '—',
                surfaceSoft: surf ? isSoftSurface(surf.code) : false,
                surfacePct: t.surfaceFactor > 1 ? Math.round((t.surfaceFactor - 1) * 100) : 0,
                surfaceState: t.surfaceState || 'dry',
                windTxt: t.headwindKt == null ? '' : (isFr3
                    ? ` · vent ${t.headwindKt >= 0 ? 'de face' : 'arrière'} ${Math.abs(t.headwindKt)} kt`
                    : ` · ${t.headwindKt >= 0 ? 'headwind' : 'tailwind'} ${Math.abs(t.headwindKt)} kt`),
                profilePng: await _profilePng(takeoffProfileSvg({ ...t, runwayName: t.runwayName || runway }, isFr3, PROFILE_PRINT_W)),
            };
        }
    }
    let landing = null;
    if (local && qnh != null && oat != null) {
        const l = evaluateLandingFromRaw(fromIcao, {
            raw: metarRaw, qnh, oat,
            elevationFt: getSiaAirfield(fromIcao)?.elevFt ?? getAirportByICAO(fromIcao)?.elevation ?? null,
        });
        if (l) {
            const fiftyMarginedFt = l.fiftyMargined ?? Math.round(l.fiftyFt * 1.2);
            landing = {
                icao: fromIcao,
                da: l.da,
                rollM: FT_TO_M(l.rollFt), fiftyM: FT_TO_M(fiftyMarginedFt), fiftyRawM: FT_TO_M(l.fiftyFt), marginPct: l.marginPct ?? 20,
                runwayLengthM: l.runwayLength != null ? FT_TO_M_DISPO(l.runwayLength) : null,
                distLabel: l.distLabel || null,
                marginM: l.margin != null ? FT_TO_M_DISPO(l.margin) : null,
                level: l.level, message: l.message,
                headwindKt: l.headwindKt, crosswindKt: l.crosswindKt ?? null, crosswindSide: l.crosswindSide ?? null,
                rwy: l.runwayName, forecast: l.forecast,
                refLabel: (ac.ldgRoll && ac.ldgFifty) ? `${FT_TO_M(ac.ldgRoll)}/${FT_TO_M(ac.ldgFifty)}` : '—',
                profilePng: await _profilePng(landingProfileSvg({ ...l, runwayName: l.runwayName || runway }, isFr3, PROFILE_PRINT_W)),
            };
        }
    } else if (!local && toIcao) {
        landing = await _ldgPdf(await evaluateLandingAtDestination(toIcao), toIcao);
    }
    const stopLandings = [];
    if (!local && isMulti && ac.ldgRoll && ac.ldgFifty) {
        const stops = _stopsPosees(plan).filter(c => c !== toIcao);
        for (const c of stops) {
            stopLandings.push({ icao: c, landing: await _ldgPdf(await evaluateLandingAtDestination(c), c) });
        }
    }
    const divIcao = state.diversionIcao;
    if (!local && divIcao && divIcao !== toIcao && ac.ldgRoll && ac.ldgFifty) {
        stopLandings.push({ icao: divIcao, kind: 'div', landing: await _ldgPdf(await evaluateLandingAtDestination(divIcao), divIcao) });
    }
    async function _ldgPdf(l, icao) {
        if (!l) return null;
        const fiftyMarginedFt = l.fiftyMargined ?? Math.round(l.fiftyFt * 1.2);
        return {
            icao,
            da: l.da,
            rollM: FT_TO_M(l.rollFt), fiftyM: FT_TO_M(fiftyMarginedFt), fiftyRawM: FT_TO_M(l.fiftyFt), marginPct: l.marginPct ?? 20,
            runwayLengthM: l.runwayLength != null ? FT_TO_M_DISPO(l.runwayLength) : null,
            distLabel: l.distLabel || null,
            marginM: l.margin != null ? FT_TO_M_DISPO(l.margin) : null,
            level: l.level, message: l.message,
            headwindKt: l.headwindKt, crosswindKt: l.crosswindKt ?? null, crosswindSide: l.crosswindSide ?? null,
            rwy: l.runwayName, forecast: l.forecast,
            metarFrom: l.metarFrom || null, metarDistNm: l.metarDistNm ?? null,
            metarRaw: l.metarRaw || null,
            refLabel: (ac.ldgRoll && ac.ldgFifty) ? `${FT_TO_M(ac.ldgRoll)}/${FT_TO_M(ac.ldgFifty)}` : '—',
            profilePng: await _profilePng(landingProfileSvg(l, isFr3, PROFILE_PRINT_W)),
        };
    }
    let profile = null;
    if (prof?.points?.length) {
        profile = {
            fromIcao, toIcao,
            distTotalKm: Math.round(profileLengthKm(prof.points)),
            minFt: prof.minFt, maxFt: prof.maxFt,
            cruiseAltFt: stash.alt ?? plan.cruiseAltFt,
            legProfile: _legProfile(plan),
            points: prof.points.map(pt => ({ frac: pt.frac, elevFt: pt.elevFt })),
            waypoints: (isMulti && plan.waypoints?.length > 2)
                ? plan.waypoints.slice(1, -1).map(w => {
                    let frac = null, bestD = Infinity;
                    for (const pt of prof.points) {
                        if (pt.lat == null || pt.lon == null) continue;
                        const d = greatCircleDistanceNm(pt.lat, pt.lon, w.lat, w.lon);
                        if (d < bestD) { bestD = d; frac = pt.frac; }
                    }
                    return { icao: w.icao, name: _wpDisplayName(w.icao), frac };
                }).filter(w => w.frac != null)
                : [],
            routeAirspaces: plan.routeAirspaces ?? null,
            espacesIncomplets: !!plan.espacesAeriensIncomplets,
        };
    }
    const routePts = local
        ? [plan.from]
        : (isMulti && plan.waypoints?.length)
            ? plan.waypoints.map(w => ({ icao: w.icao, lat: w.lat, lon: w.lon }))
            : [plan.from, plan.to].map(a => ({ icao: a.icao, lat: a.lat, lon: a.lon }));
    const altRows = await getEnRouteAlternates(routePts, 25, local ? 6 : 8).catch(() => null);
    let alternates = null;
    if (altRows?.length) {
        alternates = {
            maxOffsetNm: 25,
            rows: altRows.map(r => ({
                code: r.code, name: r.name, cat: r.cat.cat,
                visiStr: r.cat.visiM == null ? '—' : (r.cat.visiM >= 10000 ? '10 km+' : `${r.cat.visiM} m`),
                ceilStr: r.cat.ceilHund === 999 ? '—' : `${r.cat.ceilHund * 100} ft`,
                windStr: r.cat.wind
                    ? `${r.cat.wind.dir == null ? 'VRB' : String(r.cat.wind.dir).padStart(3, '0') + '°'} ${r.cat.wind.speed}${r.cat.wind.gust ? 'G' + r.cat.wind.gust : ''} kt`
                    : '—',
                offsetNm: Math.round(r.offsetNm),
                side: r.side >= 0 ? (isFr3 ? 'D' : 'R') : (isFr3 ? 'G' : 'L'),
                metarFrom: r.metarFrom || null, metarDistNm: r.metarDistNm ?? null,
                ldgLevel: r.ldg?.level ?? null,
            })),
        };
    }
    const perf = { isFr: isFr3, fromIcao, toIcao, runway, takeoff, profile, alternates, landing, stopLandings };
    let centro = null;
    if (ac?.wb) {
        const loads = resolveLoads(ac.id, plan);
        centro = {
            isFr: isFr3, fromIcao,
            reg: ac.registration || ac.name, type: ac.type || '',
            wb: ac.wb,
            calc: computeWb(ac.wb, local ? loads : { ...loads, stops: stopBurnsL(plan) }),
            fuelL: loads.fuelL, burnL: loads.burnL,
        };
    }

    // Frontière franchie : la ligne « Plan de vol ATS » du log devient « PLAN DE VOL OBLIGATOIRE » (SERA.4001 b) 6)).
    const pdv = local ? null : await chargerModule('./frontieres-ui.js')
        .then(m => m.plandeVolPourPdf(state._lastNavPlan?.plan)).catch(() => null);
    const doc = drawNavLogPdf(window.jspdf.jsPDF, {
        isFr: state.lang === 'fr',
        aircraftType: ac.type || '', aircraftReg: ac.registration || '',
        qnh, windDir, windKt, runway,
        distanceNm: totalNm ?? '', timeLabel,
        metarRaw, rows, calc, perf, centro, pdv,
    });
    const _notamAnnexe = () => {
        try {
            let selNotams = getSelectedNotams();
            if (file && !selNotams.length) selNotams = getCurrentNotams();
            if (selNotams.length) drawNotamAnnex(doc, selNotams, state.lang === 'fr');
        } catch (e) { console.warn('annexe NOTAM ignorée :', e.message); }
    };
    if (file) {
        try {
            const finp = await collectFileInputs();
            const tiles = computeFileTiles(finp);
            const vacInfo = await getVacIndexInfo();
            const hhmm = (ts) => ts ? new Date(ts).toLocaleTimeString([], { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hour12: false }) + ' UTC' : '';
            const lvlTxt = (l) => l === 'ok' ? 'OK' : (l === 'caution' || l === 'limitative' ? '!' : '!!');
            const rows = [
                ...nightCoverRows({
                    night: local ? localFlightIsNight(fromIcao, totalMin || 0) : !!(state._navIsNight || stash?.isNight),
                    vfrDayOnly: !!getActiveAircraft()?.vfrDayOnly,
                }, isFr3),
                { status: tiles.weather.status, label: isFr3 ? 'Météo' : 'Weather',
                    detail: `METAR ${finp.metarAgeMin != null ? finp.metarAgeMin + ' min' : '—'} · TAF `
                        + (finp.tafState === 'loaded' ? 'OK' : finp.tafState === 'none' ? (isFr3 ? 'sans objet' : 'n/a') : (isFr3 ? 'à charger' : 'missing'))
                        + (finp.arrWeather != null ? ` · ${isFr3 ? 'arrivée' : 'dest.'} ${finp.arrWeather ? 'OK' : '?'}` : ''),
                    ref: hhmm(getLastMetarObsMs()) },
                { status: tiles.notam.status, label: 'NOTAM',
                    detail: finp.notamCount
                        ? `${finp.notamCount} NOTAM · ${isFr3 ? 'générés il y a' : 'fetched'} ${finp.notamAgeMin ?? '—'} min`
                        : (isFr3 ? 'aucun dossier chargé' : 'no briefing loaded'),
                    ref: hhmm(getLastNotamFetchTs()) },
                { status: tiles.vac.status, label: 'VAC',
                    detail: `${tiles.vac.items.filter(v => v.consulted).length}/${tiles.vac.items.length} ${isFr3 ? 'consultées' : 'viewed'}`,
                    ref: vacInfo.airac || '' },
                { status: tiles.fuel.status, label: isFr3 ? 'Carburant' : 'Fuel',
                    detail: finp.fuelRequired != null
                        ? `${isFr3 ? 'requis' : 'req.'} ${finp.fuelRequired} L · ${isFr3 ? 'embarqué' : 'on board'} ${finp.fuelOnBoard ?? '—'} L`
                            + (finp.mode === 'nav' ? ` · ${isFr3 ? 'dégagement' : 'alt.'} ${state.diversionIcao || '—'}` : '')
                        : (isFr3 ? 'devis non renseigné' : 'no fuel plan yet'), ref: '' },
                { status: tiles.perf.status, label: isFr3 ? 'Perfs piste' : 'Rwy perf',
                    detail: `${isFr3 ? 'décollage' : 'takeoff'} ${finp.takeoffLevel ? lvlTxt(finp.takeoffLevel) : '—'} · ${isFr3 ? 'atterrissage' : 'landing'} ${finp.landingLevel ? lvlTxt(finp.landingLevel) : '—'}`, ref: '' },
                { status: tiles.wb.status, label: isFr3 ? 'Centrage' : 'Balance',
                    detail: tiles.wb.status === 'ok' ? (isFr3 ? 'dans l\u2019enveloppe' : 'within envelope')
                        : tiles.wb.status === 'danger' ? (isFr3 ? 'HORS LIMITES' : 'OUT OF LIMITS')
                        : (isFr3 ? 'non configuré (flotte)' : 'not configured (fleet)'), ref: '' },
            ];
                const generatedLabel = new Date().toLocaleString([], { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' }) + ' UTC';
            const ac = getActiveAircraft() || {};
            vacPagesData = await _collectVacPages();
            const n0 = doc.getNumberOfPages();
            drawFileCover(doc, {
                isFr: isFr3, generatedLabel,
                routeLabel: local
                    ? `${fromIcao} · ${isFr3 ? 'vol local' : 'local flight'}`
                    : `${routeTitleCodes(plan).map(_wpDisplayName).join(' - ')}${state.diversionIcao ? ` · ${isFr3 ? 'dégagement' : 'alt.'} ${state.diversionIcao}` : ''}`,
                aircraftLabel: `${ac.name || ''}${ac.registration ? ' (' + ac.registration + ')' : ''}`.trim() || '—',
                rows, vac: tiles.vac.items.map(v => ({ icao: v.icao, ts: getVacConsultedTs(v.icao), jointe: vacPagesData.some(x => x.icao === v.icao) })),
                vacAirac: vacInfo.airac,
            });
            const displayed = (document.getElementById('tafInput')?.value || '').trim().split('\n')[0] || '';
            const depType = state.lastParsed?.isMetar === false ? 'TAF' : 'METAR';
            let dep = null;
            if (displayed) {
                const isDepMsg = String(state.requestedIcao || '').toUpperCase() === fromIcao;
                dep = {
                    title: isDepMsg
                        ? `${isFr3 ? 'Départ' : 'Departure'} ${fromIcao} - ${depType}`
                        : `${isFr3 ? 'Message affiché' : 'Displayed message'} - ${depType}`,
                    raw: displayed,
                    decode: depType === 'METAR',
                };
            }
            if (metarRaw && dep && metarRaw.trim() !== String(dep.raw || '').trim()) {
                dep.metarUsed = metarRaw;
            } else if (metarRaw && !dep) {
                dep = { title: `${isFr3 ? 'Départ' : 'Departure'} ${fromIcao} - METAR`, raw: metarRaw, decode: true };
            }
            const { captureTafChart } = await import('./taf-chart-capture.js');
            const terrains = [];
            const addTafBlock = async (role, icao, ldg = null) => {
                if (!icao) return;
                const tf = await fetchTafWithFallback(icao);
                if (!tf?.raw && !ldg?.metarRaw) return;
                const t = {
                    label: `${role} ${icao}`,
                    tafRaw: tf?.raw || null,
                    note: tf?.from ? `${isFr3 ? 'station' : 'stn'} ${tf.from}, ${tf.distNm} NM` : undefined,
                    metarRaw: ldg?.metarRaw || null,
                    metarNote: ldg?.metarFrom ? `${isFr3 ? 'station' : 'stn'} ${ldg.metarFrom}${ldg.metarDistNm != null ? `, ${ldg.metarDistNm} NM` : ''}` : undefined,
                };
                const cap = tf?.raw ? await captureTafChart(tf.raw) : null;
                if (cap) { t.chart = cap.imgData; t.chartRatio = cap.ratio; t.chartFmt = cap.fmt; }
                terrains.push(t);
            };
            if (!local) {
                for (const st of stopLandings.filter(x => x.kind !== 'div')) {
                    await addTafBlock(isFr3 ? 'Étape' : 'Stopover', st.icao, st.landing);
                }
            }
            if (state.diversionIcao && state.diversionIcao !== toIcao) {
                await addTafBlock(isFr3 ? 'Déroutement' : 'Alternate', state.diversionIcao, stopLandings.find(x => x.kind === 'div')?.landing);
            }
            await addTafBlock(local ? (isFr3 ? 'Terrain' : 'Field') : (isFr3 ? 'Arrivée' : 'Destination'), toIcao, local ? null : landing);
            drawWeatherPage(doc, { isFr: isFr3, generatedLabel, dep, terrains });
            try {
                const { collectSigwxCharts } = await import('./sigwx-dossier.js');
                const charts = await collectSigwxCharts({ totalMin: totalMin || 0, isFr: isFr3, departMs: local ? heureDuVolMs() : _departPlanMs() });
                if (charts.length) drawSigwxPages(doc, charts, isFr3);
                drawSigwxAbsence(doc, sigwxManquantes(charts), isFr3);
            } catch (e) {
                console.warn('cartes TEMSI/WinTEM/fronts ignorées :', e.message);
                try { drawSigwxAbsence(doc, sigwxManquantes([]), isFr3); } catch {  }
            }
            doc.movePage(n0 + 1, 1);
        } catch (e) {
            console.warn('pages dossier de vol ignorées :', e.message);
        }
    }
    _notamAnnexe();
    if (file && profile) {
        try { drawElevationProfilePage(doc, profile); }
        catch (e) { console.warn('page profil d\u2019élévation ignorée :', e.message); }
    }
    let carteOmise = '';
    if (file) {
        try {
            const lignesLog = local ? [] : navLogLegs(plan).filter(r => !r.diversion);
            const mapRoute = routePts
                .map((p, i) => ({
                    legInfo: i > 0 ? legMapLabel(lignesLog[i - 1]) : '',
                    lat: p.lat, lon: p.lon,
                    code: _wpDisplayName(p.icao),
                    name: getAirportByICAO(p.icao)?.name || '',
                    role: i === 0 ? 'dep' : (i === routePts.length - 1 ? 'dest' : 'wp'),
                    pose: i > 0 && i < routePts.length - 1 && !!lignesLog[i - 1]?.pose,
                    touch: i > 0 && i < routePts.length - 1 && !!lignesLog[i - 1]?.touch,
                }))
                .filter((p) => p.lat != null && p.lon != null);
            const mapAlts = (altRows || [])
                .filter((r) => r.lat != null && r.lon != null)
                .map((r) => ({ lat: r.lat, lon: r.lon, code: r.code, name: r.name }));
            if (state.diversionIcao && state.diversionIcao !== toIcao && state.diversionIcao !== fromIcao) {
                const di = mapAlts.findIndex((a) => a.code === state.diversionIcao);
                const d = di >= 0 ? mapAlts[di] : getAirportByICAO(state.diversionIcao);
                if (d?.lat != null && d.lon != null) {
                    const dv = plan.fuel?.diversion;
                    const info = (dv && String(dv.icao).toUpperCase() === state.diversionIcao) ? dv : null;
                    const divInfo = info ? [
                        info.distNm != null ? `${Math.round(info.distNm)} NM` : '',
                        info.magHeading != null ? `${String(info.magHeading).padStart(3, '0')}°` : '',
                        info.timeMin != null ? `${info.timeMin} min` : '',
                        info.fuelL != null ? `${info.fuelL} L` : '',
                    ].filter(Boolean).join(' · ') : '';
                    if (di >= 0) mapAlts[di] = { ...mapAlts[di], diversion: true, divInfo };
                    else mapAlts.push({ lat: d.lat, lon: d.lon, code: state.diversionIcao, name: d.name, diversion: true, divInfo });
                }
            }
            const mapData = await buildFlightMapData({
                isFr: isFr3,
                generatedLabel: new Date().toLocaleString([], { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' }) + ' UTC',
                routeLabel: local
                    ? `${fromIcao} · ${isFr3 ? 'vol local' : 'local flight'}`
                    : `${routeTitleCodes(plan).map(_wpDisplayName).join(' - ')}${state.diversionIcao ? ` · ${isFr3 ? 'dégagement' : 'alt.'} ${state.diversionIcao}` : ''}`,
                route: mapRoute,
                alternates: mapAlts,
                notams: getCurrentNotams(),
                // Activation des zones jugée à l'heure du vol, pas à celle où le dossier est fait (P2-7).
                heureVolMs: local ? heureDuVolMs() : _departPlanMs(),
            });
            if (mapData) drawFlightMapPage(doc, mapData);
        } catch (e) {
            console.warn('carte de vol ignorée :', e.message);
            carteOmise = ` — carte omise : ${String(e.message || e).slice(0, 60)}`;
        }
    }
    // Cartes VAC jointes au dossier comme au simple log de nav.
    if (!file) vacPagesData = await _collectVacPages();
    if (vacPagesData.length) {
        try { drawVacPages(doc, vacPagesData, isFr3); }
        catch (e) { console.warn('cartes VAC ignorées :', e.message); }
    }
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const filename = file
        ? (local ? `Dossier_${fromIcao}_local_${today}.pdf` : `Dossier_${fromIcao}-${toIcao}_${today}.pdf`)
        : `Log-nav_${fromIcao}-${toIcao}_${today}.pdf`;
    const title = file
        ? (local
            ? (isFr3 ? `Dossier de vol local ${fromIcao}` : `Local flight file ${fromIcao}`)
            : (isFr3 ? `Dossier de vol ${fromIcao}-${toIcao}` : `Flight file ${fromIcao}-${toIcao}`))
        : (isFr3 ? `Log de nav ${fromIcao}-${toIcao}` : `Nav log ${fromIcao}-${toIcao}`);
    // Champs à remplir posés en dernier, une fois les pages du dossier à leur place.
    try { poserChampsLog(doc); } catch (e) { console.warn('champs du log ignorés :', e.message); }
    const blob = doc.output('blob');
    // Le dossier est gardé sur l'appareil pour être rempli en vol (saisie, stylet, heures GPS).
    try {
        const { enregistrerDossier } = await import('./dossier-vol.js');
        await enregistrerDossier({ blob, title, filename, meta: _metaSaisie(navLegs, legs, local) });
    } catch (e) { console.warn('dossier non conservé :', e.message); }
    // Le PDF s'affiche dans la visionneuse de l'appli (pdf.js, hors ligne) ; à défaut, il est téléchargé.
    try {
        const { openPdfViewer } = await import('./vac-viewer.js');
        const { creerSaisieDossier } = await import('./pdf-saisie-ui.js');
        if (await openPdfViewer(blob, {
            title, filename, icon: 'file-text',
            subtitle: carteOmise ? carteOmise.replace(/^ — /, '') : '',
            saisie: creerSaisieDossier(),
        })) return;
    } catch (e) {
        console.warn('visionneuse PDF indisponible :', e.message);
    }
    doc.save(filename);
}
let _leg2Mem = { planKey: null, icao: '', min: '' };
try { localStorage.removeItem('fp-leg2'); } catch {  }

function _leg2PlanKey(plan) {
    const wps = Array.isArray(plan.waypoints) && plan.waypoints.length ? plan.waypoints : null;
    const dep = wps ? wps[0].icao : plan.from?.icao;
    const arr = wps ? wps[wps.length - 1].icao : plan.to?.icao;
    return `${dep || ''}>${arr || ''}`;
}
function _readLeg2(plan) {
    const key = _leg2PlanKey(plan);
    if (_leg2Mem.planKey !== key) _leg2Mem = { planKey: key, icao: '', min: '' };
    return _leg2Mem;
}
function _leg2Compute(plan, isNight, tas, burn) {
    const saved = _readLeg2(plan);
    const icao = String(saved.icao || '').toUpperCase();
    const apt = icao ? getAirportByICAO(icao) : null;
    const memo = icao ? memoGet(icao) : null;
    const lat = memo?.lat ?? apt?.lat ?? null, lon = memo?.lon ?? apt?.lon ?? null;
    const ac = getActiveAircraft();
    const bilan = leg2Bilan({
        saisie: saved,
        terrain: lat != null && lon != null ? { lat, lon, name: apt?.name } : null,
        dest1: (Array.isArray(plan.waypoints) && plan.waypoints.length) ? plan.waypoints[plan.waypoints.length - 1] : plan.to,
        ac, isNight, tasKt: tas, burnLph: burn,
        fuelL: resolveLoads(getActiveAircraftId()).fuelL,
        capaciteL: fuelCapacityOf(ac),
        totalL1: plan.fuel.totalL,
    });
    return { saved, ...bilan };
}

function _leg2InnerHtml(plan, isFr, isNight, tas, burn) {
    const c = _leg2Compute(plan, isNight, tas, burn);
    const t = (fr, en) => (isFr ? fr : en);
    let res = '';
    const wpsL = Array.isArray(plan.waypoints) && plan.waypoints.length ? plan.waypoints : null;
    const finalIcao = String((wpsL ? wpsL[wpsL.length - 1].icao : plan.to?.icao) || '').toUpperCase();
    if (c.icao && c.icao === finalIcao) {
        const reqAbs = Math.round((plan.fuel?.totalL ?? 0) * 10) / 10;
        const manqueAbs = c.onBoard != null ? Math.round((reqAbs - c.onBoard) * 10) / 10 : null;
        res += `<div class="fp-leg2-line">${t('Requis (étapes intégrées, avec vent)', 'Required (legs included, with wind)')} : <b class="fp-accent">${reqAbs} L</b>`
            + ` · ${t('à bord', 'on board')} : ${c.onBoard != null ? c.onBoard + ' L' : '—'}</div>`;
        if (manqueAbs != null && manqueAbs > 0) {
            res += `<div class="fp-leg2-verdict warn"><i data-lucide="fuel" style="width:14px;height:14px;"></i> ${t(`Manque ${manqueAbs} L — <b>avitaillement à prévoir</b> (pompe, moyen de paiement).`,
                `Short by ${manqueAbs} L — <b>refuelling stop required</b> (pump, payment).`)}</div>`;
        } else if (c.onBoard != null) {
            res += `<div class="fp-leg2-verdict ok"><i data-lucide="check" style="width:14px;height:14px;"></i> ${t('Toutes les étapes sont possibles sans complément de plein.', 'All legs are achievable without refuelling.')}</div>`;
        } else {
            res += `<div class="fp-leg2-verdict" >${t('Renseignez le carburant embarqué dans le widget Centrage pour le verdict.', 'Fill the fuel on board in the Balance widget to get the verdict.')}</div>`;
        }
        res += `<div class="fp-leg2-verdict ok"><i data-lucide="check" style="width:14px;height:14px;"></i> ${t('Intégrée au plan : tracée sur la carte, étapes et carburant couvrent les deux vols.',
            'Included in the plan: drawn on the map, waypoints and fuel cover both legs.')}</div>`;
    } else if (c.leg2) {
        const l = c.leg2;
        res += `<div class="fp-leg2-line">${t('Étape 2', 'Leg 2')} : <b>${c.info ? `${escapeHtml(c.info.icao)}${c.info.name ? ' · ' + escapeHtml(c.info.name) : ''}` : t('vol local', 'local flight')}</b>`
            + ` — ${l.navTimeMin} min ${t('sans vent', 'no wind')} · ${l.navL} L + ${t('roulage', 'taxi')} ${l.groundL} L + ${t('réserve', 'reserve')} ${l.reserveL} L (${l.reserveMin} min)`
            + ` → <b>${l.totalL} L</b></div>`
            + `<div class="fp-leg2-line">${t('Requis 2 étapes', 'Required for both legs')} : <b class="fp-accent">${c.req2legs} L</b>`
            + ` · ${t('à bord', 'on board')} : ${c.onBoard != null ? c.onBoard + ' L' : '—'}</div>`;
        if (c.manque != null && c.manque > 0) {
            res += `<div class="fp-leg2-verdict warn"><i data-lucide="fuel" style="width:14px;height:14px;"></i> ${t(`Manque ${c.manque} L — <b>avitaillement à prévoir</b> (pompe, moyen de paiement).`,
                `Short by ${c.manque} L — <b>refuelling stop required</b> (pump, payment).`)}</div>`;
        } else if (c.onBoard != null) {
            res += `<div class="fp-leg2-verdict ok"><i data-lucide="check" style="width:14px;height:14px;"></i> ${t('Les deux étapes sont possibles sans complément de plein.', 'Both legs are achievable without refuelling.')}</div>`;
        } else {
            res += `<div class="fp-leg2-verdict" >${t('Renseignez le carburant embarqué dans le widget Centrage pour le verdict.', 'Fill the fuel on board in the Balance widget to get the verdict.')}</div>`;
        }
    } else if (c.icaoInconnu) {
        res += `<div class="fp-leg2-line fp-danger">${t('Terrain inconnu — chargez sa météo ou vérifiez le code.', 'Unknown airfield — load its weather or check the code.')}</div>`;
    }
    if (c.leg2) {
        res += `<div class="fp-leg2-note">${t('Vérification à refaire au sol avant le départ de la 2ᵉ étape (responsabilité du commandant de bord). Étape 2 sans dégagement propre.',
            'Re-check on the ground before departing on the 2nd leg (pilot-in-command responsibility). Leg 2 has no alternate of its own.')}</div>`;
    }
    return `
        <div class="fp-section fp-bloc fp-bloc--pointille">
            <div class="fp-section-title">${t('Deuxième étape (sans plein)', 'Second leg (no refuel)')}</div>
            <div class="fp-leg2-inputs">
                <label class="fp-input-label" title="${t('La 2ᵉ destination devient une VRAIE étape du plan : ancienne destination à l’étape, tracé complet et points ajoutables sur la carte ; sans terrain saisi, la durée locale sert au carburant.', 'The 2nd destination becomes a REAL plan leg: former destination becomes a stop, full route drawn with addable waypoints on the map; without a terrain, the local duration feeds the fuel estimate.')}">
                    <span>${t('2ᵉ étape (OACI)', '2nd leg (ICAO)')}</span>
                    <input type="text" id="fp-leg2-icao" value="${escapeHtml(c.saved.icao || '')}" placeholder="LFRD" class="fp-input fp-input-oaci" maxlength="8">
                </label>
                <label class="fp-input-label" title="${t('Étape 2 LOCALE : durée estimée en minutes (réserve finale légale 30 min, 15 en ULM)', 'LOCAL 2nd leg: estimated duration in minutes (final legal reserve 30 min, 15 for microlights)')}">
                    <span>${t('ou durée locale (min)', 'or local duration (min)')}</span>
                    <input type="number" id="fp-leg2-min" value="${c.saved.min != null && c.saved.min !== '' ? escapeHtml(String(c.saved.min)) : ''}" placeholder="30" min="0" max="600" step="5" class="fp-input">
                </label>
            </div>
            ${res}
        </div>`;
}
function _wireLeg2(container, ctx) {
    const block = container.querySelector('#fp-leg2-block');
    if (!block) return;
    const rerender = () => {
        block.innerHTML = _leg2InnerHtml(ctx.plan, ctx.isFr, ctx.isNight, ctx.tas, ctx.burn);
        if (window.lucide) window.lucide.createIcons({ root: block });
        _wireLeg2(container, ctx);
    };
    const persist = () => {
        const s = _readLeg2(ctx.plan);
        const icaoEl = block.querySelector('#fp-leg2-icao');
        const minEl = block.querySelector('#fp-leg2-min');
        s.icao = (icaoEl?.value || '').trim().toUpperCase();
        s.min = minEl?.value ?? '';
        _leg2Mem = s;
        const dest2 = s.icao;
        if (/^[A-Z][A-Z0-9]{3}$/.test(dest2) && getAirportByICAO(dest2)) {
            const toInput = document.getElementById('route-to-input');
            const cur = (toInput?.value || '').trim().toUpperCase();
            if (dest2 !== cur) {
                if (cur && /^[A-Z][A-Z0-9]{3}$/.test(cur)) {
                    const wpInput = document.getElementById('fp-waypoints');
                    const wps = parseWaypointsField(wpInput?.value || '');
                    if (!wps.includes(cur)) {
                        wpInput.value = formatWaypointsField([...wps, cur]);
                    }
                }
                const dep0 = (Array.isArray(ctx.plan.waypoints) && ctx.plan.waypoints.length
                    ? ctx.plan.waypoints[0].icao : ctx.plan.from?.icao) || '';
                _leg2Mem = { planKey: `${String(dep0).toUpperCase()}>${dest2}`, icao: dest2, min: '' };
                state.routePoses = [...new Set([...(state.routePoses || []).map(c => String(c).toUpperCase()), cur])];
                toInput.value = dest2;
                toInput.dataset.leg2Posee = '1';
                toInput.dispatchEvent(new Event('input', { bubbles: true }));
                return;
            }
        }
        rerender();
    };
    block.querySelector('#fp-leg2-icao')?.addEventListener('change', persist);
    block.querySelector('#fp-leg2-min')?.addEventListener('change', persist);
    if (!container.dataset.leg2FuelWire) {
        container.dataset.leg2FuelWire = '1';
        let t = null;
        document.addEventListener('input', (e) => {
            if (e.target?.id !== 'wb-fuel-l') return;
            const b = container.querySelector('#fp-leg2-block');
            if (!b) return;
            clearTimeout(t);
            t = setTimeout(() => {
                b.innerHTML = _leg2InnerHtml(ctx.plan, ctx.isFr, ctx.isNight, ctx.tas, ctx.burn);
                if (window.lucide) window.lucide.createIcons({ root: b });
            }, 400);
        });
    }
}
const _MINIMA_MSG = {
    ctrl_ok:    { fr: 'Conditions VFR OK (zone contrôlée)', en: 'VFR conditions OK (controlled airspace)',
                  tipFr: 'Visi ≥ 5 km et base ≥ 2500 ft — 1000 ft de marge sous la couche à 1500 ft', tipEn: 'Vis ≥ 5 km and base ≥ 2500 ft — 1000 ft below-cloud margin at 1500 ft' },
    ctrl_clearance: { fr: 'Conforme mais marge sous couche < 1000 ft', en: 'Legal but < 1000 ft below-cloud margin',
                  tipFr: 'Plafond 1500–2500 ft : minima réglementaire tenu, mais pas 1000 ft de marge sous la couche à 1500 ft — VFR spécial possible en dessous', tipEn: 'Ceiling 1500–2500 ft: legal minima met, but no 1000 ft margin below cloud at 1500 ft — special VFR possible below' },
    sp_needed:  { fr: 'Météo insuffisante pour le VFR — clairance VFR spécial requise', en: 'Below VFR minima — special VFR clearance required',
                  tipFr: 'Sous 5 km ou 1500 ft, mais ≥ 1500 m et ≥ 600 ft : possible sur clairance du contrôleur', tipEn: 'Below 5 km or 1500 ft, but ≥ 1500 m and ≥ 600 ft: possible on controller clearance' },
    sp_night:   { fr: 'Conditions VFR spécial mais NUIT — interdit', en: 'Special-VFR conditions but NIGHT — not allowed',
                  tipFr: 'Le VFR spécial est interdit de nuit', tipEn: 'Special VFR is not allowed at night' },
    ctrl_below: { fr: 'Sous tous les minima VFR', en: 'Below all VFR minima',
                  tipFr: 'Même le VFR spécial exige ≥ 1500 m et ≥ 600 ft', tipEn: 'Even special VFR needs ≥ 1500 m and ≥ 600 ft' },
    unctrl_ok:  { fr: 'Conditions VFR OK (hors zone contrôlée)', en: 'VFR conditions OK (uncontrolled airspace)',
                  tipFr: 'Visi ≥ 1500 m et plafond > 500 ft (espace non contrôlé, Vi ≤ 140 kt)', tipEn: 'Vis ≥ 1500 m and ceiling > 500 ft (uncontrolled, Vi ≤ 140 kt)' },
    unctrl_below500: { fr: 'Base sous 500 ft — VFR impossible', en: 'Cloud base below 500 ft — VFR not possible',
                  tipFr: 'Hauteur minimale de 500 ft au-dessus du sol (SERA.5005 f)) : une base plus basse ne laisse aucune place au vol VFR', tipEn: '500 ft minimum height above ground (SERA.5005 f)): a lower base leaves no room for VFR flight' },
    unctrl_lowceil: { fr: 'Légal mais très bas — plafond à 500 ft', en: 'Legal but very low — ceiling at 500 ft',
                  tipFr: 'Classe G : SERA.5005 n’exige pas de plafond (« hors nuages, en vue de la surface ») — la garde 500 ft relève de la hauteur minimale (SERA.3105)', tipEn: 'Class G: SERA.5005 sets no ceiling (“clear of cloud, in sight of the surface”) — the 500 ft guard is the minimum-height rule (SERA.3105)' },
    night_ceil: { fr: 'Plafond sous 1500 ft de NUIT — VFR interdit', en: 'Ceiling below 1500 ft at NIGHT — VFR not allowed',
                  tipFr: 'VFR de nuit : plafond d’au moins 1500 ft dans tous les espaces (SERA.5005 c) 3) i))', tipEn: 'Night VFR: ceiling at least 1500 ft in all airspace (SERA.5005 c) 3) i))' },
    unctrl_below: { fr: 'Visibilité sous les minima VFR', en: 'Visibility below VFR minima',
                  tipFr: 'Exige visi ≥ 1500 m le jour (5 km la nuit) en espace non contrôlé', tipEn: 'Needs vis ≥ 1500 m by day (5 km at night) in uncontrolled airspace' },
    unknown:    { fr: 'météo indisponible', en: 'weather unavailable' },
};
const _MINIMA_DOT = { ok: 'ok', caution: 'warn', danger: 'bad', unknown: 'dim' };

function _minimaRowHtml(r, isFr) {
    const t = (fr, en) => (isFr ? fr : en);
    const role = r.role === 'dep' ? t('Départ', 'Departure')
        : r.role === 'etape' ? t('Étape (posée)', 'Stopover')
        : r.role === 'div' ? t('Dégagement', 'Alternate') : t('Arrivée', 'Arrival');
    const espace = r.zone
        ? `${escapeHtml(r.zone)}${r.classe ? ' · ' + escapeHtml(r.classe) : ''} — ${r.controlled ? t('contrôlé', 'controlled') : t('non contrôlé', 'uncontrolled')}${r.unknown ? t(' · zones indisponibles', ' · zones unavailable') : ''}`
        : r.unknown
            ? t('zones indisponibles — repli « contrôlé »', 'zones unavailable — controlled fallback')
            : t('classe G — non contrôlé', 'class G — uncontrolled');
    const rdp = (r.zonesRdp || []).map(z => t(`zone ${z} sur le terrain — vérifier l’activité`, `area ${z} over the airfield — check its activity`));
    const meteo = (r.visiM != null)
        ? `${r.source} : ${r.visiM >= 10000 ? '≥ 10 km' : Math.round(r.visiM) + ' m'} · ${t('plafond', 'ceiling')} ${r.ceilingFt >= 99999 ? '—' : r.ceilingFt + ' ft'}`
        : '';
    const msg = _MINIMA_MSG[r.verdict.key] || _MINIMA_MSG.unknown;
    const tip = msg.tipFr ? (isFr ? msg.tipFr : msg.tipEn) : '';
    return `
        <div class="fp-minima-row">
            <span class="fp-minima-dot ${_MINIMA_DOT[r.verdict.level] || 'dim'}"></span>
            <span class="fp-minima-main">
                <b>${role}</b> ${escapeHtml(r.icao || '')}${r.name ? ' · ' + escapeHtml(r.name) : ''}
                <span class="fp-minima-meta">${espace} · ${meteo}${r.isNight ? ' · ' + t('nuit', 'night') : ''}</span>
                ${rdp.map(z => `<span class="fp-minima-meta lvl-caution">${escapeHtml(z)}</span>`).join('')}
                <span class="fp-minima-verdict lvl-${r.verdict.level}"${tip ? ` title="${escapeHtml(tip)}"` : ''}>${msg[isFr ? 'fr' : 'en']}</span>
            </span>
        </div>`;
}

function _minimaSectionInner(plan, isFr) {
    const t = (fr, en) => (isFr ? fr : en);
    const rows = state._vfrMinima;
    const body = Array.isArray(rows) && rows.length
        ? rows.map(r => _minimaRowHtml(r, isFr)).join('')
        : `<div class="fp-minima-row"><span class="fp-minima-dot dim"></span><span class="fp-minima-main">${t('Collecte des minima (espaces au sol, METAR/TAF)…', 'Collecting minima (ground airspaces, METAR/TAF)…')}</span></div>`;
    return `
        <div class="fp-section fp-bloc fp-bloc--pointille">
            <div class="fp-section-title">${t('Minima VFR', 'VFR minima')}</div>
            ${body}
            <div class="fp-minima-note">${t('Vi ≤ 140 kt supposée. Indicateur informatif — la clairance VFR spécial reste à la discrétion du contrôleur ; le règlement et le manuel de vol priment.',
                'Vi ≤ 140 kt assumed. Informational only — special-VFR clearance remains at the controller\u2019s discretion; regulations and the POH prevail.')}</div>
        </div>`;
}
function _attachMinima(container, plan, isFr) {
    const block = container.querySelector('#fp-minima-block');
    if (!block) return;
    const token = Symbol('minima');
    block._minimaToken = token;
    collectVfrMinima(plan, _departPlanMs()).then(rows => {
        if (block._minimaToken !== token || !block.isConnected) return;
        state._vfrMinima = rows;
        block.innerHTML = _minimaSectionInner(plan, isFr);
    }).catch(() => {
        if (block._minimaToken !== token || !block.isConnected) return;
        state._vfrMinima = null;
        block.innerHTML = _minimaSectionInner(plan, isFr);
    });
}

function _renderResult(container, plan, isFr, isNight, alt, tas, burn) {
    const isMulti = Array.isArray(plan.legs) && plan.legs.length > 0;
    const firstLeg = isMulti ? plan.legs[0] : plan;
    const fromIcao = isMulti ? (plan.waypoints?.[0]?.icao || '') : (plan.from?.icao || '');
    const toIcao = isMulti ? (plan.waypoints?.[plan.waypoints.length - 1]?.icao || '') : (plan.to?.icao || '');

    const from = fromIcao;
    const to = toIcao;
    const fromName = getAirportByICAO(from)?.name || from;
    const toName = getAirportByICAO(to)?.name || to;

    const fmtTime = (min) => {
        if (!min || min < 0) return '—';
        const h = Math.floor(min / 60);
        const m = Math.round(min % 60);
        return h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`;
    };

    const wind = plan.wind;
    const wc = isMulti ? (firstLeg.windCorrection || {}) : plan.windCorrection;
    const cl = plan.clearance;
    const distanceNm = isMulti ? plan.totalDistanceNm : plan.distanceNm;
    const distanceKm = isMulti ? plan.totalDistanceKm : plan.distanceKm;
    const trueCourse = isMulti ? firstLeg.trueCourse : plan.trueCourse;
    const magHeading = isMulti ? firstLeg.magHeading : plan.magHeading;
    const declination = plan.declination ?? 0;
    const cruiseAltFt = plan.cruiseAltFt;
    const groundSpeed = isMulti ? firstLeg.groundSpeed : plan.groundSpeed;
        const gsFallback = !!(isMulti ? firstLeg.gsFallback : plan.gsFallback);
    const legTimeMin = isMulti ? plan.totalTimeMin : plan.legTimeMin;
    const fuel = plan.fuel;

    const clearColor = cl?.level === 'danger' ? '#EF4444' : (cl?.level === 'caution' ? '#F59E0B' : '#10B981');
    state._lastNavPlan = { plan, tas, alt, burn, isNight, isFr };
    window.dispatchEvent(new CustomEvent('navplan-changed'));
    const ta = plan.transitionAlt || { taFt: 5000, icao: null };
    // Niveau semi-circulaire branche par branche, sur la route magnétique de chacune (SERA.5005 g) :
    // un aller-retour ou un triangle n'a pas le même niveau conforme sur toutes ses branches.
    const legLevels = isMulti
        ? (plan.legs || []).map(lg => ({
            lg,
            lv: vfrCruiseLevel(lg.cruiseAltFt ?? cruiseAltFt, magneticTrackDeg(lg.trueCourse, lg.declination ?? declination),
                plan.elevationProfile?.minFt, ta.taFt),
        }))
        : [];
    const level = isMulti
        ? (legLevels.find(x => x.lv)?.lv ?? null)
        : vfrCruiseLevel(cruiseAltFt, magneticTrackDeg(plan.trueCourse, declination), plan.elevationProfile?.minFt, ta.taFt);
    const levelsParBranche = new Set(legLevels.filter(x => x.lv).map(x => x.lv.label)).size > 1;
    const levelsListe = levelsParBranche
        ? legLevels.filter(x => x.lv).map(({ lg, lv }) =>
            `${escapeHtml(_wpDisplayName(lg.from?.icao || ''))} → ${escapeHtml(_wpDisplayName(lg.to?.icao || ''))} (${lv.band}°) <b>${lv.label}</b>`).join(' ; ')
        : '';
    const taFr = `${ta.taFt.toLocaleString('fr-FR')} ft${ta.icao ? `, ${ta.icao}` : ''}`;
    const taEn = `${ta.taFt.toLocaleString('en-US')} ft${ta.icao ? `, ${ta.icao}` : ''}`;

    const impossibleTxt = impossibleLegsLabel(plan, isFr);
    container.innerHTML = `
        <div class="fp-route-line">${escapeHtml(routeTitleCodes(plan).map(_wpDisplayName).join(' → ') || `${from} → ${to}`)}</div>
        ${_renderInputs(from, to, fromName, toName, alt, tas, burn, isNight, isFr)}
        ${impossibleTxt ? `<div class="fp-fuel-short fp-mt10" role="alert"><i data-lucide="wind" style="width:16px;height:16px;flex-shrink:0;"></i><span>${escapeHtml(impossibleTxt)}</span></div>` : ''}
        ${plan.espacesAeriensIncomplets ? `<div class="fp-fuel-short fp-mt10" role="alert"><i data-lucide="alert-triangle" style="width:16px;height:16px;flex-shrink:0;"></i><span>${escapeHtml(I18N[isFr ? 'fr' : 'en'].fpEspacesIncomplets)}</span></div>` : ''}
        ${(plan.perfDefauts?.tas || plan.perfDefauts?.burn) ? `<div class="fp-fuel-short fp-mt10" role="alert"><i data-lucide="alert-triangle" style="width:16px;height:16px;flex-shrink:0;"></i><span>${escapeHtml(isFr
            ? `Fiche avion incomplète : ${[plan.perfDefauts.tas ? 'vitesse 110 kt' : '', plan.perfDefauts.burn ? 'consommation 35 L/h' : ''].filter(Boolean).join(' et ')} par défaut — renseignez les valeurs du manuel de vol`
            : `Incomplete aircraft profile: default ${[plan.perfDefauts.tas ? 'speed 110 kt' : '', plan.perfDefauts.burn ? 'fuel flow 35 L/h' : ''].filter(Boolean).join(' and ')} — enter the flight manual values`)}</span></div>` : ''}
        ${plan.ventIndisponible ? `<div class="fp-fuel-short fp-mt10" role="alert"><i data-lucide="wind" style="width:16px;height:16px;flex-shrink:0;"></i><span>${escapeHtml(I18N[isFr ? 'fr' : 'en'].fpVentIndisponible)}</span></div>` : ''}

        <div class="fp-grid fp-grid-line fp-mt10">
            <div class="fp-cell">
                <div class="fp-label">${isFr ? 'Distance' : 'Distance'}</div>
                <div class="fp-value">${distanceNm} NM <span class="fp-muted">(${distanceKm} km)</span></div>
            </div>
            <div class="fp-cell">
                <div class="fp-label" title="${isFr ? 'Route vraie : direction de la trajectoire au sol par rapport au nord vrai' : 'True track: ground track relative to true north'}">${isFr ? 'Route vraie (Rv)' : 'True track (TT)'}</div>
                <div class="fp-value">${String(trueCourse).padStart(3, '0')}°</div>
            </div>
            <div class="fp-cell">
                <div class="fp-label" title="${isFr ? 'Cap magnétique à afficher au compas : route magnétique corrigée de la dérive due au vent' : 'Magnetic heading to fly on the compass: magnetic track corrected for wind drift'}">${isFr ? 'Cap magnétique (Cm)' : 'Magnetic heading (MH)'}</div>
                <div class="fp-value fp-value-cap">${String(magHeading).padStart(3, '0')}°</div>
                <div class="fp-muted">${isFr ? 'route magn. (Rm)' : 'magn. track (MT)'} ${_deg3(magneticTrackDeg(trueCourse, (isMulti ? firstLeg.declination : null) ?? declination)) || '—'}°</div>
            </div>
            <div class="fp-cell">
                <div class="fp-label">${isFr ? 'Déclinaison' : 'Declination'}</div>
                <div class="fp-value">${declination > 0 ? '+' : ''}${declination}°</div>
            </div>
        </div>

        ${level ? `
            <div
                 title="${isFr
                     ? 'Niveaux semi-circulaires VFR à plus de 3 000 ft au-dessus du sol (ASFC, SERA.5005 g), AIP ENR 1.7.5 ; en dessous, altitude libre) : route magnétique 000-179° = 3 500, 5 500, 7 500…, route 180-359° = 4 500, 6 500, 8 500… Sous l’altitude de transition (5 000 ft par défaut en France, AIP ENR 1.7 ; ailleurs, valeur de l’aérodrome le plus proche à moins de 30 NM de la route d’après l’AIP, ex. Chambéry 6 500 ft, Strasbourg 7 000 ft, Le Touquet 4 000 ft), on vole en altitude au QNH ; au-dessus, en niveau de vol calé 1013. Calculé pour chaque branche sur sa propre route magnétique.'
                     : 'VFR semi-circular levels more than 3,000 ft above ground (ASFC, SERA.5005 g), AIP ENR 1.7.5; below that, any altitude): magnetic track 000-179° = 3,500, 5,500, 7,500…, track 180-359° = 4,500, 6,500, 8,500… Below the transition altitude (5,000 ft by default in France, AIP ENR 1.7; elsewhere the value of the aerodrome within 30 NM of the route, from the AIP, e.g. Chambéry 6,500 ft, Strasbourg 7,000 ft, Le Touquet 4,000 ft) fly an altitude on QNH; above it, a flight level on 1013. Worked out for each leg on its own magnetic track.'}" class="fp-wind-info">
                <i data-lucide="move-vertical" style="width:14px;height:14px;flex:none;color:var(--primary);"></i>
                <span>${levelsParBranche
                    ? (isFr
                        ? `Niveau conforme différent selon la branche (altitude de transition ${taFr}) : ${levelsListe}`
                        : `Complying level differs by leg (transition altitude ${taEn}): ${levelsListe}`)
                    : level.isAltitude
                    ? (isFr
                        ? `Sous l’altitude de transition (${taFr}) : croisière en altitude, calage QNH — la plus proche conforme pour la route ${level.band}° est <b>${level.label}</b>`
                        : `Below the transition altitude (${taEn}): cruise on an altitude, QNH setting — nearest complying altitude for tracks ${level.band}° is <b>${level.label}</b>`)
                    : (isFr
                        ? `Au-dessus de l’altitude de transition (${taFr}) : croisière en niveau de vol, calage 1013 — le plus proche conforme pour la route ${level.band}° est <b>${level.label}</b> (${level.flFt} ft)`
                        : `Above the transition altitude (${taEn}): cruise on a flight level, standard 1013 — nearest complying level for tracks ${level.band}° is <b>${level.label}</b> (${level.flFt} ft)`)}</span>
            </div>
        ` : ''}

        <div class="fp-section fp-bloc">
            <div class="fp-section-title">${isFr ? 'Vent à ' + cruiseAltFt + ' ft' : 'Wind at ' + cruiseAltFt + ' ft'}</div>
            ${wind ? '' : `<div class="fp-note-tight">${isFr ? 'Vent indisponible' : 'Wind unavailable'}</div>`}
            <div class="fp-grid fp-grid-line fp-mt6">
                ${wind ? `
                    <div class="fp-cell">
                        <div class="fp-label">${isFr ? 'Vent' : 'Wind'}</div>
                        <div class="fp-value">${String(wind.dir).padStart(3, '0')}° / ${wind.speedKt} kt</div>
                    </div>
                    <div class="fp-cell">
                        <div class="fp-label">${isFr ? 'Dérive' : 'Drift'}</div>
                        <div class="fp-value" style="color:${Math.abs(wc.driftDeg) >= 10 ? 'var(--c-warn)' : 'var(--text-color)'};">
                            ${wc.driftDeg > 0 ? '+' : ''}${wc.driftDeg}°
                        </div>
                    </div>
                ` : ''}
                <div class="fp-cell">
                    <div class="fp-label">${isFr ? 'Vitesse sol (GS)' : 'Ground speed'}</div>
                    <div class="fp-value"${gsFallback ? ` title="${isFr ? 'Vent ≥ TAS : tronçon impossible avec ce vent' : 'Wind >= TAS: leg impossible with this wind'}" style="color:var(--c-bad);"` : ''}>${groundSpeed != null ? groundSpeed + ' kt' : '—'}${gsFallback ? ' ⚠' : ''}</div>
                </div>
                <div class="fp-cell">
                    <div class="fp-label">${isFr ? 'Temps de vol' : 'Flight time'}</div>
                    <div class="fp-value fp-value-time">${fmtTime(legTimeMin)}</div>
                </div>
            </div>
        </div>

        <div class="fp-section fp-bloc">
            <div class="fp-section-title">${isFr ? 'Carburant' : 'Fuel'}</div>
            <div class="fp-grid fp-grid-${4 + (fuel.diversion ? 1 : 0) + (fuel.unusableL > 0 ? 1 : 0)} fp-mt6">
                <div class="fp-cell">
                    <div class="fp-label">${isFr ? 'Trajet' : 'Trip'}</div>
                    <div class="fp-value">${fuel.tripFuelL ?? '—'}L</div>
                </div>
                ${fuel.diversion ? `
                <div class="fp-cell" title="${isFr ? 'Rejoindre le terrain de dégagement depuis l\u2019arrivée (navigation + intégration)' : 'Reach the alternate field from destination (navigation + integration)'} : ${fuel.diversion.distNm} NM · ${fuel.diversion.timeMin ?? '—'} min${fuel.diversion.gsFallback ? ` — ${_divWindTxt(isFr)}` : ''}">
                    <div class="fp-label">${isFr ? 'Dégagement' : 'Alternate'} ${fuel.diversion.icao}</div>
                    <div class="fp-value"${fuel.diversion.gsFallback ? ' style="color:var(--c-warn);"' : ''}>${fuel.diversion.fuelL != null ? fuel.diversion.fuelL : '—'}L${fuel.diversion.gsFallback ? ' ⚠' : ''}</div>
                    ${plan.isMultiLeg ? '' : `<div class="fp-sub">${Math.round(fuel.diversion.distNm)} NM${fuel.diversion.magHeading != null ? ` · ${String(fuel.diversion.magHeading).padStart(3, '0')}°` : ''}${fuel.diversion.timeMin != null ? ` · ${fmtTime(fuel.diversion.timeMin)}` : ''}</div>`}
                </div>` : ''}
                <div class="fp-cell" title="${isFr ? 'Roulage départ + intégration + roulage arrivée (forfaits mini)' : 'Taxi-out + integration + taxi-in (minimum allowances)'}">
                    <div class="fp-label">${isFr ? 'Roulage + intégr.' : 'Taxi + integ.'} (${fuel.groundMin ?? 0}min)</div>
                    <div class="fp-value">${fuel.groundL ?? 0}L</div>
                </div>
                <div class="fp-cell">
                    <div class="fp-label">${isFr ? 'Réserve' : 'Reserve'} (${fuel.reserveMin ?? (isNight ? RESERVES.NIGHT_MIN : RESERVES.DAY_MIN)}min)</div>
                    <div class="fp-value">${fuel.reserveL}L</div>
                </div>
                ${fuel.unusableL > 0 ? `
                <div class="fp-cell" title="${isFr ? 'Carburant inutilisable du manuel de vol (jamais consommable, mais embarqué dans le réservoir)' : 'Unusable fuel from the POH (never burnable, but on board in the tank)'}">
                    <div class="fp-label">${isFr ? 'Inut.' : 'Unusable'}</div>
                    <div class="fp-value">${fuel.unusableL}L</div>
                </div>` : ''}
                <div class="fp-cell">
                    <div class="fp-label">${isFr ? 'Total requis' : 'Total req.'}</div>
                    <div class="fp-value fp-value-total">${fuel.totalL ?? '—'}L</div>
                </div>
            </div>
        </div>

        <div id="fp-leg2-block">${_leg2InnerHtml(plan, isFr, isNight, tas, burn)}</div>

        <div id="fp-minima-block">${_minimaSectionInner(plan, isFr)}</div>

        ${cl ? `
            <div class="fp-section fp-bloc">
                <div class="fp-section-title">${isFr ? 'Relief sous la route' : 'Terrain clearance'}</div>
                <div class="fp-grid fp-grid-3 fp-mt6">
                    <div class="fp-cell">
                        <div class="fp-label">${isFr ? 'Altitude max sol' : 'Max terrain'}</div>
                        <div class="fp-value">${plan.elevationProfile.maxFt} ft</div>
                    </div>
                    <div class="fp-cell" title="${isFr
                        ? 'Marge la plus faible entre la croisière et le relief/obstacle dominant (± 0,5 NM). Le jour : rouge sous 500 ft, hauteur minimale réglementaire au-dessus du sol, de l’eau ou de l’obstacle (SERA.5005 f) 2)) ; orange sous 1000 ft, marge conseillée (1000 ft exigés au-dessus des agglomérations, SERA.5005 f) 1)). La NUIT en France : rouge sous 1500 ft (FRA.5005 c) 5), hors itinéraire publié — 2000 ft en région montagneuse, non zonée ici)'
                        : 'Thinnest margin between cruise and the dominant terrain/obstacle (±0.5 NM). By day: red below 500 ft, the regulatory minimum height above ground, water or obstacle (SERA.5005 f) 2)); amber below 1,000 ft, advised margin (1,000 ft required over congested areas, SERA.5005 f) 1)). At NIGHT in France: red below 1,500 ft (FRA.5005 c) 5), off published routes — 2,000 ft over mountainous areas, not zoned here)'}">
                        <div class="fp-label">${isFr ? 'Marge mini' : 'Min clearance'}</div>
                        <div class="fp-value" style="color:${clearColor};">
                            ${cl.minClearanceFt >= 0 ? '+' : ''}${cl.minClearanceFt} ft
                        </div>
                    </div>
                    ${(() => {
                        const obs = plan.obstacles || [];
                        if (!obs.length) return '';
                        const top = obs.reduce((m, o) => (o.topFt > (m?.topFt ?? -Infinity) ? o : m), null);
                        if (!top) return '';
                        const lib = top.type || top.name || (isFr ? 'obstacle' : 'obstacle');
                        return `<div class="fp-cell" title="${isFr ? 'Sommet d\u2019obstacle le plus élevé du couloir (± 0,5 NM, base SIA) — compris dans la marge mini et la Z sécu' : 'Highest obstacle top in the corridor (±0.5 NM, SIA) — included in min clearance and MSA'}">
                            <div class="fp-label">${isFr ? 'Obstacle max' : 'Max obstacle'}</div>
                            <div class="fp-value" style="color:${top.topFt >= (plan.elevationProfile.maxFt ?? 0) ? 'var(--c-warn)' : 'inherit'};">${top.topFt} ft · ${escapeHtml(lib)}</div>
                        </div>`;
                    })()}
                </div>
                ${(() => {
                    const tc = plan.trueCruise;
                    if (!tc || !(tc.qnhPenaltyFt > 0 || tc.tempPenaltyFt > 0)) return '';
                    const parts = [];
                    if (tc.qnhPenaltyFt > 0) parts.push(isFr
                        ? `${tc.source ? tc.source.replace('METAR ', 'QNH ') : 'QNH'} sous 1013 : −${tc.qnhPenaltyFt} ft si le QNH baisse en route ou si l'altimètre n'est pas recalé (pire cas)`
                        : `${tc.source ? tc.source.replace('METAR ', 'QNH ') : 'QNH'} below 1013: −${tc.qnhPenaltyFt} ft if QNH falls en route or the altimeter is not reset (worst case)`);
                    if (tc.tempPenaltyFt > 0) parts.push(`${isFr ? 'air froid' : 'cold air'} −${tc.tempPenaltyFt} ft`);
                    return `<div class="fp-note">
                        <i data-lucide="triangle-alert" style="width:14px;height:14px;vertical-align:middle;"></i>
                        ${isFr
                            ? `Marge calculée sur l'altitude VRAIE ≈ ${tc.trueFt} ft (${parts.join(' · ')}) — l'indiqué ${plan.cruiseAltFt} ft vous met plus bas par temps froid/QNH bas.`
                            : `Margin computed on TRUE altitude ≈ ${tc.trueFt} ft (${parts.join(' · ')}) — indicated ${plan.cruiseAltFt} ft puts you lower in cold air/low QNH.`}
                    </div>`;
                })()}
                ${cl.level !== 'ok' ? `
                    <div style="margin-top:6px; padding:6px 10px; background:rgba(${cl.level === 'danger' ? '239,68,68' : '245,158,11'},0.1); border-radius:6px; font-size:var(--fs-legende); color:${clearColor};">
                        <i data-lucide="${cl.level === 'danger' ? 'alert-octagon' : 'alert-triangle'}" style="width:14px;height:14px;vertical-align:middle;"></i>
                        ${cl.level === 'danger'
                            ? (cl.belowTerrain
                                ? (isFr ? 'Altitude de croisière SOUS le relief — augmentez l\'altitude' : 'Cruise altitude BELOW terrain — climb higher')
                                : (isFr
                                    ? `Sous la hauteur minimale réglementaire (${plan.clearanceLegalFt ?? 500} ft${isNight ? ' de nuit, FRA.5005 c) 5)' : ' au-dessus du sol ou de l’obstacle, SERA.5005 f) 2)'}) — augmentez l'altitude`
                                    : `Below the regulatory minimum height (${plan.clearanceLegalFt ?? 500} ft${isNight ? ' at night, FRA.5005 c) 5)' : ' above ground or obstacle, SERA.5005 f) 2)'}) — climb higher`))
                            : (isFr
                                ? `Marge de franchissement réduite (< ${plan.clearanceRegFt ?? 1000} ft conseillés${isNight ? ' — nuit' : ''})`
                                : `Reduced terrain clearance (< ${plan.clearanceRegFt ?? 1000} ft advised${isNight ? ' — night' : ''})`)}
                    </div>
                ` : ''}
            </div>
        ` : ''}

        <div id="fp-agglo-block"></div>
        <div id="fp-obst-block"></div>
        <div id="fp-parcs-block"></div>

        ${plan.isMultiLeg && plan.legs?.length ? `
            <div class="fp-section fp-bloc">
                <div class="fp-section-title fp-row">
                    <span class="fp-ellipsis">${isFr ? 'Détail des waypoints (' + plan.legs.length + ')' : 'Leg details (' + plan.legs.length + ')'}</span>
                    ${plan.legs.length >= 3 ? `<button type="button" class="fp-invert-btn" title="${isFr ? 'Inverser complètement le sens des points de passage' : 'Completely reverse the waypoint order'}">
                        <i data-lucide="arrow-down-up" style="width:14px;height:14px;"></i>
                        <span>${isFr ? 'Inverser' : 'Reverse'}</span>
                    </button>` : ''}
                </div>
                <table class="fp-navlog fp-mt6">
                    <thead>
                        <tr>
                            <th>${isFr ? 'Tronçon' : 'Leg'}</th>
                            <th>${isFr ? 'Dist' : 'Dist'}</th>
                            <th>${isFr ? 'Cap' : 'Hdg'}</th>
                            <th>ETE</th>
                            <th>${isFr ? 'Conso' : 'Fuel'}</th>
                            <th>${isFr ? 'Fréq' : 'Freq'}</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${((passagesPlan) => navLogLegs(plan).filter(r => !r.diversion).map((r, i, all) => {
                            const f = _legMainFreq(r.toIcao);
                            const inter = i < all.length - 1;
                            const pose = r.pose, touch = r.touch;
                            const passage = passagesPlan[i + 1] || 1;
                            const poseBtn = inter
                                ? ` <button type="button" class="fp-pose-toggle${pose ? ' on' : ''}${touch ? ' touch' : ''}" data-icao="${escapeHtml(r.toIcao)}" data-passage="${passage}" title="${touch
                                    ? (isFr ? 'Touch-and-go (sans roulage) — cliquer pour la passer en survol' : 'Touch-and-go (no taxi) — click to make it an overfly')
                                    : pose
                                    ? (isFr ? 'Étape posée (arrêt complet) — cliquer pour un touch-and-go' : 'Full-stop landing — click for a touch-and-go')
                                    : (isFr ? 'Survolé — cliquer pour s’y poser (étape)' : 'Overflown — click to land there (stopover)')}">${touch ? 'T&amp;G' : pose ? (isFr ? 'Posé' : 'Stop') : (isFr ? 'Survol' : 'Overfly')}</button>`
                                : '';
                            return `
                            <tr>
                                <td><b>${escapeHtml(_wpDisplayName(r.fromIcao))}</b> → <b>${escapeHtml(_wpDisplayName(r.toIcao))}</b>${poseBtn}</td>
                                <td data-label="${isFr ? 'Dist' : 'Dist'}">${r.distNm} NM</td>
                                <td data-label="${isFr ? 'Cap' : 'Hdg'}">${r.cmDeg != null ? _deg3(r.cmDeg) + '°' : '—'}</td>
                                <td data-label="ETE">${r.tavMin != null ? fmtTime(r.tavMin) : '—'}</td>
                                <td data-label="${isFr ? 'Conso' : 'Fuel'}"><span class="fp-conso">${r.fuelL != null ? r.fuelL + ' L' : '—'}${r.escaleL > 0
                                    ? `<span class="fp-escale" title="${isFr ? `Vol ${r.fuelVolL} L + forfait d’escale ${r.escaleMin} min` : `Flight ${r.fuelVolL} L + stop allowance ${r.escaleMin} min`}"><span>+ ${r.escaleL} L ${touch ? 'T&amp;G' : (isFr ? 'escale' : 'stop')}</span></span>`
                                    : ''}</span></td>
                                <td class="freq-cell" data-label="${isFr ? 'Fréq' : 'Freq'}">${f ? f.freq.toFixed(3) + (f.type ? ' ' + escapeHtml(f.type) : '') : '—'}</td>
                            </tr>`;
                        }).join(''))(passagesEscale((plan.waypoints || []).map(w => w.icao)))}
                        ${(() => {
                            const dv = navLogLegs(plan).find(r => r.diversion);
                            if (!dv) return '';
                            const f = _legMainFreq(dv.toIcao);
                            return `
                            <tr class="fp-div-row" title="${isFr ? 'Branche de dégagement depuis l’arrivée (navigation + intégration) — comptée dans le carburant requis, pas dans le total du trajet' : 'Alternate leg from destination (navigation + integration) — counted in required fuel, not in the trip total'}">
                                <td><b>${escapeHtml(_wpDisplayName(dv.fromIcao))}</b> ⇢ <b>${escapeHtml(_wpDisplayName(dv.toIcao))}</b> <span class="fp-div-tag">${isFr ? 'Dégagement' : 'Alternate'}</span></td>
                                <td data-label="${isFr ? 'Dist' : 'Dist'}">${dv.distNm} NM</td>
                                <td data-label="${isFr ? 'Cap' : 'Hdg'}">${dv.cmDeg != null ? _deg3(dv.cmDeg) + '°' : '—'}</td>
                                <td data-label="ETE">${dv.tavMin != null ? fmtTime(dv.tavMin) : '—'}</td>
                                <td data-label="${isFr ? 'Conso' : 'Fuel'}"${dv.gsFallback ? ` style="color:var(--c-warn);" title="${_divWindTxt(isFr)}"` : ''}>${dv.fuelL != null ? dv.fuelL + ' L' : '—'}${dv.gsFallback ? ' ⚠' : ''}</td>
                                <td class="freq-cell" data-label="${isFr ? 'Fréq' : 'Freq'}">${f ? f.freq.toFixed(3) + (f.type ? ' ' + escapeHtml(f.type) : '') : '—'}</td>
                            </tr>`;
                        })()}
                        <tr class="total">
                            <td>${isFr ? 'TOTAL' : 'TOTAL'}</td>
                            <td data-label="${isFr ? 'Dist' : 'Dist'}">${plan.totalDistanceNm} NM</td>
                            <td data-label="${isFr ? 'Cap' : 'Hdg'}">—</td>
                            <td data-label="ETE">${fmtTime(plan.totalTimeMin)}</td>
                            <td data-label="${isFr ? 'Conso' : 'Fuel'}">${navLogLegs(plan).totalFuelL ?? plan.fuel.tripFuelL} L</td>
                            <td class="freq-cell">—</td>
                        </tr>
                    </tbody>
                </table>
            </div>
        ` : ''}

        <div class="fp-footnote">
            <i data-lucide="info" style="width:14px;height:14px;vertical-align:middle;"></i>
            ${isFr
                ? 'Calculs basés sur le vent Open-Meteo à l\'altitude de croisière et l\'élévation du relief. Le POH de l\'avion reste la référence légale.'
                : 'Computations based on Open-Meteo winds at cruise altitude and terrain elevation. The aircraft POH remains the legal reference.'}
        </div>
    `;
    if (window.lucide) window.lucide.createIcons({ root: container });
    _wireInputs(container, from, to);
    _wireLeg2(container, { plan, isFr, isNight, tas, burn });
    _attachMinima(container, plan, isFr);
    renderAgglomerationSection(container.querySelector('#fp-agglo-block'), plan, isFr);
    renderObstacleSection(container.querySelector('#fp-obst-block'), plan, isFr);
    renderParcsSection(container.querySelector('#fp-parcs-block'), plan, isFr);
    const nightDetected = !isNight && _nightAtEndpoints(plan, from, to);
    if (state.planDepartHour != null) _renderDepartHint(container, plan, isFr);
    if (nightDetected) _renderNightHint(container, isFr);
    if (getActiveAircraft()?.vfrDayOnly && (isNight || nightDetected)) _renderDayOnlyAlert(container, isFr);
    // Frontière franchie : plan de vol obligatoire (SERA.4001 b) 6)), js/frontieres-ui.js.
    chargerModule('./frontieres-ui.js').then(m => m.afficherAlertePlanificateur(container, plan)).catch(() => {});
}
function _confirmNavLogPdf(isFr, { file = false, local = false, fuelShort = null } = {}) {
    return new Promise(resolve => {
        document.getElementById('navlog-confirm-modal')?.remove();
        const modal = document.createElement('div');
        modal.id = 'navlog-confirm-modal';
        modal.className = 'modal-overlay visible';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        const items = local ? (isFr ? [
            ['clock', '<b>Durée estimée</b> — le devis carburant (durée + roulage + réserve + inutilisable) en découle'],
            ['gauge', '<b>QNH et vent du terrain</b> — METAR capturé à l\'instant de la génération, souvent périmé au décollage'],
            ['radio', '<b>Piste en service et fréquences</b> — à confirmer sur une carte VAC / NOTAM à jour'],
            ['fuel', '<b>Carburant embarqué</b> — à recouper avec la jauge avant le vol'],
        ] : [
            ['clock', '<b>Estimated duration</b> — the fuel quote (duration + taxi + reserve + unusable) follows from it'],
            ['gauge', '<b>Field QNH and wind</b> — METAR captured when generated, likely outdated at takeoff'],
            ['radio', '<b>Runway in use and frequencies</b> — confirm against an up-to-date VAC chart / NOTAM'],
            ['fuel', '<b>Fuel on board</b> — cross-check against the gauge before the flight'],
        ]) : (isFr ? [
            ['compass', '<b>Caps (RM/CM) et dérive</b> — recalculés avec le vent <i>estimé</i> au moment du calcul, pas le vent réel'],
            ['mountain', '<b>Altitudes</b> — Z sécu (bande ±5 NM : relief et obstacles + 1000 ft) et altitude retenue, à confronter au relief réel et aux zones réglementées'],
            ['clock', '<b>Temps de vol (Tsv/Tav) et vitesse sol</b> — dépendants du vent réel rencontré'],
            ['fuel', '<b>Carburant</b> — trajet et réserve à recouper avec le POH de l\'avion et la consommation réelle'],
            ['radio', '<b>Fréquences et piste en service</b> — à confirmer sur une carte VAC / NOTAM à jour'],
            ['gauge', '<b>QNH et vent de départ</b> — METAR capturé à l\'instant de la génération, souvent périmé au décollage'],
        ] : [
            ['compass', '<b>Headings (MH/CH) and drift</b> — computed with the <i>estimated</i> wind at calculation time, not the actual wind'],
            ['mountain', '<b>Altitudes</b> — MSA (±5 NM band: terrain and obstacles + 1000 ft) and chosen level, to be checked against actual terrain and restricted areas'],
            ['clock', '<b>ETE and ground speed</b> — depend on the actual wind encountered'],
            ['fuel', '<b>Fuel</b> — trip and reserve to be cross-checked against the aircraft POH and actual consumption'],
            ['radio', '<b>Frequencies and runway in use</b> — confirm against an up-to-date VAC chart / NOTAM'],
            ['gauge', '<b>Departure QNH and wind</b> — METAR captured when generated, likely outdated at takeoff'],
        ]);

        modal.innerHTML = `
            <div class="modal-content fp-modal-docs">
                <div class="modal-header">
                    <h2 class="fp-modal-title">
                        <i data-lucide="alert-triangle" style="width:20px;height:20px;color:var(--c-warn);"></i>
                        ${file
                            ? (local
                                ? (isFr ? 'Dossier de vol local — à vérifier avant impression' : 'Local flight file — verify before printing')
                                : (isFr ? 'Dossier de vol — à vérifier avant impression' : 'Flight file — verify before printing'))
                            : (isFr ? 'À vérifier avant d\'imprimer' : 'Verify before printing')}
                    </h2>
                    <button class="btn-close-modal" data-cancel title="${isFr ? 'Annuler' : 'Cancel'}" aria-label="${isFr ? 'Annuler' : 'Cancel'}"><i data-lucide="x"></i></button>
                </div>
                <div class="modal-body fp-docs-body">
                    ${fuelShort ? `<div class="fp-fuel-short" role="alert">
                        <i data-lucide="fuel" style="width:16px;height:16px;flex-shrink:0;"></i>
                        <span><b>${isFr ? 'Carburant insuffisant' : 'Insufficient fuel'}</b> — ${isFr ? 'embarqué' : 'on board'} ${fuelShort.onBoard} L, ${isFr ? 'requis' : 'required'} ${fuelShort.required} L.</span>
                        <button type="button" class="btn-secondary fp-fuel-goto" data-goto-fuel>${isFr ? 'Aller au carburant' : 'Go to fuel'}</button>
                    </div>` : ''}
                    <p class="fp-para">
                        ${isFr
                            ? (local
                                ? 'Ce dossier de vol local est <b>généré automatiquement</b> (METAR, NOTAM, devis carburant du widget Centrage). Ces valeurs sont une <b>aide à la préparation, pas une garantie</b>. Avant le vol, vérifiez chaque valeur :'
                                : 'Ce dossier de vol est <b>généré automatiquement</b> à partir des données du planificateur (vent Open-Meteo estimé à l\'altitude de croisière, relief, performances saisies). Ces valeurs sont une <b>aide à la préparation, pas une garantie</b>. Avant tout usage en vol, vérifiez chaque valeur :')
                            : (local
                                ? 'This local flight file is <b>generated automatically</b> (METAR, NOTAM, fuel quote from the Balance widget). These values are a <b>preparation aid, not a guarantee</b>. Before the flight, verify every value:'
                                : 'This nav log is <b>generated automatically</b> from the flight planner data (estimated Open-Meteo wind at cruise altitude, terrain, entered performance). These values are a <b>preparation aid, not a guarantee</b>. Before any in-flight use, verify every value:')}
                    </p>
                    <div class="fp-docs-list">
                        ${items.map(([icon, txt]) => `
                            <div class="fp-docs-item">
                                <i data-lucide="${icon}" style="width:14px;height:14px;color:var(--primary);flex-shrink:0;margin-top:2px;"></i>
                                <span>${txt}</span>
                            </div>`).join('')}
                    </div>
                    <div class="fp-docs-sep">
                        <div class="fp-docs-kicker">
                            <i data-lucide="clipboard-check" style="width:14px;height:14px;vertical-align:middle;"></i>
                            ${isFr ? ' Documents à bord — cochez après vérification' : 'Documents on board — tick after checking'}
                        </div>
                        <div class="fp-docs-grid">
                            ${(isFr ? [
                                '<b>Licence</b> et certificat médical (ou licence ULM) à jour',
                                '<b>Carnet de vol</b> à jour',
                                '<b>Documents avion</b> : immatriculation, assurance RC, manuel de vol / fiche de pesée',
                                '<b>Cartes du jour</b> : VAC départ / arrivée / dégagement + dossier de vol',
                            ] : [
                                '<b>Licence</b> and medical (or microlight licence) valid',
                                '<b>Logbook</b> up to date',
                                '<b>Aircraft documents</b>: registration, RC insurance, POH / weight &amp; balance sheet',
                                '<b>Today\u2019s charts</b>: departure / destination / alternate VAC + nav log',
                            ]).map(d => `
                                <label class="fp-docs-label">
                                    <input type="checkbox" class="docs-check fp-docs-check">
                                    <span>${d}</span>
                                </label>`).join('')}
                        </div>
                    </div>
                    <p class="fp-para-muted">
                        ${isFr
                            ? 'Les champs laissés vides (pilote, c/sign, heures, horomètres, HEA/HRA, checks) sont à <b>compléter à la main</b>.'
                            : 'Empty fields (pilot, c/sign, times, hobbs, ETA/ATA, checks) must be <b>filled in by hand</b>.'}
                    </p>
                    <div class="fp-warn-box">
                        <i data-lucide="scale" style="width:14px;height:14px;vertical-align:middle;"></i>
                        ${isFr
                            ? ' Ce document ne remplace ni le POH de l\'avion, ni les cartes officielles, ni la préparation réglementaire du vol. <b>Le commandant de bord reste seul responsable</b> de la vérification des informations et de ses décisions.'
                            : ' This document does not replace the aircraft POH, official charts or the regulatory flight preparation. <b>The pilot-in-command remains solely responsible</b> for verifying the information and for their decisions.'}
                    </div>
                </div>
                <div class="modal-footer">
                    <button class="btn-secondary" data-cancel>${isFr ? 'Annuler' : 'Cancel'}</button>
                    <button class="btn-primary" data-ok disabled>
                        <i data-lucide="printer" style="width:14px;height:14px;"></i>
                        ${file
                            ? (isFr ? 'J\'ai vérifié — générer le dossier' : 'Verified — generate the file')
                            : (isFr ? 'J\'ai vérifié — générer et ouvrir' : 'Verified — generate & open')}
                    </button>
                </div>
            </div>`;

        document.body.appendChild(modal);
        if (window.lucide) window.lucide.createIcons({ root: modal });

        const onKey = (e) => { if (e.key === 'Escape') done(false); };
        const done = (val) => {
            document.removeEventListener('keydown', onKey);
            modal.remove();
            resolve(val);
        };
        modal.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', () => done(false)));
        modal.querySelector('[data-ok]').addEventListener('click', () => done(true));
        modal.querySelector('[data-goto-fuel]')?.addEventListener('click', () => {
            done(false);
            import('./flight-file.js').then(m => m.gotoFlightFileTile('fuel')).catch(signalerModuleIndisponible);
        });
        modal.addEventListener('click', e => { if (e.target === modal) done(false); });
        document.addEventListener('keydown', onKey);
        const docsBoxes = [...modal.querySelectorAll('.docs-check')];
        const okBtn = modal.querySelector('[data-ok]');
        const syncOk = () => {
            const all = docsBoxes.length > 0 && docsBoxes.every(b => b.checked);
            okBtn.disabled = !all;
            okBtn.style.opacity = all ? '' : '0.45';
            okBtn.style.cursor = all ? '' : 'not-allowed';
        };
        docsBoxes.forEach(b => b.addEventListener('change', syncOk));
        syncOk();

        modal.querySelector('[data-ok]').focus();
    });
}

function _renderError(container, from, to, isFr) {
    container.innerHTML = `
        <div class="fp-empty fp-empty--compact">
            <i data-lucide="map-pin-off" style="width:20px;height:20px;"></i>
            <div class="fp-mt6">${isFr ? 'Coordonnées des terrains indisponibles. Chargez d\'abord la météo de chaque terrain.' : 'Airport coordinates unavailable. Load weather for each airport first.'}</div>
        </div>
    `;
    if (window.lucide) window.lucide.createIcons({ root: container });
}
export function _wpDisplayName(code) {
    const apt = getAirportByICAO(code);
    return apt?.freeWp && apt.name ? apt.name : code;
}
let _resolveFreeWpToken = null;
export function registerFreeWpResolver(fn) { _resolveFreeWpToken = fn; }
// { dep, dest } facultatifs : le départ tapé en tête ou la destination tapée en fin ne sont pas des points tournants
// (la route les ajoute déjà, ce serait une branche de 0 NM).
export function parseWaypointsField(value, { dep = '', dest = '' } = {}) {
    const codes = _parseWaypointCodes(value);
    const d = String(dep || '').toUpperCase(), a = String(dest || '').toUpperCase();
    while (d && codes[0] === d) codes.shift();
    while (a && codes[codes.length - 1] === a) codes.pop();
    return codes;
}
function _parseWaypointCodes(value) {
    const out = [];
    for (const t of String(value || '').toUpperCase().split(/\s+/)) {
        if (!t) continue;
        if (/^[A-Z][A-Z0-9]{3}$/.test(t)) { out.push(t); continue; }
        const code = _resolveFreeWpToken?.(t);
        if (code && /^[A-Z0-9][A-Z0-9-]{0,9}$/.test(code)) out.push(code);
    }
    // Un même point peut revenir (retour par la même route), mais jamais deux fois de suite.
    return out.filter((c, i) => c !== out[i - 1]);
}
export function formatWaypointsField(codes) {
    return (Array.isArray(codes) ? codes : [])
        .map(c => String(c).toUpperCase())
        .join(' ');
}

function _renderInputs(from, to, fromName, toName, alt, tas, burn, isNight, isFr) {
    const waypointsValue = (state.route && state.route.length > 2)
        ? formatWaypointsField(state.route.slice(1, -1)) : '';
    const wps = (state.route && state.route.length > 2) ? state.route.slice(1, -1) : [];
    const wpListHtml = wps.length ? `
        <div id="fp-waypoint-list" class="fp-waypoint-list">
            ${wps.map((code, i) => {
                const apt = getAirportByICAO(code);
                const name = apt?.name || code;
                const renamable = !!apt?.freeWp;
                const display = code;
                return `<div class="fp-wp-row">
                    <span class="fp-wp-num">${i + 1}.</span>
                    <span class="fp-wp-code">${escapeHtml(display)}</span>
                    ${!renamable || display !== name ? `<span class="fp-wp-name">${escapeHtml(name)}</span>` : ''}
                    ${renamable ? `<button class="fp-wp-rename" data-icao="${escapeHtml(code)}" title="${isFr ? 'Renommer ce repère' : 'Rename this waypoint'}"><i data-lucide="pencil" style="width:14px;height:14px;"></i></button>` : ''}
                    <button class="fp-wp-del" data-icao="${escapeHtml(code)}" title="${isFr ? 'Retirer ce waypoint du plan' : 'Remove this waypoint from the plan'}"><i data-lucide="x" style="width:14px;height:14px;"></i></button>
                </div>`;
            }).join('')}
        </div>` : '';
    return `
        <div class="fp-route fp-route-head">
            <div class="fp-flex">
                <div class="fp-kicker">${isFr ? 'Départ' : 'From'}</div>
                <div class="fp-dest-name">${escapeHtml(from)} · ${escapeHtml(fromName)}</div>
            </div>
            <i data-lucide="arrow-right" style="width:16px;height:16px;color:var(--text-muted);flex-shrink:0;"></i>
            <div class="fp-flex">
                <div class="fp-kicker">${isFr ? 'Destination' : 'To'}</div>
                <div class="fp-dest-name">${escapeHtml(to)} · ${escapeHtml(toName)}</div>
            </div>
        </div>
        <div class="fp-inputs">
            <label class="fp-input-label fp-span-all" title="${isFr ? 'Waypoints intermédiaires (codes OACI séparés par espaces)' : 'Intermediate waypoints (ICAO codes, space-separated)'}">
                <span>${isFr ? 'Waypoints (optionnel)' : 'Waypoints (optional)'}</span>
                <span class="fp-wp-field">
                    <input type="text" id="fp-waypoints" value="${escapeHtml(waypointsValue)}" placeholder="${isFr ? 'LFPB LFOB puis Tab' : 'LFPB LFOB then Tab'}" class="fp-input fp-input-wp">
                    ${waypointsValue.trim().split(/\s+/).filter(Boolean).length >= 2 ? `<button type="button" class="fp-invert-btn" title="${isFr ? 'Inverser complètement le sens des points de passage' : 'Completely reverse the waypoint order'}">
                        <i data-lucide="arrow-down-up" style="width:14px;height:14px;"></i>
                        <span>${isFr ? 'Inverser' : 'Reverse'}</span>
                    </button>` : ''}
                    ${wps.length && String(from).toUpperCase() !== String(to).toUpperCase() ? `<button type="button" class="fp-invert-btn fp-return-btn" data-mode="miroir" title="${isFr ? `Ajouter le retour par la même route : ${escapeHtml(to)} devient une étape posée, puis les points de l’aller en sens inverse jusqu’à ${escapeHtml(from)}` : `Add the return by the same route: ${escapeHtml(to)} becomes a stopover, then the outbound points in reverse back to ${escapeHtml(from)}`}">
                        <i data-lucide="repeat" style="width:14px;height:14px;"></i>
                        <span>${isFr ? '+ Retour' : '+ Return'}</span>
                    </button>` : ''}
                </span>
            </label>
            <label class="fp-input-label" title="${isFr
                ? 'Altitude de croisière en ft QNH. À plus de 3 000 ft au-dessus du sol (ASFC), niveaux semi-circulaires (SERA.5005 g)) ; en dessous, altitude libre : impairs + 500 vers l’est (000-179°), pairs + 500 vers l’ouest (180-359°). Sous l’altitude de transition (5 000 ft par défaut en France, AIP ENR 1.7) en altitude QNH (3 500 ft, 4 500 ft), au-dessus en niveau de vol calé 1013 (FL055, FL065…). La marge de survol exigée passe à 1500 ft la nuit (FRA.5005 c) 5)).'
                : 'Cruise altitude in ft QNH. More than 3,000 ft above ground (ASFC), semi-circular levels (SERA.5005 g)); below that, any altitude: odd + 500 eastbound (000-179°), even + 500 westbound (180-359°). Below the transition altitude (5,000 ft by default in France, AIP ENR 1.7) fly an altitude on QNH (3,500 ft, 4,500 ft); above it a flight level on 1013 (FL055, FL065…). Required terrain clearance rises to 1,500 ft at night (FRA.5005 c) 5)).'}\">
                <span>${isFr ? 'Alt. croisière (ft)' : 'Cruise alt (ft)'}</span>
                <input type="number" id="fp-cruise-alt" value="${alt}" min="0" step="500" class="fp-input">
            </label>
            <label class="fp-input-label" title="${isFr ? 'Vitesse vraie (TAS), pas l’IAS lue au badin : TAS ≈ IAS + 2 % par 1 000 ft.' : 'True airspeed (TAS), not the IAS on the airspeed indicator: TAS ≈ IAS + 2 % per 1,000 ft.'}">
                <span>${isFr ? 'Vitesse air — TAS (kt)' : 'TAS (kt)'}</span>
                <input type="number" id="fp-tas" value="${tas}" min="1" step="5" class="fp-input">
            </label>
            <div class="fp-input-label" title="${isFr ? 'Heure de départ prévue, en UTC. Le vent en altitude, la nuit, la coupe des nuages et la fenêtre des NOTAM sont calculés pour cette heure. Vide : départ immédiat. Une heure déjà passée de plus d’une heure désigne le lendemain.' : 'Planned departure time, UTC. Winds aloft, night, the cloud cross-section and the NOTAM window are computed for that time. Empty: immediate departure. A time more than one hour in the past means tomorrow.'}">
                <label for="fp-depart">${isFr ? 'Départ (UTC)' : 'Departure (UTC)'}</label>
                <div class="fp-depart-row">
                    <input type="time" id="fp-depart" value="${_departFieldValue()}" class="fp-input">
                    <label class="fp-night-label" title="${isFr ? 'Vol de nuit (réserve 45 min au lieu de 30) : cochée automatiquement si le départ, l’arrivée ou la réserve tombent dans la nuit aéronautique. Décocher pour revenir en « jour » si l’heure de départ réelle est de jour.' : 'Night flight (45 min reserve): ticked automatically when departure, arrival or reserve fall within aeronautical night. Untick to go back to “day” if the actual departure time is in daylight.'}">
                        <input type="checkbox" id="fp-night" ${isNight ? 'checked' : ''}>
                        <span>${isFr ? 'Nuit' : 'Night'}</span>
                    </label>
                </div>
            </div>
            <label class="fp-input-label" title="${isFr ? 'Consommation de croisière de l\u2019avion actif — PARAMÈTRE INFORMATIF : issue de la fiche avion (fenêtre Flotte), elle alimente le devis mais ne se modifie pas ici.' : 'Cruise burn of the active aircraft — INFORMATIONAL: from the aircraft sheet (Fleet window), it feeds the quote but is not editable here.'}">
                <span>${isFr ? 'Conso (L/h) · info' : 'Burn (L/h) · info'}</span>
                <input type="number" id="fp-burn" value="${burn}" min="0" step="1" class="fp-input fp-input-ro" readonly tabindex="-1" aria-readonly="true">
            </label>
        </div>
        ${wpListHtml}
    `;
}

function _departFieldValue() {
    const h = state.planDepartHour;
    if (!Number.isFinite(h)) return '';
    const min = Math.round(h * 60) % 1440;
    return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
}
function _wireInputs(container, from, to) {
    const recalc = () => {
        if (_recalculating) return;
        _recalculating = true;
        try {
            const toLive = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase() || to;
            const wpInput = container.querySelector('#fp-waypoints');
            if (wpInput) {
                const wps = parseWaypointsField(wpInput.value, { dep: from, dest: toLive });
                state.route = wps.length ? [from, ...wps, toLive] : null;
                state.routePoses = (state.routePoses || []).filter(c => wps.includes(escaleCode(c)));
                state.routeTouches = (state.routeTouches || []).filter(c => wps.includes(escaleCode(c)));
            }
            showFlightPlanner(from, toLive);
            setTimeout(() => window.dispatchEvent(new CustomEvent('route-changed')), 0);
        } finally {
            _recalculating = false;
        }
    };
    container.querySelector('#fp-cruise-alt')?.addEventListener('change', recalc);
    container.querySelector('#fp-tas')?.addEventListener('change', (e) => {
        const v = parseInt(e.target.value, 10);
        _tasManual = Number.isFinite(v) && v > 0 ? { acId: getActiveAircraftId(), value: v } : null;
        recalc();
    });
    container.querySelector('#fp-depart')?.addEventListener('change', (e) => {
        const m = /^(\d{2}):(\d{2})$/.exec(e.target.value || '');
        state.planDepartHour = m ? Number(m[1]) + Number(m[2]) / 60 : null;
        // Nouvelle heure : la détection automatique de la nuit reprend la main.
        _nightChoice = null;
        recalc();
    });
    container.querySelector('#fp-night')?.addEventListener('change', (e) => {
        _nightChoice = { key: `${String(from).toUpperCase()}|${String(to).toUpperCase()}`, night: !!e.target.checked };
        recalc();
    });
    container.querySelector('#fp-waypoints')?.addEventListener('change', recalc);
    container.querySelectorAll('.fp-pose-toggle').forEach(btn => {
        btn.addEventListener('click', () => {
            const code = String(btn.dataset.icao || '').toUpperCase();
            if (!code) return;
            // Cycle : survol → posé (arrêt complet) → touch-and-go → survol, pour ce passage seulement
            // (un terrain vu à l'aller et au retour se règle séparément).
            const route = (state.route || []).map(c => String(c || '').toUpperCase());
            const passage = Number(btn.dataset.passage) || 1;
            const r = basculerEscale(state.routePoses, state.routeTouches, route, code, passage);
            state.routePoses = r.poses;
            state.routeTouches = r.touches;
            recalc();
        });
    });
    container.querySelectorAll('.fp-wp-rename').forEach(btn => {
        btn.addEventListener('click', async () => {
            const icao = btn.dataset.icao;
            const apt = getAirportByICAO(icao);
            const name = await _promptRenameWaypoint(icao, apt?.name || icao);
            if (name) {
                document.dispatchEvent(new CustomEvent('rename-free-waypoint', { detail: { icao, name } }));
            }
        });
    });
    container.querySelectorAll('.fp-wp-del').forEach(btn => {
        btn.addEventListener('click', () => {
            const icao = btn.dataset.icao;
            const wpInput = container.querySelector('#fp-waypoints');
            if (!icao || !wpInput) return;
            retirerPoint(icao, () => {
                const wps = parseWaypointsField(wpInput.value).filter(w => w !== icao);
                wpInput.value = formatWaypointsField(wps);
                wpInput.dispatchEvent(new Event('change'));
            });
        });
    });
}
function _promptRenameWaypoint(icao, currentName) {
    return new Promise(resolve => {
        document.getElementById('wp-rename-modal')?.remove();
        const modal = document.createElement('div');
        modal.id = 'wp-rename-modal';
        modal.className = 'modal-overlay visible';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        const isFr = state.lang === 'fr';
        modal.innerHTML = `
            <div class="modal-content fp-modal-rename">
                <div class="modal-header">
                    <h2 class="fp-modal-title-sm">
                        <i data-lucide="pencil" style="width:16px;height:16px;color:var(--primary);"></i>
                        ${isFr ? 'Renommer le waypoint' : 'Rename waypoint'}
                    </h2>
                    <button class="btn-close-modal" data-cancel aria-label="${isFr ? 'Annuler' : 'Cancel'}"><i data-lucide="x"></i></button>
                </div>
                <div class="modal-body">
                    <label class="fp-field">
                        <span><span class="fp-icao">${escapeHtml(icao)}</span> — ${isFr ? 'nouveau nom' : 'new name'}</span>
                        <input type="text" id="wp-rename-input" maxlength="24" value="${escapeHtml(currentName)}" class="fp-input-rename">
                    </label>
                </div>
                <div class="modal-footer">
                    <button class="btn-secondary" data-cancel>${isFr ? 'Annuler' : 'Cancel'}</button>
                    <button class="btn-primary" data-ok>${isFr ? 'Renommer' : 'Rename'}</button>
                </div>
            </div>`;
        document.body.appendChild(modal);
        if (window.lucide) window.lucide.createIcons({ root: modal });

        const input = modal.querySelector('#wp-rename-input');
        input?.focus();
        input?.select();

        const onKey = (e) => {
            if (e.key === 'Escape') done(null);
            if (e.key === 'Enter') { e.preventDefault(); done(input.value.trim().slice(0, 24) || null); }
        };
        const done = (val) => {
            document.removeEventListener('keydown', onKey);
            modal.remove();
            resolve(val);
        };
        modal.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', () => done(null)));
        modal.querySelector('[data-ok]').addEventListener('click', () => done(input.value.trim().slice(0, 24) || null));
        modal.addEventListener('click', e => { if (e.target === modal) done(null); });
        document.addEventListener('keydown', onKey);
    });
}
