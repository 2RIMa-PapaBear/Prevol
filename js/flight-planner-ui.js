import { state, I18N, escapeHtml, memoGet, defilement } from './core.js';
import { chargerModule } from './bandeaux.js';
import { getAirportByICAO, enrichAirport, baseCouvre, assurerBase } from './terrains.js';
import { parseWaypointsField, formatWaypointsField, registerFreeWpResolver, deplacerPoint, planARafraichir } from './route-outils.js';
import { _wpDisplayName, _getMainFreq, _legMainFreq, _departPlanMs, _hZ, _coordsOf, _legProfile, recalculNuit } from './planificateur-outils.js';
export { printFlightFile } from './navlog-impression.js';
export { _wpDisplayName };
export { parseWaypointsField, formatWaypointsField, registerFreeWpResolver };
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
export async function changerEscale(icao) {
    const demande = [String(icao || '').trim().toUpperCase()];
    if (!baseCouvre(demande)) await assurerBase(demande);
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
import { evaluateLandingAtDestination } from './takeoff-performance.js';
import { showTakeoffWidget } from './takeoff-ui.js';
import { showFrequenciesWidget } from './frequencies-ui.js';
import { showFlightFile } from './flight-file.js';
import { resolveLoads, carburantAuxiliaireL, capaciteAuxiliaireL } from './wb-core.js';
import { makeCollapsible } from './collapsible.js';
import { texteVolsMilitaires } from './vols-militaires-bas.js';
import { computeFlightPlan, computeMultiLegFlightPlan, getDefaultAircraftPerf, leg2Bilan, RESERVES, vfrCruiseLevel, magneticTrackDeg, navLogLegs, routeTitleCodes, escaleCode, basculerEscale, inverserEscales, passagesEscale, minutesJusquAtterrissage } from './flight-planner.js';
// Angle sur trois chiffres (000-359), vide si inconnu.
const _deg3 = v => (Number.isFinite(v) ? String(Math.round(v) % 360).padStart(3, '0') : '');
export function capBranche(r, isFr) {
    if (Number.isFinite(r.cmDeg)) return `${_deg3(r.cmDeg)}°`;
    return Number.isFinite(r.trueCourse) ? `${isFr ? 'Rv' : 'TT'} ${_deg3(r.trueCourse)}°` : '—';
}
import { flightIsNight } from './engine.js';
import { collectVfrMinima } from './vfr-minima.js';
import { renderElevationChart, clearElevationChart, setCloudSection } from './elevation-chart.js';
import { fetchCloudSection } from './cloud-section.js';
import { effectiveLegAltitudes } from './leg-altitudes.js';
import { messagesNuit } from './marge-nuit.js';
import { renderAgglomerationSection } from './agglomerations-ui.js';
import { renderObstacleSection } from './obstacles-route-ui.js';
import { renderParcsSection } from './parcs-nationaux-ui.js';
import { setMapRoutePlan } from './map-route-panel.js';
import { retirerPoint } from './retrait-point.js';
import { fetchAirportByIcao } from './openaip.js';
import { loadFreqSources } from './freq-sia.js';

const LS_PERF_PREFIX = 'ac-perf-';
export function texteDepart(plan, depMs, isFr) {
    const d = new Date(depMs);
    const h = _hZ(depMs);
    const dur = minutesJusquAtterrissage(plan);
    const arr = _hZ(depMs + dur * 60000);
    const jour = d.toLocaleDateString(isFr ? 'fr-FR' : 'en-GB', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
    const poses = (plan.legs ?? []).slice(0, -1).filter((_, i) => plan.legPoses?.[i] && !plan.legTouches?.[i]);
    const min = poses.reduce((s, l) => s + (l.escale?.min ?? 0), 0);
    const escale = min > 0 ? ' ' + I18N[isFr ? 'fr' : 'en'][poses.length > 1 ? 'fpEscales' : 'fpEscale'].replace('{min}', min) : '';
    return (isFr
        ? `Départ le ${jour} à ${h}, arrivée estimée ${arr} : vent en altitude, nuit et nuages calculés pour ces heures.`
        : `Departure on ${jour} at ${h}, estimated arrival ${arr}: winds aloft, night and clouds computed for these times.`) + escale;
}
function _renderDepartHint(body, plan, isFr) {
    const hint = document.createElement('div');
    hint.id = 'fp-depart-hint';
    hint.style.cssText = 'margin:6px 0 10px;font-size:var(--fs-legende);color:var(--text-muted);';
    hint.textContent = texteDepart(plan, _departPlanMs(), isFr);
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
    hint.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:6px 0 10px;padding:8px 10px;border:1px solid var(--c-warn);border-radius:8px;background:rgb(var(--rgb-ambre) / 0.12);font-size:var(--fs-legende);';
    const txt = document.createElement('span');
    txt.style.cssText = 'flex:1 1 220px;color:var(--text-color);';
    txt.textContent = isFr
        ? 'Nuit détectée (départ, arrivée ou réserve dans la nuit aéronautique) — calcul « jour » choisi à la main (réserve 30 min, marge 1000 ft).'
        : 'Night detected (departure, arrival or reserve within aeronautical night) — “day” calculation chosen by hand (30 min reserve, 1000 ft clearance).';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = isFr ? 'Passer en calcul nuit (45 min)' : 'Switch to night (45 min)';
    btn.style.cssText = 'flex:0 0 auto;background:var(--ambre-400);color:#111A2C;border:none;border-radius:6px;padding:6px 10px;font-weight:700;font-size:var(--fs-legende);cursor:pointer;';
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
    alert.style.cssText = 'margin:6px 0 10px;padding:8px 10px;border:1px solid var(--c-bad);border-radius:8px;background:rgb(var(--rgb-rouge) / 0.12);color:var(--text-color);font-size:var(--fs-legende);';
    const nom = escapeHtml(ac.registration || ac.name || '');
    alert.innerHTML = isFr
        ? `<strong>${nom}</strong> est limité au <strong>VFR de jour</strong> par son manuel de vol : ce vol se fait en partie de nuit. Choisissez un autre avion ou un autre horaire.`
        : `<strong>${nom}</strong> is limited to <strong>day VFR</strong> by its flight manual: part of this flight is at night. Choose another aircraft or another time.`;
    const first = body.querySelector('#fp-night-hint') || body.querySelector('.fp-result') || body.firstElementChild;
    body.insertBefore(alert, first);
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

export function afficherProfil(plan, cruiseAlt, fromIcao, toIcao) {
    const waypoints = (plan.isMultiLeg && plan.waypoints)
        ? plan.waypoints.map(w => ({ icao: w.icao, name: _wpDisplayName(w.icao), lat: w.lat, lon: w.lon }))
        : null;
    renderElevationChart('elevation-profile-container', plan.elevationProfile, cruiseAlt, fromIcao, toIcao, waypoints, plan.routeAirspaces, _legProfile(plan), plan.clearanceRegFt, plan.clearanceLegalFt, plan.nuit?.points);
}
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
    if (!baseCouvre(route)) {
        await assurerBase(route);
        if (myToken !== _plannerToken) return;
    }
    const legAltitudesFt = effectiveLegAltitudes(route, cruiseAlt);
    const departMs = _departPlanMs();
    const _compute = (night) => route.length >= 3
        ? computeMultiLegFlightPlan(route, { cruiseAltFt: cruiseAlt, legAltitudesFt, tasKt, fuelBurnLph: burn, isNight: night, isULM: !!perf.isULM, diversionIcao: state.diversionIcao || null, reserveExtraMin: perf.reserveExtraMin ?? 0, unusableFuelL: perf.unusableFuelL ?? 0, climbFpm: perf.climbFpm, climbBurnLph: perf.climbBurnLph, departMs, poses: state.routePoses || [], touches: state.routeTouches || [] })
        : computeFlightPlan(fromIcao, toIcao, { cruiseAltFt: cruiseAlt, legAltitudesFt, tasKt, fuelBurnLph: burn, isNight: night, isULM: !!perf.isULM, diversionIcao: state.diversionIcao || null, reserveExtraMin: perf.reserveExtraMin ?? 0, unusableFuelL: perf.unusableFuelL ?? 0, climbFpm: perf.climbFpm, climbBurnLph: perf.climbBurnLph, departMs });
    let plan = await _compute(isNight);
    if (myToken !== _plannerToken) return;
    const autoNight = !!plan && _nightAtEndpoints(plan, fromIcao, toIcao);
    if (plan && recalculNuit({ choix: _nightChoice, detectee: autoNight, enCours: isNight })) {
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
        afficherProfil(plan, cruiseAlt, fromIcao, toIcao);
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
    const rafraichirPlanAffiche = () => {
        const panel = document.getElementById('flight-planner-panel');
        if (planARafraichir({ from: _lastPlanFrom, to: _lastPlanTo, display: panel?.style.display, recalcul: _recalculating })) {
            showFlightPlanner(_lastPlanFrom, _lastPlanTo);
        }
    };
    document.addEventListener('fleet-changed', () => {
        const id = getActiveAircraftId();
        if (_tasManual && _tasManual.acId !== id) _tasManual = null;
        rafraichirPlanAffiche();
    });
    document.addEventListener('sia-aux-charge', rafraichirPlanAffiche);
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
    const charge = resolveLoads(getActiveAircraftId());
    const capPrincipale = fuelCapacityOf(ac);
    const bilan = leg2Bilan({
        saisie: saved,
        terrain: lat != null && lon != null ? { lat, lon, name: apt?.name } : null,
        dest1: (Array.isArray(plan.waypoints) && plan.waypoints.length) ? plan.waypoints[plan.waypoints.length - 1] : plan.to,
        ac, isNight, tasKt: tas, burnLph: burn,
        fuelL: charge.fuelL + carburantAuxiliaireL(ac?.wb, charge.masses),
        capaciteL: capPrincipale == null ? null : capPrincipale + capaciteAuxiliaireL(ac?.wb),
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
    plafond_inconnu: { fr: 'Plafond inconnu : minima non vérifiables', en: 'Ceiling unknown: minima cannot be checked' },
    visi_inconnue: { fr: 'Visibilité inconnue : minima non vérifiables', en: 'Visibility unknown: minima cannot be checked' },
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
    const plafond = r.ceilingFt == null ? t('inconnu', 'unknown') : r.ceilingFt >= 99999 ? t('illimité', 'unlimited') : `${r.ceilingFt} ft`;
    const visi = r.visiM == null ? t('visibilité inconnue', 'visibility unknown') : r.visiM >= 10000 ? '≥ 10 km' : `${Math.round(r.visiM)} m`;
    const meteo = (r.visiM != null || r.ceilingFt != null)
        ? `${r.source} : ${visi} · ${t('plafond', 'ceiling')} ${plafond}`
        : '';
    const manque = r.visiM != null && r.ceilingFt == null ? 'plafond_inconnu' : r.visiM == null && r.ceilingFt != null ? 'visi_inconnue' : 'unknown';
    const cle = r.verdict.key === 'unknown' ? manque : r.verdict.key;
    const msg = _MINIMA_MSG[cle] || _MINIMA_MSG.unknown;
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

export function htmlResultatNav(plan, isFr, isNight, alt, tas, burn) {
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
    const declination = plan.declination ?? firstLeg.declination ?? null;
    const declDe = (lg) => (lg.declination !== undefined ? lg.declination : declination);
    const rmDeg = magneticTrackDeg(trueCourse, declDe(firstLeg));
    const cruiseAltFt = plan.cruiseAltFt;
    const groundSpeed = isMulti ? firstLeg.groundSpeed : plan.groundSpeed;
        const gsFallback = !!(isMulti ? firstLeg.gsFallback : plan.gsFallback);
    const legTimeMin = isMulti ? plan.totalTimeMin : plan.legTimeMin;
    const fuel = plan.fuel;

    const clearColor = cl?.level === 'danger' ? 'var(--c-bad)' : (cl?.level === 'caution' ? 'var(--c-warn)' : 'var(--c-ok)');
    const titreRelief = isFr ? 'Relief sous la route' : 'Terrain clearance';
    const messagesJour = !cl || cl.level === 'ok' ? [] : [{
        niveau: cl.level,
        texte: cl.level === 'danger'
            ? (cl.belowTerrain
                ? (isFr ? 'Altitude de croisière SOUS le relief — augmentez l\'altitude' : 'Cruise altitude BELOW terrain — climb higher')
                : (isFr
                    ? `Sous la hauteur minimale réglementaire (${plan.clearanceLegalFt ?? 500} ft au-dessus du sol ou de l’obstacle, SERA.5005 f) 2)) — augmentez l'altitude`
                    : `Below the regulatory minimum height (${plan.clearanceLegalFt ?? 500} ft above ground or obstacle, SERA.5005 f) 2)) — climb higher`))
            : (isFr
                ? `Marge de franchissement réduite (< ${plan.clearanceRegFt ?? 1000} ft conseillés)`
                : `Reduced terrain clearance (< ${plan.clearanceRegFt ?? 1000} ft advised)`),
    }];
    const ligneAlerte = (niveau, texte) => `
                    <div style="margin-top:6px; padding:6px 10px; background:rgb(var(--rgb-${niveau === 'danger' ? 'rouge' : 'ambre'}) / 0.1); border-radius:6px; font-size:var(--fs-legende); color:var(--c-${niveau === 'danger' ? 'bad' : 'warn'});">
                        <i data-lucide="${niveau === 'danger' ? 'alert-octagon' : 'alert-triangle'}" style="width:14px;height:14px;vertical-align:middle;"></i>
                        ${texte}
                    </div>`;
    const messagesRelief = (plan.nuit ? messagesNuit(plan, I18N[isFr ? 'fr' : 'en'], isFr, code => escapeHtml(_wpDisplayName(code))) : messagesJour)
        .map(({ niveau, texte }) => niveau === 'info' ? `
                    <div class="fp-note">
                        <i data-lucide="info" style="width:14px;height:14px;vertical-align:middle;"></i>
                        ${texte}
                    </div>` : ligneAlerte(niveau, texte)).join('');
    const ta = plan.transitionAlt || { taFt: 5000, icao: null };
    // Niveau semi-circulaire branche par branche, sur la route magnétique de chacune (SERA.5005 g) :
    // un aller-retour ou un triangle n'a pas le même niveau conforme sur toutes ses branches.
    const legLevels = isMulti
        ? (plan.legs || []).map(lg => ({
            lg,
            inconnue: declDe(lg) == null,
            lv: vfrCruiseLevel(lg.cruiseAltFt ?? cruiseAltFt, magneticTrackDeg(lg.trueCourse, declDe(lg)),
                plan.elevationProfile?.minFt, ta.taFt),
        }))
        : [];
    const level = isMulti
        ? (legLevels.find(x => x.lv)?.lv ?? null)
        : vfrCruiseLevel(cruiseAltFt, magneticTrackDeg(plan.trueCourse, declination), plan.elevationProfile?.minFt, ta.taFt);
    const levelsParBranche = new Set(legLevels.filter(x => x.lv).map(x => x.lv.label)).size > 1
        || (legLevels.some(x => x.lv) && legLevels.some(x => x.inconnue));
    const levelsListe = levelsParBranche
        ? legLevels.filter(x => x.lv || x.inconnue).map(({ lg, lv }) =>
            `${escapeHtml(_wpDisplayName(lg.from?.icao || ''))} → ${escapeHtml(_wpDisplayName(lg.to?.icao || ''))} ${lv ? `(${lv.band}°) <b>${lv.label}</b>` : '—'}`).join(' ; ')
        : '';
    const taFr = `${ta.taFt.toLocaleString('fr-FR')} ft${ta.icao ? `, ${ta.icao}` : ''}`;
    const taEn = `${ta.taFt.toLocaleString('en-US')} ft${ta.icao ? `, ${ta.icao}` : ''}`;

    const impossibleTxt = impossibleLegsLabel(plan, isFr);
    return `
        <div class="fp-route-line">${escapeHtml(routeTitleCodes(plan).map(_wpDisplayName).join(' → ') || `${from} → ${to}`)}</div>
        ${_renderInputs(from, to, fromName, toName, alt, tas, burn, isNight, isFr)}
        ${impossibleTxt ? `<div class="fp-fuel-short fp-mt10" role="alert"><i data-lucide="wind" style="width:16px;height:16px;flex-shrink:0;"></i><span>${escapeHtml(impossibleTxt)}</span></div>` : ''}
        ${plan.espacesAeriensIncomplets ? `<div class="fp-fuel-short fp-mt10" role="alert"><i data-lucide="alert-triangle" style="width:16px;height:16px;flex-shrink:0;"></i><span>${escapeHtml(I18N[isFr ? 'fr' : 'en'].fpEspacesIncomplets)}</span></div>` : ''}
        ${(plan.perfDefauts?.tas || plan.perfDefauts?.burn) ? `<div class="fp-fuel-short fp-mt10" role="alert"><i data-lucide="alert-triangle" style="width:16px;height:16px;flex-shrink:0;"></i><span>${escapeHtml(isFr
            ? `Fiche avion incomplète : ${[plan.perfDefauts.tas ? 'vitesse 110 kt' : '', plan.perfDefauts.burn ? 'consommation 35 L/h' : ''].filter(Boolean).join(' et ')} par défaut — renseignez les valeurs du manuel de vol`
            : `Incomplete aircraft profile: default ${[plan.perfDefauts.tas ? 'speed 110 kt' : '', plan.perfDefauts.burn ? 'fuel flow 35 L/h' : ''].filter(Boolean).join(' and ')} — enter the flight manual values`)}</span></div>` : ''}
        ${plan.ventIndisponible ? `<div class="fp-fuel-short fp-mt10" role="alert"><i data-lucide="wind" style="width:16px;height:16px;flex-shrink:0;"></i><span>${escapeHtml(I18N[isFr ? 'fr' : 'en'].fpVentIndisponible)}</span></div>` : ''}
        ${plan.declinaisonInconnue ? `<div class="fp-fuel-short fp-mt10" role="alert"><i data-lucide="compass" style="width:16px;height:16px;flex-shrink:0;"></i><span>${escapeHtml(I18N[isFr ? 'fr' : 'en'].fpDeclinaisonInconnue)}</span></div>` : ''}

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
                <div class="fp-value fp-value-cap">${magHeading == null ? '—' : `${String(magHeading).padStart(3, '0')}°`}</div>
                <div class="fp-muted">${isFr ? 'route magn. (Rm)' : 'magn. track (MT)'} ${rmDeg == null ? '—' : `${_deg3(rmDeg)}°`}</div>
            </div>
            <div class="fp-cell">
                <div class="fp-label">${isFr ? 'Déclinaison' : 'Declination'}</div>
                <div class="fp-value">${declination == null ? '—' : `${declination > 0 ? '+' : ''}${declination}°`}</div>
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
                    ${plan.isMultiLeg ? '' : `<div class="fp-sub">${Math.round(fuel.diversion.distNm)} NM · ${capBranche({ cmDeg: fuel.diversion.magHeading, trueCourse: fuel.diversion.trueCourse }, isFr)}${fuel.diversion.timeMin != null ? ` · ${fmtTime(fuel.diversion.timeMin)}` : ''}</div>`}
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
            ${fuel.diversion?.obstaclesInconnus ? ligneAlerte('caution', escapeHtml(I18N[isFr ? 'fr' : 'en'][Number.isFinite(fuel.diversion.terrainMaxFt) ? 'degObstaclesInconnus' : 'degReliefInconnu'].replace('{icao}', fuel.diversion.icao))) : ''}
        </div>

        <div id="fp-leg2-block">${_leg2InnerHtml(plan, isFr, isNight, tas, burn)}</div>

        <div id="fp-minima-block">${_minimaSectionInner(plan, isFr)}</div>

        ${cl ? `
            <div class="fp-section fp-bloc">
                <div class="fp-section-title">${titreRelief}</div>
                <div class="fp-grid fp-grid-3 fp-mt6">
                    <div class="fp-cell">
                        <div class="fp-label">${isFr ? 'Altitude max sol' : 'Max terrain'}</div>
                        <div class="fp-value">${plan.elevationProfile.maxFt} ft</div>
                    </div>
                    <div class="fp-cell" title="${isFr
                        ? 'Marge la plus faible entre la croisière et le relief/obstacle dominant (± 0,5 NM ; la nuit, aussi dans un rayon de 8 km). Le jour : rouge sous 500 ft, hauteur minimale réglementaire au-dessus du sol, de l’eau ou de l’obstacle (SERA.5005 f) 2)) ; orange sous 1000 ft, marge conseillée (1000 ft exigés au-dessus des agglomérations, SERA.5005 f) 1)). La NUIT, hors itinéraire publié : rouge sous 1 500 ft au-dessus du relief et des obstacles sous la route et, hors des abords du départ et des terrains où vous vous posez (12 km, ou la limite de la CTR si elle est plus proche ; orange si cette CTR n’est pas active en permanence), sous 1 500 ft (2 000 ft en zone montagneuse) au-dessus du point le plus haut à 8 km (FRA.5005 c) 5))'
                        : 'Thinnest margin between cruise and the dominant terrain/obstacle (±0.5 NM; at night, also within 8 km). By day: red below 500 ft, the regulatory minimum height above ground, water or obstacle (SERA.5005 f) 2)); amber below 1,000 ft, advised margin (1,000 ft required over congested areas, SERA.5005 f) 1)). At NIGHT, off published routes: red below 1,500 ft above terrain and obstacles along the route and, beyond the vicinity of departure and of the airfields where you land (12 km, or the CTR boundary if it is closer; amber if that CTR is not permanently active), below 1,500 ft (2,000 ft over mountainous areas) above the highest point within 8 km (FRA.5005 c) 5))'}">
                        <div class="fp-label">${isFr ? 'Marge mini' : 'Min clearance'}${cl.rayonKm ? ` (${cl.rayonKm} km)` : ''}</div>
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
                ${messagesRelief}
                ${plan.volsMilitaires ? `
                    <div class="fp-note fp-vols-mil">
                        <i data-lucide="plane" style="width:14px;height:14px;vertical-align:middle;"></i>
                        ${escapeHtml(texteVolsMilitaires(plan, isFr))}
                    </div>
                ` : ''}
            </div>
        ` : plan.nuit?.illisible ? `
            <div class="fp-section fp-bloc">
                <div class="fp-section-title">${titreRelief}</div>
                ${messagesRelief}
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
                                <td data-label="${isFr ? 'Cap' : 'Hdg'}">${capBranche(r, isFr)}</td>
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
                                <td data-label="${isFr ? 'Cap' : 'Hdg'}">${capBranche(dv, isFr)}</td>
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
}
function _renderResult(container, plan, isFr, isNight, alt, tas, burn) {
    const isMulti = Array.isArray(plan.legs) && plan.legs.length > 0;
    const from = isMulti ? (plan.waypoints?.[0]?.icao || '') : (plan.from?.icao || '');
    const to = isMulti ? (plan.waypoints?.[plan.waypoints.length - 1]?.icao || '') : (plan.to?.icao || '');
    state._lastNavPlan = { plan, tas, alt, burn, isNight, isFr };
    window.dispatchEvent(new CustomEvent('navplan-changed'));
    container.innerHTML = htmlResultatNav(plan, isFr, isNight, alt, tas, burn);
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
    // Plan de vol obligatoire, frontière ou nuit (SERA.4001 b) 5) et 6)).
    chargerModule('./frontieres-ui.js').then(m => m.afficherAlertePlanificateur(container, plan)).catch(() => {});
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
                return `<div class="fp-wp-row" draggable="true" data-index="${i}">
                    <span class="fp-wp-grip" aria-hidden="true" title="${isFr ? 'Glisser pour changer l’ordre' : 'Drag to reorder'}"><i data-lucide="grip-vertical" style="width:14px;height:14px;"></i></span>
                    <span class="fp-wp-num">${i + 1}.</span>
                    <span class="fp-wp-code">${escapeHtml(display)}</span>
                    ${!renamable || display !== name ? `<span class="fp-wp-name">${escapeHtml(name)}</span>` : ''}
                    ${renamable ? `<button class="fp-wp-rename" data-icao="${escapeHtml(code)}" title="${isFr ? 'Renommer ce repère' : 'Rename this waypoint'}"><i data-lucide="pencil" style="width:14px;height:14px;"></i></button>` : ''}
                    <button type="button" class="fp-wp-move" data-index="${i}" data-vers="${i - 1}" ${i === 0 ? 'disabled' : ''} title="${isFr ? 'Monter ce point (passé plus tôt)' : 'Move this point up (flown earlier)'}" aria-label="${isFr ? `Monter ${escapeHtml(code)}` : `Move ${escapeHtml(code)} up`}"><i data-lucide="chevron-up" style="width:14px;height:14px;"></i></button>
                    <button type="button" class="fp-wp-move" data-index="${i}" data-vers="${i + 1}" ${i === wps.length - 1 ? 'disabled' : ''} title="${isFr ? 'Descendre ce point (passé plus tard)' : 'Move this point down (flown later)'}" aria-label="${isFr ? `Descendre ${escapeHtml(code)}` : `Move ${escapeHtml(code)} down`}"><i data-lucide="chevron-down" style="width:14px;height:14px;"></i></button>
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
                ? 'Altitude de croisière en ft QNH. À plus de 3 000 ft au-dessus du sol (ASFC), niveaux semi-circulaires (SERA.5005 g)) ; en dessous, altitude libre : impairs + 500 vers l’est (000-179°), pairs + 500 vers l’ouest (180-359°). Sous l’altitude de transition (5 000 ft par défaut en France, AIP ENR 1.7) en altitude QNH (3 500 ft, 4 500 ft), au-dessus en niveau de vol calé 1013 (FL055, FL065…). La nuit, la marge de survol exigée passe à 1 500 ft, 2 000 ft en zone montagneuse (FRA.5005 c) 5)).'
                : 'Cruise altitude in ft QNH. More than 3,000 ft above ground (ASFC), semi-circular levels (SERA.5005 g)); below that, any altitude: odd + 500 eastbound (000-179°), even + 500 westbound (180-359°). Below the transition altitude (5,000 ft by default in France, AIP ENR 1.7) fly an altitude on QNH (3,500 ft, 4,500 ft); above it a flight level on 1013 (FL055, FL065…). At night, the required terrain clearance rises to 1,500 ft, 2,000 ft over mountainous areas (FRA.5005 c) 5)).'}\">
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
    const deplacer = (de, vers) => {
        const wpInput = container.querySelector('#fp-waypoints');
        if (!wpInput) return;
        const wps = parseWaypointsField(wpInput.value);
        const nouveaux = deplacerPoint(wps, de, vers);
        if (formatWaypointsField(nouveaux) === formatWaypointsField(wps)) return;
        wpInput.value = formatWaypointsField(nouveaux);
        wpInput.dispatchEvent(new Event('change'));
    };
    container.querySelectorAll('.fp-wp-move').forEach(btn => {
        btn.addEventListener('click', () => deplacer(Number(btn.dataset.index), Number(btn.dataset.vers)));
    });
    let _glisse = null;
    container.querySelectorAll('#fp-waypoint-list .fp-wp-row').forEach(row => {
        row.addEventListener('dragstart', (e) => {
            _glisse = Number(row.dataset.index);
            row.classList.add('fp-wp-dragging');
            if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(_glisse)); }
        });
        row.addEventListener('dragend', () => {
            _glisse = null;
            container.querySelectorAll('.fp-wp-row').forEach(r => r.classList.remove('fp-wp-dragging', 'fp-wp-dropzone'));
        });
        row.addEventListener('dragover', (e) => {
            if (_glisse === null) return;
            e.preventDefault();
            row.classList.add('fp-wp-dropzone');
        });
        row.addEventListener('dragleave', () => row.classList.remove('fp-wp-dropzone'));
        row.addEventListener('drop', (e) => {
            if (_glisse === null) return;
            e.preventDefault();
            const de = _glisse;
            _glisse = null;
            deplacer(de, Number(row.dataset.index));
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
