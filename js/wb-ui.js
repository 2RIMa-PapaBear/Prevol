import { state, escapeHtml, signalerModuleIndisponible } from './core.js';
import { makeCollapsible } from './collapsible.js';
import { getFlightMode } from './flight-mode.js';
import { getActiveAircraft, getFleet, setActiveAircraft, fuelCapacityOf } from './aircraft-fleet.js';
import { computeLocalFuelDevis, localFlightIsNight } from './flight-planner.js';
import {
    computeWb, maxTakeoffMassKg, resolveLoads, writeWbLoads, mountWbChart, stopBurnsL,
    armFromMm, massFromKg, massToKg, armDecimals,
} from './wb-core.js';

let _chartDispose = null;
function _requiredFuel() {
    if (getFlightMode() === 'nav') {
        const f = state._lastNavPlan?.plan?.fuel;
        return (f && f.totalL > 0) ? f : null;
    }
    const min = parseInt(document.getElementById('wb-local-min')?.value, 10);
    if (!Number.isFinite(min) || min <= 0) return null;
    return computeLocalFuelDevis(min, getActiveAircraft(), localFlightIsNight(state.requestedIcao, min));
}
const _m = (kg, u) => Math.round(massFromKg(kg, u));
const _a = (mm, u) => String(+(armFromMm(mm, u).toFixed(armDecimals(u))));
const _num = (v) => parseFloat(String(v ?? '').replace(',', '.'));
export function refreshWbWidget(icao = state.requestedIcao) {
    const container = document.getElementById('wb-widget');
    if (!container) return;

    if (!icao) {
        container.style.display = 'none';
        return;
    }
    const ac = getActiveAircraft();
    if (!ac?.wb) {
        container.style.display = 'none';
        return;
    }

    const isFr = state.lang === 'fr';
    const body = makeCollapsible(container, isFr ? 'Centrage' : 'Weight & balance', 'weight');
    const header = container.querySelector('.collapsible-header');
    if (header && !header.querySelector('#wb-fleet-btn')) {
        const lblManage = isFr ? 'Gérer la flotte' : 'Manage fleet';
        const fleetBtn = document.createElement('button');
        fleetBtn.id = 'wb-fleet-btn';
        fleetBtn.className = 'fleet-open-btn';
        fleetBtn.title = lblManage;
        fleetBtn.style.cssText = 'background:none; border:1px solid var(--border-color); color:var(--text-muted); border-radius:6px; padding:3px 8px; font-size:var(--fs-legende); cursor:pointer; display:flex; align-items:center; gap:4px; margin-left:auto; margin-right:8px;';
        fleetBtn.innerHTML = `<i data-lucide="plane" style="width:14px;height:14px;"></i> ${isFr ? 'Flotte' : 'Fleet'}`;
        fleetBtn.addEventListener('click', (e) => e.stopPropagation());
        fleetBtn.addEventListener('click', () => {
            import('./fleet-ui.js').then(({ openFleetManager }) => openFleetManager(() => { refreshWbWidget(icao); })).catch(signalerModuleIndisponible);
        });
        header.appendChild(fleetBtn);
        if (window.lucide) window.lucide.createIcons({ root: header });
    }

    _render(body, ac, isFr);
    container.style.display = 'block';
}
function _render(body, ac, isFr) {
    const wb = ac.wb;
    const u = wb.units;
    const plan = state._lastNavPlan?.plan;
    const loads = resolveLoads(ac.id, plan);
    const isNav = getFlightMode() === 'nav';
    const usable = (s) => s.armMm != null && isFinite(s.armMm);
    const stations = wb.stations.filter(s => !s.fuel && usable(s));
    const fuelSt = wb.stations.find(s => s.fuel && usable(s));
    const stCell = (s) => `
        <label class="wb-load">
            <span class="wb-load-lab"><span class="lab">${escapeHtml(s.name)}</span>${s.maxKg ? ` <span class="val">Max ${_m(s.maxKg, u.mass)}</span>` : ''}</span>
            <input type="number" step="any" min="0" name="wb-load" aria-label="${isFr ? `Masse ${escapeHtml(s.name)}` : `${escapeHtml(s.name)} mass`}" class="wb-load-in" data-key="st:${escapeHtml(s.name)}"${s.maxKg ? ` max="${Math.floor(massFromKg(s.maxKg, u.mass) * 10) / 10}"` : ''} data-max="${s.maxKg || ''}" value="${loads.masses[s.name] ?? ''}" placeholder="0">
            <input type="range" name="wb-load-range" aria-label="${isFr ? `Réglage de la masse ${escapeHtml(s.name)}` : `${escapeHtml(s.name)} mass slider`}" class="wb-load-range" data-key="st:${escapeHtml(s.name)}" min="0" max="${s.maxKg ? Math.max(1, Math.round(massFromKg(s.maxKg, u.mass))) : 150}" step="1" value="${Math.round(massFromKg(loads.masses[s.name] || 0, u.mass))}">
        </label>`;
    const unusableL = (ac.unusableFuelL > 0) ? ac.unusableFuelL : 0;
    // Quantité embarquée inutilisable comprise : plafond = capacité totale du réservoir.
    const fuelMaxL = fuelCapacityOf(ac);
    const fuelCell = fuelSt ? `
        <label class="wb-load wb-load-fuel" title="${isFr
            ? 'Quantité embarquée au décollage, carburant inutilisable compris (plafond : capacité totale du réservoir).'
            : 'Fuel on board at takeoff, unusable fuel included (limit: total tank capacity).'}">
            <span class="wb-load-lab"><span class="lab">${isFr ? 'Carburant embarqué (L)' : 'Fuel on board (L)'}</span>${fuelMaxL ? ` <span class="val">Max ${fuelMaxL}</span>` : ''}</span>
            <input type="number" step="any" min="0"${fuelMaxL ? ` max="${fuelMaxL}"` : ''} id="wb-fuel-l" data-key="fuel" data-max="${fuelMaxL || ''}" value="${loads.fuelL || ''}" placeholder="0">
            <input type="range" name="wb-load-range" aria-label="${isFr ? 'Réglage du carburant embarqué' : 'Fuel on board slider'}" class="wb-load-range" data-key="fuel" min="0" max="${fuelMaxL ? Math.max(1, Math.round(fuelMaxL)) : 200}" step="1" value="${Math.round(loads.fuelL || 0)}">
        </label>` : '';
    const burnHidden = (fuelSt && isNav)
        ? `<input type="hidden" id="wb-burn-l" data-key="burn" value="${loads.burnL || ''}">`
        : '';
    let savedMin = '';
    try { savedMin = String(parseInt(localStorage.getItem('wb-local-min'), 10) || ''); } catch {   }
    const durationGroup = (fuelSt && !isNav) ? `
        <div class="wb-duration-group" title="${isFr ? 'Carburant requis = durée de vol prévue + roulage 10 min (départ et arrivée) + réserve finale légale 30 min, 15 min en ULM (vol local de jour en vue du terrain) + réserve perso et carburant inutilisable de l\u2019avion (fenêtre Flotte).' : 'Required fuel = planned duration + 10 min taxi (out and in) + final legal reserve 30 min, 15 min for microlights (day local flight in sight of the field) + the aircraft\u2019s personal reserve and unusable fuel (Fleet window).'}">
            <div class="wb-duration-head">
                <span class="lab">${isFr ? 'Durée de vol prévue (min)' : 'Planned flight duration (min)'}</span>
                <div class="wb-duration-ctl">
                    <button type="button" class="wb-step-btn" data-step="-5" aria-label="${isFr ? 'Moins 5 minutes' : 'Minus 5 minutes'}" title="${isFr ? 'Moins 5 minutes' : 'Minus 5 minutes'}"><i data-lucide="minus"></i></button>
                    <div class="wb-duration-field">
                        <input type="number" step="5" min="0" max="600" id="wb-local-min" value="${savedMin}" placeholder="0">
                        <span class="wb-unit">Min</span>
                    </div>
                    <button type="button" class="wb-step-btn" data-step="5" aria-label="${isFr ? 'Plus 5 minutes' : 'Plus 5 minutes'}" title="${isFr ? 'Plus 5 minutes' : 'Plus 5 minutes'}"><i data-lucide="plus"></i></button>
                </div>
            </div>
            <div class="wb-fuel-grid" id="wb-local-devis"></div>
        </div>` : '';
    const devisNav = (fuelSt && isNav) ? `
        <div class="wb-duration-group" title="${isFr ? 'Carburant requis du plan de vol : trajet + dégagement éventuel + roulage et intégration + réserve finale + inutilisable du manuel de vol (fenêtre Flotte).' : 'Required fuel from the flight plan: trip + alternate if any + taxi and integration + final reserve + unusable fuel from the POH (Fleet window).'}">
            <div class="wb-fuel-grid" id="wb-local-devis"></div>
        </div>` : '';
    const line1 = stations.slice(0, 4);
    const rest = stations.slice(4);
    const fuelUp = !!fuelCell && line1.length >= 1 && line1.length <= 3;

    body.innerHTML = `
        <div class="wb-ac-line">
            <select id="wb-aircraft-select" class="wb-ac-reg wb-ac-select" title="${isFr ? 'Changer d’avion' : 'Change aircraft'}" aria-label="${isFr ? 'Avion actif' : 'Active aircraft'}">
                ${getFleet().map(a => `<option value="${escapeHtml(a.id)}"${a.id === ac.id ? ' selected' : ''}>${escapeHtml(a.registration || a.name)}${a.type ? ' · ' + escapeHtml(a.type) : ''}</option>`).join('')}
            </select>
            <span class="wb-units">${u.mass} / ${u.arm}</span>
        </div>
        <div class="fleet-wb-sub">${isFr ? `CHARGEMENT DU JOUR (${u.mass.toUpperCase()})` : `TODAY'S LOADING (${u.mass.toUpperCase()})`}</div>
        ${line1.length ? `<div class="wb-load-grid">${line1.map(stCell).join('')}${fuelUp ? fuelCell : ''}</div>` : ''}
        ${(rest.length || (!fuelUp && fuelCell)) ? `<div class="wb-load-grid">${rest.map(stCell).join('')}${fuelUp ? '' : fuelCell}</div>` : ''}
        ${burnHidden}
        ${durationGroup}${devisNav}
        <div class="wb-chart-host"></div>
        <div class="wb-results">
            <div class="wb-res"><span class="wb-dot wb-dot-to"></span><span class="wb-res-val" id="wb-res-to"></span></div>
            ${isNav ? `<div id="wb-res-stops" style="display:none;"></div>` : ''}
            ${isNav ? `<div class="wb-res"><span class="wb-dot wb-dot-ar"></span><span class="wb-res-val" id="wb-res-ar"></span></div>` : ''}
            <div class="wb-res"><span class="wb-dot wb-dot-zf"></span><span class="wb-res-val" id="wb-res-zf"></span></div>
        </div>
        <div class="wb-clamp-note" id="wb-clamp-note" role="status" hidden></div>
        <div class="wb-verdict" id="wb-verdict"></div>
        <div class="wb-note">
            <i data-lucide="info" style="width:14px;height:14px;vertical-align:middle;"></i>
            ${isFr
                ? (isNav
                    ? 'Carburant embarqué pré-rempli du plan de nav (modifiable) ; essence consommée = trajet du plan de vol (non modifiable). Point Arrivée = carburant embarqué − essence consommée. Enveloppe, postes et masse à vide : fenêtre Flotte.'
                    : 'Durée prévue → devis carburant = durée estimée + roulage 10 min + réserve finale légale 30 min (15 min en ULM) + réserve perso + inutilisable du manuel de vol (fenêtre Flotte) ; le champ embarqué passe en rouge s\u2019il est insuffisant. Enveloppe, postes et masse à vide : fenêtre Flotte.')
                : (isNav
                    ? 'Fuel on board pre-filled from the nav plan (editable); fuel burned = flight plan trip (read-only). Landing point = fuel on board − fuel burned. Envelope, stations and empty weight: Fleet window.'
                    : 'Planned duration → required fuel (duration + taxi + reserve + unusable fuel from the POH); the fuel field turns red when short. Envelope, stations and empty weight: Fleet window.')}
        </div>
    `;
    if (window.lucide) window.lucide.createIcons({ root: body });

    // Avion actif : setActiveAircraft prévient l'appli (« fleet-changed »), qui redessine centrage et performances.
    body.querySelector('#wb-aircraft-select')?.addEventListener('change', (e) => setActiveAircraft(e.target.value));

    body.querySelectorAll('.wb-load-in, #wb-fuel-l').forEach(input => {
        input.addEventListener('input', () => _recalc(body, ac, isFr, input));
    });
    const durEl = body.querySelector('#wb-local-min');
    durEl?.addEventListener('input', () => {
        try { localStorage.setItem('wb-local-min', String(durEl.value || '')); } catch {   }
        _recalc(body, ac, isFr);
    });
    body.querySelectorAll('.wb-step-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (!durEl) return;
            const step = parseInt(btn.dataset.step, 10) || 5;
            const v = Math.min(600, Math.max(0, Math.round(((parseInt(durEl.value, 10) || 0) + step) / 5) * 5));
            durEl.value = String(v);
            durEl.dispatchEvent(new Event('input', { bubbles: true }));
        });
    });
    const unitEl = body.querySelector('.wb-duration-field .wb-unit');
    if (unitEl && durEl) {
        const mirror = document.createElement('span');
        mirror.className = 'wb-unit-mirror';
        unitEl.parentNode.appendChild(mirror);
        const placeUnit = () => {
            mirror.textContent = durEl.value || durEl.placeholder || '';
            unitEl.style.left = `calc(50% + ${mirror.offsetWidth / 2 + 7}px)`;
        };
        durEl.addEventListener('input', placeUnit);
        placeUnit();
        if (document.fonts?.ready) document.fonts.ready.then(placeUnit).catch(() => { });
        if (window.ResizeObserver) new ResizeObserver(placeUnit).observe(durEl);
    }
    body.querySelectorAll('input[type="range"].wb-load-range').forEach(rng => {
        rng.addEventListener('input', () => {
            const num = body.querySelector(`input[type="number"][data-key="${CSS.escape(rng.dataset.key)}"]`);
            if (num) {
                num.value = rng.value;
                num.dispatchEvent(new Event('input', { bubbles: true }));
            }
            _recalc(body, ac, isFr, num);
        });
    });

    _recalc(body, ac, isFr);
    const req = _requiredFuel();
    if (req) {
        const fl2 = _num(body.querySelector('#wb-fuel-l')?.value);
        const under = !(isFinite(fl2) && fl2 + 0.05 >= req.totalL);
        if (under) {
            const plan = state._lastNavPlan?.plan;
            const route = (plan?.from?.icao && plan?.to?.icao) ? ` (${plan.from.icao} → ${plan.to.icao})` : '';
            const partsFr = [req.local ? `vol estimé ${req.tripFuelL} L (${req.tripMin} min)` : `trajet ${req.tripFuelL} L`];
            const partsEn = [req.local ? `estimated flight ${req.tripFuelL} L (${req.tripMin} min)` : `trip ${req.tripFuelL} L`];
            if (req.diversionL) {
                partsFr.push(`dégagement ${req.diversionL} L`);
                partsEn.push(`alternate ${req.diversionL} L`);
            }
            partsFr.push(`réserve ${req.reserveL} L${req.local
                ? (req.reserveExtraMin > 0 ? ` (${req.reserveBaseMin} + ${req.reserveExtraMin} perso)` : ` (${req.reserveBaseMin} min)`)
                : (req.reserveMin ? ` (${req.reserveMin} min)` : '')}`);
            partsEn.push(`reserve ${req.reserveL} L${req.local
                ? (req.reserveExtraMin > 0 ? ` (${req.reserveBaseMin} + ${req.reserveExtraMin} personal)` : ` (${req.reserveBaseMin} min)`)
                : (req.reserveMin ? ` (${req.reserveMin} min)` : '')}`);
            if (req.unusableL > 0) {
                partsFr.push(`inutilisable ${req.unusableL} L`);
                partsEn.push(`unusable ${req.unusableL} L`);
            }
            _showFuelShort(body, isFr
                ? `Carburant insuffisant${route} — embarqué ${isFinite(fl2) ? fl2 : 0} L, requis ${req.totalL} L (${partsFr.join(' + ')}).`
                : `Insufficient fuel${route} — on board ${isFinite(fl2) ? fl2 : 0} L, required ${req.totalL} L (${partsEn.join(' + ')}).`, isFr);
        }
    }
}
function _showFuelShort(body, text, isFr) {
    body.querySelector('#wb-fuel-short')?.remove();
    const box = document.createElement('div');
    box.id = 'wb-fuel-short';
    box.className = 'fp-fuel-short';
    box.setAttribute('role', 'alert');
    box.innerHTML = `<i data-lucide="fuel" style="width:16px;height:16px;flex-shrink:0;"></i><span></span><button type="button" class="btn-secondary fp-fuel-goto">${isFr ? 'Aller au carburant' : 'Go to fuel'}</button>`;
    box.querySelector('span').textContent = text;
    box.querySelector('button').addEventListener('click', () => {
        const el = body.querySelector('#wb-fuel-l');
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el?.focus({ preventScroll: true });
        el?.select?.();
    });
    body.prepend(box);
    if (window.lucide) window.lucide.createIcons({ root: box });
}
function _flashClamped(input) {
    input.classList.remove('wb-fuel-clamped');
    void input.offsetWidth;
    input.classList.add('wb-fuel-clamped');
    setTimeout(() => input.classList.remove('wb-fuel-clamped'), 900);
}
// La saisie qui ferait dépasser la masse maxi (MTOW, ou haut de l'enveloppe si la fiche n'a pas de MTOW)
// est ramenée à ce qu'il reste de masse disponible.
function _noteClamp(body, text) {
    const el = body.querySelector('#wb-clamp-note');
    if (!el) return;
    el.textContent = text || '';
    el.hidden = !text;
}
function _clampToMtow(body, wb, loads, edited, u, isFr) {
    const maxKg = maxTakeoffMassKg(wb);
    if (!maxKg || !edited) return;
    const excessKg = computeWb(wb, loads).takeoff.massKg - maxKg;
    if (!(excessKg > 1e-6)) return;
    const key = edited.dataset.key || '';
    let label, shown;
    if (key === 'fuel') {
        const density = wb.fuelDensity > 0 ? wb.fuelDensity : 0.72;
        loads.fuelL = Math.max(0, Math.floor((loads.fuelL - excessKg / density) * 10) / 10);
        edited.value = String(loads.fuelL);
        label = isFr ? 'Carburant' : 'Fuel';
        shown = `${loads.fuelL} L`;
    } else if (key.startsWith('st:')) {
        const name = key.slice(3);
        const kg = Math.max(0, (loads.masses[name] || 0) - excessKg);
        const v = Math.floor(massFromKg(kg, u.mass) * 10) / 10;
        loads.masses[name] = massToKg(v, u.mass);
        edited.value = String(v);
        label = name;
        shown = `${v} ${u.mass}`;
    } else return;
    _flashClamped(edited);
    const maxTxt = `${_m(maxKg, u.mass)} ${u.mass}`;
    _noteClamp(body, isFr
        ? `${label} ramené à ${shown} : masse maximale de ${maxTxt} atteinte.`
        : `${label} reduced to ${shown}: maximum mass of ${maxTxt} reached.`);
}
function _recalc(body, ac, isFr, edited = null) {
    const wb = ac.wb;
    const u = wb.units;
    const isNav = getFlightMode() === 'nav';
    const loads = { masses: {}, fuelL: 0, burnL: 0 };
    if (edited) _noteClamp(body, '');
    body.querySelectorAll('.wb-load-in').forEach(inp => {
        const name = (inp.dataset.key || '').startsWith('st:') ? inp.dataset.key.slice(3) : null;
        if (!name) return;
        let v = _num(inp.value);
        const max = _num(inp.dataset.max);
        const maxU = max > 0 ? massFromKg(max, u.mass) : 0;
        if (maxU > 0 && isFinite(v) && v > maxU + 1e-9) {
            v = Math.floor(maxU * 10) / 10;
            inp.value = String(v);
            _flashClamped(inp);
            _noteClamp(body, isFr
                ? `${name} limité à ${v} ${u.mass} : maximum du poste dans la fiche avion.`
                : `${name} limited to ${v} ${u.mass}: station maximum in the aircraft sheet.`);
        }
        if (isFinite(v) && v > 0) loads.masses[name] = massToKg(v, u.mass);
        inp.classList.remove('wb-over');
    });
    const fuelIn = body.querySelector('#wb-fuel-l');
    const bl = _num(body.querySelector('#wb-burn-l')?.value);
    let fl = _num(fuelIn?.value);
    if (fuelIn) {
        const maxL = _num(fuelIn.dataset.max);
        if (maxL > 0 && isFinite(fl) && fl > maxL + 1e-9) {
            fl = maxL;
            fuelIn.value = String(maxL);
            _flashClamped(fuelIn);
            _noteClamp(body, isFr
                ? `Carburant limité à ${maxL} L : capacité du réservoir dans la fiche avion.`
                : `Fuel limited to ${maxL} L: tank capacity in the aircraft sheet.`);
        }
    }
    loads.fuelL = (isFinite(fl) && fl > 0) ? fl : 0;
    loads.burnL = (isFinite(bl) && bl > 0) ? bl : 0;
    _clampToMtow(body, wb, loads, edited, u, isFr);
    fl = loads.fuelL;
    if (fuelIn) {
        const maxL = _num(fuelIn.dataset.max);
        fuelIn.classList.toggle('wb-over', maxL > 0 && isFinite(fl) && fl > maxL + 1e-9);
        const req = _requiredFuel();
        const under = !!req && loads.fuelL + 0.05 < req.totalL;
        fuelIn.classList.toggle('wb-under', under);
        if (!under) body.querySelector('#wb-fuel-short')?.remove();
        const devisEl = body.querySelector('#wb-local-devis');
        if (devisEl) {
            const cell = (lab, val, strong) =>
                `<div class="wb-fuel-cell${strong ? ' wb-fuel-total' : ''}"><span>${lab}</span><b>${val}</b></div>`;
            const inutTitle = isFr
                ? 'Carburant inutilisable du manuel de vol — jamais consommable, mais embarqué dans le réservoir.'
                : 'Unusable fuel from the POH — never burnable, but on board in the tank.';
            const inutLab = isFr ? 'Inut.' : 'Unusable';
            if (req && req.local) {
                devisEl.classList.toggle('wb-fuel-grid-5', req.unusableL > 0);
                devisEl.classList.remove('wb-fuel-grid-6');
                devisEl.innerHTML =
                    cell(`${isFr ? 'Durée' : 'Duration'} ${req.tripMin} min`, `${req.tripFuelL}L`)
                    + cell(`${isFr ? 'Roulage' : 'Taxi'} ${req.groundMin} min`, `${req.groundL}L`)
                    + cell(`${isFr ? 'Réserve' : 'Reserve'} ${req.reserveMin} min`, `${req.reserveL}L`)
                    + (req.unusableL > 0 ? cell(inutLab, `${req.unusableL}L`) : '')
                    + cell(isFr ? 'Total min. requis' : 'Total min. req.', `${req.totalL}L`, true);
            } else if (req) {
                const n = (req.diversion?.fuelL ? 1 : 0) + (req.unusableL > 0 ? 1 : 0) + 4;
                const court = n >= 6;
                const cellT = (lab, val, title, strong) =>
                    `<div class="wb-fuel-cell${strong ? ' wb-fuel-total' : ''}"${title ? ` title="${title}"` : ''}><span>${lab}</span><b>${val}</b></div>`;
                let html = cell(isFr ? 'Trajet' : 'Trip', `${req.tripFuelL}L`);
                if (req.diversion?.fuelL) {
                    const dt = isFr
                        ? `Terrain de dégagement ${req.diversion.icao} — rejoint depuis l'arrivée (${req.diversion.distNm ?? '?'} NM)`
                        : `Alternate ${req.diversion.icao} — reached from destination (${req.diversion.distNm ?? '?'} NM)`;
                    html += court
                        ? cellT(`${isFr ? 'Dégag.' : 'Alt.'} ${escapeHtml(req.diversion.icao || '')}`, `${req.diversion.fuelL}L`, dt)
                        : cellT(`${isFr ? 'Dégagement' : 'Alternate'} ${escapeHtml(req.diversion.icao || '')}`, `${req.diversion.fuelL}L`, dt);
                }
                const rt = isFr
                    ? 'Roulage départ + intégration + roulage arrivée (forfaits mini)'
                    : 'Taxi-out + integration + taxi-in (minimum allowances)';
                html += (court
                    ? cellT(`${isFr ? 'Roulage' : 'Taxi'} ${req.groundMin ?? 0}'`, `${req.groundL ?? 0}L`, rt)
                    : cellT(`${isFr ? 'Roulage + intégr.' : 'Taxi + integ.'} (${req.groundMin ?? 0}min)`, `${req.groundL ?? 0}L`, rt))
                    + (court
                        ? cellT(`${isFr ? 'Réserve' : 'Reserve'} ${req.reserveMin ?? 0}'`, `${req.reserveL}L`)
                        : cellT(`${isFr ? 'Réserve' : 'Reserve'} (${req.reserveMin ?? 0}min)`, `${req.reserveL}L`));
                if (req.unusableL > 0) html += cellT(inutLab, `${req.unusableL}L`, inutTitle);
                html += cell(isFr ? 'Total requis' : 'Total req.', `${req.totalL}L`, true);
                devisEl.classList.toggle('wb-fuel-grid-5', n === 5);
                devisEl.classList.toggle('wb-fuel-grid-6', n === 6);
                devisEl.innerHTML = html;
            } else {
                devisEl.classList.remove('wb-fuel-grid-5', 'wb-fuel-grid-6');
                devisEl.innerHTML = '';
            }
        }
    }
    writeWbLoads(ac.id, loads);

    const calc = computeWb(wb, isNav ? { ...loads, stops: stopBurnsL(state._lastNavPlan?.plan) } : loads);
    // Tuile Centrage du dossier de vol (et rail Briefing) : à jour dès la saisie, sur ce même calcul.
    try {
        document.dispatchEvent(new CustomEvent('wb-recalc', { detail: {
            level: calc?.points?.takeoff ? (calc.level === 'ok' ? 'ok' : 'out') : null,
            acId: ac.id, massKg: calc?.takeoff?.massKg ?? null,
            escales: (calc?.stops || []).map(st => st.massKg).join('|'),
        } }));
    } catch { }
    if (_chartDispose) { _chartDispose(); _chartDispose = null; }
    const host = body.querySelector('.wb-chart-host');
    if (host) _chartDispose = mountWbChart(host, wb, calc, isFr, isNav ? {} : { hideArrival: true });
    const burnL = Math.round(calc.burnKg / (wb.fuelDensity || 0.72));
    const mkLine = (label, p) => {
        const cgTxt = p.cgMm == null ? '—' : `${_a(p.cgMm, u.arm)} ${u.arm}`;
        return `<b>${label}</b> ${_m(p.massKg, u.mass)} ${u.mass} · CG ${cgTxt}`;
    };
    const set = (sel, html) => { const el = body.querySelector(sel); if (el) el.innerHTML = html; };
    set('#wb-res-to', mkLine(isFr ? 'Décollage :' : 'Takeoff:', calc.takeoff));
    set('#wb-res-ar', mkLine(burnL > 0
        ? (isFr ? `Arrivée (−${burnL} L) :` : `Landing (−${burnL} L):`)
        : (isFr ? 'Arrivée :' : 'Landing:'), calc.arrival));
    const stopsEl = body.querySelector('#wb-res-stops');
    if (stopsEl) {
        stopsEl.innerHTML = calc.stops.map(st => `<div class="wb-res"><span class="wb-dot wb-dot-stop"></span><span class="wb-res-val">${mkLine(isFr ? `Étape ${escapeHtml(st.icao)} :` : `Stop ${escapeHtml(st.icao)}:`, st)}</span></div>`).join('');
        stopsEl.style.display = calc.stops.length ? '' : 'none';
    }
    set('#wb-res-zf', mkLine(isFr ? 'ZFW (zéro carburant) :' : 'ZFW (zero fuel):', calc.zfw));
    const vEl = body.querySelector('#wb-verdict');
    if (!vEl) return;
    if (calc.level === 'ok') {
        const p = calc.points.takeoff;
        const U = u.arm.toUpperCase();
        vEl.className = 'wb-verdict ok';
        vEl.innerHTML = isFr
            ? `CG DÉCOLLAGE ${_a(calc.takeoff.cgMm, u.arm)} ${U} · DANS L'ENVELOPPE · MARGE AVANT ${_a(p.fwdMm, u.arm)} ${U} / ARRIÈRE ${_a(p.aftMm, u.arm)} ${U}`
            : `TAKEOFF CG ${_a(calc.takeoff.cgMm, u.arm)} ${U} · IN ENVELOPE · FWD ${_a(p.fwdMm, u.arm)} ${U} / AFT ${_a(p.aftMm, u.arm)} ${U}`;
    } else {
        const reasons = [];
        if (!calc.mtowOk) reasons.push(isFr
            ? `masse décollage > MTOW (${_m(calc.takeoff.massKg, u.mass)} > ${_m(wb.mtowKg, u.mass)} ${u.mass})`
            : `takeoff weight > MTOW (${_m(calc.takeoff.massKg, u.mass)} > ${_m(wb.mtowKg, u.mass)} ${u.mass})`);
        for (const st of calc.overStations || []) {
            reasons.push(`${escapeHtml(st.name)} > max (${_m(st.massKg, u.mass)} > ${_m(st.maxKg, u.mass)} ${u.mass})`);
        }
        if (calc.pilotUnder) {
            const p = calc.pilotUnder;
            reasons.push(`${escapeHtml(p.name)} < ${isFr ? 'mini' : 'min'} (${_m(p.massKg, u.mass)} < ${_m(p.minKg, u.mass)} ${u.mass}${isFr ? ', lest selon le manuel de vol' : ', ballast per flight manual'})`);
        }
        for (const [k, lbl] of [['takeoff', isFr ? 'décollage' : 'takeoff'],
                                 ...(isNav ? [['arrival', isFr ? 'arrivée' : 'landing']] : []),
                                 ['zfw', 'ZFW']]) {
            if (!calc.points[k].inside) reasons.push(`${lbl} ${isFr ? 'hors enveloppe' : 'out of envelope'}`);
        }
        for (const st of calc.stops) {
            if (!st.point.inside) reasons.push(`${isFr ? 'étape' : 'stop'} ${escapeHtml(st.icao)} ${isFr ? 'hors enveloppe' : 'out of envelope'}`);
        }
        vEl.className = 'wb-verdict danger';
        vEl.innerHTML = `${isFr ? 'HORS LIMITES' : 'OUT OF LIMITS'} — ${reasons.join(' · ')}`;
    }
    body.querySelectorAll('input[type="range"].wb-load-range').forEach(rng => {
        const num = body.querySelector(`input[type="number"][data-key="${CSS.escape(rng.dataset.key)}"]`);
        if (!num) return;
        const v = _num(num.value);
        rng.value = (isFinite(v) && v > 0) ? Math.min(v, Number(rng.max)) : 0;
    });
}
