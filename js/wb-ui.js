import { state, I18N, escapeHtml, signalerModuleIndisponible, defilement } from './core.js';
import { makeCollapsible } from './collapsible.js';
import { getFlightMode } from './flight-mode.js';
import {
    getActiveAircraft, getFleet, setActiveAircraft, fuelCapacityOf,
    fleetDbUpdates, applyDbUpdate, dismissDbUpdate,
} from './aircraft-fleet.js';
import { computeLocalFuelDevis, localFlightIsNight } from './flight-planner.js';
import {
    computeWb, resolveLoads, writeWbLoads, mountWbChart, stopBurnsL,
    armFromMm, massFromKg, massToKg, armDecimals,
} from './wb-core.js';
import { fuelTanksOf, splitFuel, partFills } from './fuel-tanks.js';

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
const _r1 = (v) => Math.round(v * 10) / 10;
const _litres = (v) => `${String(_r1(v)).replace('.', state.lang === 'fr' ? ',' : '.')} L`;
const _majuscule = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Proposition de mise à jour quand la fiche d'un avion de la flotte a évolué dans la base des avions.
function _majFlotteHtml(isFr) {
    const majs = fleetDbUpdates();
    if (!majs.length) return '';
    const ligne = (m) => `<li><b>${escapeHtml(m.label)}</b>${m.label !== m.ficheName ? ` (${escapeHtml(m.ficheName)})` : ''} : ${m.changes.map(c => isFr ? c.fr : c.en).join(', ')}</li>`;
    return `
        <div class="wb-maj-flotte" role="status">
            <div class="wb-maj-titre"><i data-lucide="refresh-cw" style="width:16px;height:16px;flex-shrink:0;"></i><span>${isFr
                ? 'La base de données des avions a été mise à jour. Voulez-vous mettre à jour votre flotte ?'
                : 'The aircraft database has been updated. Do you want to update your fleet?'}</span></div>
            <ul>${majs.map(ligne).join('')}</ul>
            <div class="wb-maj-note">${isFr
                ? 'Votre masse à vide, son bras de levier, l’immatriculation et vos réglages personnels (vitesse, consommation, réserve) sont conservés.'
                : 'Your empty mass and arm, registration and personal settings (speed, fuel burn, reserve) are kept.'}</div>
            <div class="wb-maj-btns">
                <button type="button" class="btn-primary" data-maj="oui">${isFr ? 'Mettre à jour' : 'Update'}</button>
                <button type="button" class="btn-secondary" data-maj="non">${isFr ? 'Garder mes fiches' : 'Keep my sheets'}</button>
            </div>
        </div>`;
}

// Réservoirs dessinés sur la vue de dessus de l'avion, une saisie par réservoir.
function _tanksHtml(def, q, isFr, armTxt, loadsHtml = '') {
    const t0 = def.tanks.find(t => t.id === def.takeoffTank);
    const ruleBox = (txt) => `
        <div class="wb-tanks-rule"><i data-lucide="alert-triangle" style="width:16px;height:16px;flex-shrink:0;"></i><span>${escapeHtml(txt)}</span></div>`;
    const rule = (t0 ? ruleBox(isFr
            ? `Décollez sur le réservoir ${t0.fr} et gardez-le jusqu'à la moitié consommée : le retour carburant n'arrive que dans ce réservoir. En glissade, sélectionnez le réservoir le plus haut (manuel de vol §7.16.2, §4.19.2).`
            : `Take off on the ${t0.en} tank and keep it until half is used: fuel return flows into this tank only. In a sideslip, select the higher tank (flight manual §7.16.2, §4.19.2).`) : '')
        + (def.rules || []).map(r => ruleBox(isFr ? r.fr : r.en)).join('');
    const seul = def.tanks.length === 1;
    const cell = (t) => {
        const nom = isFr ? `Réservoir ${t.fr}` : `${_majuscule(t.en)} tank`;
        const btn = (v, txt) => `<button type="button" class="btn-secondary wb-tank-fill" data-tank="${t.id}" data-fill="${v}">${txt}</button>`;
        return `
        <div class="wb-tank" data-tank="${t.id}">
            <div class="wb-tank-head"><span class="wb-tank-name">${nom}</span>${def.lowLampL > 0 ? `<span class="wb-tank-lamp" hidden>${isFr ? `Voyant RES ${def.lowLampL} L` : `RES light ${def.lowLampL} L`}</span>` : ''}</div>
            <div class="wb-tank-ctl">
                <input type="number" step="any" min="0" max="${t.capacityL}" class="wb-tank-in" data-tank="${t.id}" aria-label="${isFr ? `Carburant ${nom.toLowerCase()} (L)` : `${nom} fuel (L)`}" value="${q[t.id] || ''}" placeholder="0">
                <span class="wb-tank-max">${isFr ? `L sur ${t.capacityL}` : `L of ${t.capacityL}`}</span>
                <input type="range" class="wb-tank-range" data-tank="${t.id}" min="0" max="${t.capacityL}" step="0.5" value="${q[t.id] || 0}" aria-label="${isFr ? `Réglage ${nom.toLowerCase()}` : `${nom} slider`}">
            </div>
            <div class="wb-tank-btns">${btn(t.capacityL, isFr ? 'Plein' : 'Full')}${def.gaugeMaxL ? btn(def.gaugeMaxL, `${def.gaugeMaxL} L`) : ''}${btn(0, isFr ? 'Vide' : 'Empty')}</div>
            <div class="wb-tank-gauge"></div>
        </div>`;
    };
    const unus = def.tanks.map(t => t.unusableL || 0);
    const unusTxt = unus.every(u => u === unus[0])
        ? `${seul ? '' : `${def.tanks.length} × `}${_litres(unus[0])} ${isFr ? 'inutilisables' : 'unusable'}`
        : `${_litres(unus.reduce((x, y) => x + y, 0))} ${isFr ? 'inutilisables' : 'unusable'}`;
    const met = (k, lab, sub) => `<div class="wb-tanks-met-cell"><div class="lab">${lab}</div><div class="wb-tanks-met-val" data-met="${k}">—</div><div class="lab" data-met-sub="${k}">${sub}</div></div>`;
    return `
        <div class="wb-tanks">
            ${rule}
            <div class="wb-tanks-plan" style="aspect-ratio:${def.plan.w} / ${def.plan.h};">
                <svg class="wb-tanks-svg" viewBox="0 0 ${def.plan.w} ${def.plan.h}" role="img" aria-label="${isFr ? 'Vue de dessus de l’avion : réservoirs, sièges et bagages' : 'Top view of the aircraft: tanks, seats and baggage'}"><g class="wb-plan-tanks"></g><g class="wb-plan-loads"></g></svg>
                <div class="wb-tanks-lines" aria-hidden="true"></div>
            </div>
            ${loadsHtml}
            <div class="wb-tanks-grid"${seul ? ' style="grid-template-columns:minmax(0, 1fr);"' : ''}>${def.tanks.map(cell).join('')}</div>
            <div class="wb-tanks-met">
                ${met('tot', isFr ? 'Total à bord' : 'Total on board', '')}
                ${met('use', isFr ? 'Utilisable' : 'Usable', unusTxt)}
                ${met('req', isFr ? 'Requis (plan de vol)' : 'Required (flight plan)', '')}
                ${seul ? '' : met('ecart', isFr ? 'Écart gauche / droit' : 'Left / right difference', isFr ? 'sans effet sur le centrage' : 'no effect on balance')}
            </div>
            <div class="wb-tanks-sum">${seul
                ? (isFr
                    ? `Réservoir au bras de levier${armTxt ? ` ${armTxt} du point de référence du manuel` : ' du manuel'}. Postes et réservoir placés sur le dessin à leur bras de levier ; silhouette redessinée d’après les cotes du manuel, formes indicatives.`
                    : `Tank at the manual arm${armTxt ? ` of ${armTxt} from the datum` : ''}. Stations and tank are drawn at their arms; outline redrawn from the manual dimensions, shapes indicative.`)
                : isFr
                ? `Les réservoirs sont au même bras de levier${armTxt ? ` (${armTxt} du point de référence du manuel)` : ''} : seul le total compte pour le centrage.`
                : `The tanks share the same arm${armTxt ? ` (${armTxt} from the manual datum)` : ''}: only the total counts for balance.`}</div>
        </div>`;
}
function _drawTanks(body, def, q, isFr) {
    const svg = body.querySelector('.wb-plan-tanks');
    if (!svg) return;
    let html = '';
    let n = 0;
    for (const t of def.tanks) {
        const fills = partFills(t, q[t.id]);
        t.parts.forEach((p, i) => {
            const xs = p.poly.map(pt => pt[0]), ys = p.poly.map(pt => pt[1]);
            const x1 = Math.min(...xs), x2 = Math.max(...xs), yt = Math.min(...ys), yb = Math.max(...ys);
            const fy = yb - (yb - yt) * fills[i];
            const id = `wb-tank-clip-${t.id}-${n++}`;
            const pts = p.poly.map(pt => pt.join(',')).join(' ');
            html += `<clipPath id="${id}"><polygon points="${pts}"/></clipPath>`
                + `<rect class="wb-tank-level" x="${x1}" y="${fy}" width="${x2 - x1}" height="${yb - fy}" clip-path="url(#${id})"/>`
                + `<polygon class="wb-tank-outline" points="${pts}"/>`;
        });
        if (t.cap) html += `<circle class="wb-tank-cap" cx="${t.cap[0]}" cy="${t.cap[1]}" r="5"/><circle class="wb-tank-cap-dot" cx="${t.cap[0]}" cy="${t.cap[1]}" r="1.6"/>`;
        const bas = def.lowLampL > 0 && (q[t.id] || 0) <= def.lowLampL;
        const ly = t.labelY ?? 232;
        html += `<text class="wb-tank-side" x="${t.labelX}" y="${ly}" text-anchor="middle">${_majuscule(isFr ? t.fr : t.en)}</text>`
            + `<text class="wb-tank-qty${bas ? ' low' : ''}" x="${t.labelX}" y="${ly + 24}" text-anchor="middle">${_litres(q[t.id] || 0)}</text>`;
    }
    svg.innerHTML = html;
    for (const t of def.tanks) {
        const v = q[t.id] || 0;
        const cellEl = body.querySelector(`.wb-tank[data-tank="${t.id}"]`);
        if (!cellEl) continue;
        const lamp = cellEl.querySelector('.wb-tank-lamp');
        if (lamp) lamp.hidden = v > def.lowLampL;
        const rng = cellEl.querySelector('.wb-tank-range');
        if (rng) rng.value = String(v);
        const g = cellEl.querySelector('.wb-tank-gauge');
        if (g && def.gaugeMaxL) {
            g.textContent = v > def.gaugeMaxL
                ? (isFr ? `Jauge : « ${def.gaugeMaxL}+ » (lisible jusqu’à ${def.gaugeMaxL} L seulement)` : `Gauge: "${def.gaugeMaxL}+" (reads up to ${def.gaugeMaxL} L only)`)
                : (isFr ? `Jauge : ${Math.round(v)} L` : `Gauge: ${Math.round(v)} L`);
        } else if (g && def.gaugeMarksL) {
            g.textContent = _gaugeMarksTxt(def, v, isFr);
        }
    }
    _tanksMetrics(body, def, q, isFr);
}
// Lecture attendue sur une jauge graduée (repères du manuel) : repère atteint ou intervalle entre deux repères.
function _gaugeMarksTxt(def, v, isFr) {
    const m = def.gaugeMarksL;
    const lab = def.gaugeLabel ? (isFr ? def.gaugeLabel.fr : def.gaugeLabel.en) : (isFr ? 'Jauge' : 'Gauge');
    const rep = (i) => (isFr ? `repère ${i} (${_litres(m[i])})` : `mark ${i} (${_litres(m[i])})`);
    const pile = m.findIndex(x => Math.abs(x - v) < 0.5);
    if (pile >= 0) return isFr ? `${lab} : ${rep(pile)}` : `${lab}: ${rep(pile)}`;
    if (v < m[0]) return isFr ? `${lab} : sous le ${rep(0)}` : `${lab}: below ${rep(0)}`;
    const i = m.findIndex((x, k) => k > 0 && v < x);
    if (i < 0) return isFr ? `${lab} : au-delà du ${rep(m.length - 1)}` : `${lab}: above ${rep(m.length - 1)}`;
    return isFr ? `${lab} : entre le ${rep(i - 1)} et le ${rep(i)}` : `${lab}: between ${rep(i - 1)} and ${rep(i)}`;
}
// Bilan sous le dessin : total, utilisable, requis du plan de vol ou du vol local, écart entre réservoirs.
function _tanksMetrics(body, def, q, isFr) {
    const box = body.querySelector('.wb-tanks-met');
    if (!box) return;
    const set = (k, v, sub, cls) => {
        const el = box.querySelector(`[data-met="${k}"]`);
        if (el) el.textContent = v;
        const s = box.querySelector(`[data-met-sub="${k}"]`);
        if (s && sub != null) { s.textContent = sub; s.className = `lab${cls ? ` ${cls}` : ''}`; }
    };
    const total = def.tanks.reduce((s, t) => s + (q[t.id] || 0), 0);
    const usable = def.tanks.reduce((s, t) => s + Math.max(0, (q[t.id] || 0) - (t.unusableL || 0)), 0);
    const vals = def.tanks.map(t => q[t.id] || 0);
    const dens = getActiveAircraft()?.wb?.fuelDensity || 0.72;
    set('tot', _litres(total), `${Math.round(total * dens)} kg (${isFr ? 'densité' : 'density'} ${String(dens).replace('.', isFr ? ',' : '.')})`);
    set('use', _litres(usable));
    set('ecart', _litres(Math.max(...vals) - Math.min(...vals)));
    // Le requis comprend déjà l'inutilisable : il se compare au total embarqué.
    const req = _requiredFuel();
    if (req) {
        const ok = total + 1e-9 >= req.totalL;
        set('req', _litres(req.totalL), ok
            ? (isFr ? `Suffisant : marge ${_litres(total - req.totalL)}` : `Enough: margin ${_litres(total - req.totalL)}`)
            : (isFr ? `Manque ${_litres(req.totalL - total)}` : `Short by ${_litres(req.totalL - total)}`), ok ? 'ok' : 'bad');
    } else {
        set('req', '—', isFr ? 'Saisissez une durée ou un plan de vol' : 'Enter a duration or a flight plan', '');
    }
}
// Jauges des sièges et des bagages sur le plan : remplissage = masse saisie / maximum du poste.
function _drawLoads(body, def, ac, masses, isFr) {
    const g = body.querySelector('.wb-plan-loads');
    if (!g || !def.loads) return;
    const u = ac.wb.units;
    let html = '';
    for (const l of def.loads) {
        const st = ac.wb.stations.find(s => s.name === l.station);
        // Poste sans maximum au manuel : remplissage rapporté à une masse de dessin (refKg), jamais en dépassement.
        const echelle = st?.maxKg > 0 ? st.maxKg : l.refKg;
        if (!st || !(echelle > 0)) continue;
        const kg = masses[l.station] || 0;
        const frac = Math.min(1, kg / echelle);
        const over = st.maxKg > 0 && kg > st.maxKg + 1e-9;
        const titre = st.maxKg > 0 ? `${l.station} : ${_m(kg, u.mass)} / ${_m(st.maxKg, u.mass)} ${u.mass}` : `${l.station} : ${_m(kg, u.mass)} ${u.mass}`;
        for (const [x, y, w, h] of l.rects) {
            const fh = h * frac;
            html += `<g><title>${escapeHtml(titre)}</title>`
                + `<rect class="wb-load-box" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>`
                + (fh > 0 ? `<rect class="wb-load-level${over ? ' over' : ''}" x="${x}" y="${y + h - fh}" width="${w}" height="${fh}" rx="3"/>` : '')
                + '</g>';
        }
        if (l.label && kg > 0) {
            const [x, y, w, h] = l.rects[0];
            html += `<text class="wb-load-kg" x="${x + w / 2}" y="${y + h / 2 + 4}" text-anchor="middle">${_m(kg, u.mass)}</text>`;
        }
    }
    g.innerHTML = html;
}
function _wireTanks(body, ac, isFr, def) {
    const lines = body.querySelector('.wb-tanks-lines');
    if (lines) {
        const m = `url("${def.plan.src}")`;
        lines.style.webkitMaskImage = m;
        lines.style.maskImage = m;
    }
    const fuelIn = body.querySelector('#wb-fuel-l');
    const inputOf = (id) => body.querySelector(`.wb-tank-in[data-tank="${CSS.escape(id)}"]`);
    const apply = (edited) => {
        const q = {};
        let clamp = null;
        for (const t of def.tanks) {
            const inp = inputOf(t.id);
            let v = _num(inp?.value);
            if (isFinite(v) && v > t.capacityL + 1e-9) {
                v = t.capacityL;
                inp.value = String(v);
                _flashClamped(inp);
                clamp = t;
            }
            q[t.id] = (isFinite(v) && v > 0) ? v : 0;
        }
        if (fuelIn) fuelIn.value = String(_r1(Object.values(q).reduce((s, v) => s + v, 0)) || '');
        _drawTanks(body, def, q, isFr);
        _recalc(body, ac, isFr, edited || fuelIn);
        if (clamp) _noteClamp(body, isFr
            ? `Réservoir ${clamp.fr} limité à ${clamp.capacityL} L : capacité du manuel de vol.`
            : `${_majuscule(clamp.en)} tank limited to ${clamp.capacityL} L: flight manual capacity.`);
    };
    body.querySelectorAll('.wb-tank-in').forEach(inp => inp.addEventListener('input', () => apply(inp)));
    body.querySelectorAll('.wb-tank-range').forEach(rng => rng.addEventListener('input', () => {
        const inp = inputOf(rng.dataset.tank);
        if (inp) inp.value = rng.value;
        apply(inp);
    }));
    body.querySelectorAll('.wb-tank-fill').forEach(btn => btn.addEventListener('click', () => {
        const inp = inputOf(btn.dataset.tank);
        if (inp) inp.value = btn.dataset.fill === '0' ? '' : btn.dataset.fill;
        apply(inp);
    }));
    body._planDef = def;
    _drawTanks(body, def, _tankQ(body, def), isFr);
    const masses = {};
    body.querySelectorAll('.wb-load-in').forEach(inp => {
        const k = inp.dataset.key || '';
        const v = _num(inp.value);
        if (k.startsWith('st:') && isFinite(v) && v > 0) masses[k.slice(3)] = massToKg(v, ac.wb.units.mass);
    });
    _drawLoads(body, def, ac, masses, isFr);
}
function _tankQ(body, def) {
    const q = {};
    for (const t of def.tanks) {
        const v = _num(body.querySelector(`.wb-tank-in[data-tank="${CSS.escape(t.id)}"]`)?.value);
        q[t.id] = (isFinite(v) && v > 0) ? v : 0;
    }
    return q;
}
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
    // Avion décrit réservoir par réservoir (fuel-tanks.js) : le total embarqué devient la somme des réservoirs.
    let tanksDef = fuelSt ? fuelTanksOf(ac, fuelMaxL) : null;
    // Réservoir unique : l'inutilisable est celui de la fiche du pilote (fenêtre Flotte), qui peut l'avoir corrigé.
    if (tanksDef?.tanks.length === 1 && ac.unusableFuelL >= 0 && ac.unusableFuelL != null) {
        tanksDef = { ...tanksDef, tanks: [{ ...tanksDef.tanks[0], unusableL: ac.unusableFuelL }] };
    }
    const tanksQ = tanksDef ? splitFuel(tanksDef, loads.fuelL, loads.tanksL) : null;
    const fuelInit = tanksQ ? _r1(Object.values(tanksQ).reduce((s, v) => s + v, 0)) : loads.fuelL;
    const fuelCell = (fuelSt && tanksDef)
        ? `<input type="number" hidden readonly id="wb-fuel-l" data-key="fuel" data-max="${fuelMaxL || ''}" value="${fuelInit || ''}">`
        : fuelSt ? `
        <label class="wb-load wb-load-fuel" title="${tanksDef
            ? (isFr ? 'Somme des réservoirs saisis ci-dessous, carburant inutilisable compris.' : 'Sum of the tanks entered below, unusable fuel included.')
            : (isFr
                ? 'Quantité embarquée au décollage, carburant inutilisable compris (plafond : capacité totale du réservoir).'
                : 'Fuel on board at takeoff, unusable fuel included (limit: total tank capacity).')}">
            <span class="wb-load-lab"><span class="lab">${isFr ? 'Carburant embarqué (L)' : 'Fuel on board (L)'}</span>${fuelMaxL ? ` <span class="val">Max ${fuelMaxL}</span>` : ''}</span>
            <input type="number" step="any" min="0"${fuelMaxL ? ` max="${fuelMaxL}"` : ''} id="wb-fuel-l" data-key="fuel" data-max="${fuelMaxL || ''}" value="${fuelInit || ''}" placeholder="0"${tanksDef ? ' readonly' : ''}>
            ${tanksDef ? '' : `<input type="range" name="wb-load-range" aria-label="${isFr ? 'Réglage du carburant embarqué' : 'Fuel on board slider'}" class="wb-load-range" data-key="fuel" min="0" max="${fuelMaxL ? Math.max(1, Math.round(fuelMaxL)) : 200}" step="1" value="${Math.round(loads.fuelL || 0)}">`}
        </label>` : '';
    // Avec le plan de l'avion, les postes de chargement passent sous le dessin, avant les réservoirs.
    const tanksBlock = tanksDef
        ? _tanksHtml(tanksDef, tanksQ, isFr, fuelSt.armMm != null ? `${_a(fuelSt.armMm, u.arm)} ${u.arm}` : '',
            stations.length ? `<div class="wb-load-grid wb-plan-load-grid">${stations.map(stCell).join('')}</div>` : '')
        : '';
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
        ${_majFlotteHtml(isFr)}
        <div class="fleet-wb-sub">${isFr ? `Chargement du jour (${u.mass})` : `Today's loading (${u.mass})`}</div>
        ${tanksDef ? `${fuelCell}${tanksBlock}` : `
        ${line1.length ? `<div class="wb-load-grid">${line1.map(stCell).join('')}${fuelUp ? fuelCell : ''}</div>` : ''}
        ${(rest.length || (!fuelUp && fuelCell)) ? `<div class="wb-load-grid">${rest.map(stCell).join('')}${fuelUp ? '' : fuelCell}</div>` : ''}`}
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
    body.querySelector('.wb-maj-flotte')?.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-maj]');
        if (!btn) return;
        for (const m of fleetDbUpdates()) (btn.dataset.maj === 'oui' ? applyDbUpdate : dismissDbUpdate)(m.id);
        refreshWbWidget();
    });

    body.querySelectorAll('.wb-load-in, #wb-fuel-l').forEach(input => {
        input.addEventListener('input', () => _recalc(body, ac, isFr, input));
    });
    if (tanksDef) _wireTanks(body, ac, isFr, tanksDef);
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
        const el = body.querySelector('.wb-tank-in') || body.querySelector('#wb-fuel-l');
        el?.scrollIntoView({ behavior: defilement(), block: 'center' });
        el?.focus({ preventScroll: true });
        el?.select?.();
    });
    body.prepend(box);
    if (window.lucide) window.lucide.createIcons({ root: box });
}
// Alerte tant que le stockage refuse le chargement ; retirée dès qu'une écriture réussit.
function _signalerNonEnregistre(body, echec) {
    const el = body.querySelector('#wb-save-warn');
    if (!echec) { el?.remove(); return; }
    if (el) return;
    const box = document.createElement('div');
    box.id = 'wb-save-warn';
    box.className = 'fp-fuel-short';
    box.setAttribute('role', 'alert');
    box.innerHTML = '<i data-lucide="alert-triangle" style="width:16px;height:16px;flex-shrink:0;"></i><span></span>';
    box.querySelector('span').textContent = I18N[state.lang].wbNotSaved;
    body.prepend(box);
    if (window.lucide) window.lucide.createIcons({ root: box });
}
function _flashClamped(input) {
    input.classList.remove('wb-fuel-clamped');
    void input.offsetWidth;
    input.classList.add('wb-fuel-clamped');
    setTimeout(() => input.classList.remove('wb-fuel-clamped'), 900);
}
// Message sous les saisies quand une valeur dépasse une limite de la fiche avion (poste, réservoir).
function _noteClamp(body, text) {
    const el = body.querySelector('#wb-clamp-note');
    if (!el) return;
    el.textContent = text || '';
    el.hidden = !text;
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
    if (body._planDef) {
        _drawLoads(body, body._planDef, ac, loads.masses, isFr);
        _tanksMetrics(body, body._planDef, _tankQ(body, body._planDef), isFr);
    }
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
    const tankIns = body.querySelectorAll('.wb-tank-in');
    if (tankIns.length) {
        loads.tanksL = {};
        tankIns.forEach(inp => { const v = _num(inp.value); loads.tanksL[inp.dataset.tank] = (isFinite(v) && v > 0) ? v : 0; });
    }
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
                    + cell(isFr ? 'Total min. requis' : 'Total min. req.', `${req.totalL}L`, true)
                    + (req.burnDefaut ? `<div class="wb-fuel-cell" style="grid-column:1/-1;font-size:var(--fs-legende);color:var(--c-warn);"><span>${isFr
                        ? 'Consommation absente de la fiche avion : 35 L/h par défaut — renseignez celle du manuel de vol'
                        : 'Fuel flow missing from the aircraft profile: 35 L/h by default — enter the flight manual value'}</span></div>` : '');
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
    _signalerNonEnregistre(body, !writeWbLoads(ac.id, loads));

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
