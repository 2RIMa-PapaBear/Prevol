// Affichage du plan de vol obligatoire (js/frontieres.js) : alerte du planificateur, bandeau du Dossier de vol,
// passage de frontière marqué sur la carte et fenêtre du plan de vol OACI pré-rempli (js/plan-de-vol-oaci.js).
import { state, I18N, escapeHtml, memoGet } from './core.js';
import { getAirportByICAO } from './terrains.js';
import { getActiveAircraft } from './aircraft-fleet.js';
import { resolveLoads, carburantAuxiliaireL } from './wb-core.js';
import { fenetreVol } from './notam-hazards.js';
import { getRegisteredMap } from './map-registry.js';
import { chargerCtr } from './ctr.js';
import { loadFrontieres, analyseFrontieres, passagesFrontieres, delaiDepotMin, limiteDepotMs, nuitDuTroncon } from './frontieres.js';
import { construirePlanDeVol, autonomieMin, typeOaciProbable, eobtsInitiaux, eobtsSaisis, joursProposes } from './plan-de-vol-oaci.js';
import { _departPlanMs } from './planificateur-outils.js';
import { flightIsNight } from './engine.js';

const SOFIA_URL = 'https://sofia-briefing.aviation-civile.gouv.fr';
const CLE_AVION = 'prevol-pdv-avion:';
const CLE_DEPOSE = 'prevol-pdv-depose';

const _t = () => I18N[state.lang === 'fr' ? 'fr' : 'en'];
const _fill = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => (o[k] ?? ''));
const _pays = (c, t) => t[`pays_${c}`] || c;
const _hZ = (ms) => { const d = new Date(ms); return String(d.getUTCHours()).padStart(2, '0') + 'h' + String(d.getUTCMinutes()).padStart(2, '0') + 'Z'; };
const _jjmm = (ms) => new Date(ms).toISOString().slice(5, 10).split('-').reverse().join('/');
const _min = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`);

function _coordsOf(code) {
    const memo = memoGet(code);
    const apt = memo?.lat == null ? getAirportByICAO(code) : null;
    const lat = memo?.lat ?? apt?.lat, lon = memo?.lon ?? apt?.lon;
    return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}
const _estTerrain = (code) => { const a = getAirportByICAO(code); return !!a && !a.freeWp; };
const _departMs = () => (state.planDepartHour == null ? null : fenetreVol(Date.now(), state.planDepartHour).fromMs);

export async function analyserPlan(plan) {
    const frontieres = await loadFrontieres();
    const analyser = (ctrs = null) => analyseFrontieres(plan, frontieres, {
        coordsOf: _coordsOf, estTerrain: _estTerrain, nuitDe: nuitDuTroncon(plan, _departPlanMs(), flightIsNight), ctrs,
    });
    const analyse = analyser();
    return analyse?.troncons.some(tr => tr.abordsAVerifier) ? analyser(await chargerCtr()) : analyse;
}

function _motifFrontiere(tr, t) {
    const p = tr.passages[0];
    if (p) {
        const de = p.pays.find(x => x !== p.vers) || p.pays[0], vers = p.vers || p.pays.find(x => x !== de);
        return p.minDepuisDecollage != null
            ? _fill(t.pdvFrontiere, { de: _pays(de, t), vers: _pays(vers, t), min: _min(p.minDepuisDecollage) })
            : _fill(t.pdvFrontiereSansHeure, { de: _pays(de, t), vers: _pays(vers, t) });
    }
    return _fill(t.pdvTerrains, { pays: tr.pays.map(c => _pays(c, t)).join(', ') });
}
export function motifTroncon(tr, t = _t()) {
    if (!tr.motifs.includes('frontiere')) return t.pdvNuit;
    return _motifFrontiere(tr, t) + (tr.motifs.includes('nuit') ? `, ${t.pdvNuitCourt}` : '');
}

export function reglesPdv(troncons, t) {
    const concerne = (motif) => troncons.some(tr => tr.motifs.includes(motif));
    return [concerne('frontiere') && t.pdvRegle, concerne('nuit') && t.pdvRegleNuit, t[`pdvDelai${delaiDepotMin(troncons)}`]]
        .filter(Boolean).join(' ');
}
export function suitePdf(troncons, t) {
    const [tr] = troncons, n = troncons.length - 1;
    const autres = n > 0 && _fill(n > 1 ? t.pdvPdfAutres : t.pdvPdfAutre, { n });
    return [
        `${tr.dep} → ${tr.dest}, ${motifTroncon(tr, t)}`,
        [autres, _fill(t.pdvPdfSuite, { min: delaiDepotMin(troncons) })].filter(Boolean).join(' · '),
    ];
}
function _consigneDepot(troncons, t) {
    const dep = _departMs();
    if (dep == null) return reglesPdv(troncons, t);
    const limite = limiteDepotMs(dep, delaiDepotMin(troncons));
    return `${reglesPdv(troncons, t)} ${_fill(t.pdvLimite, { j: _jjmm(limite), h: _hZ(limite) })}`;
}

function _signature(a) {
    return a.troncons.filter(x => x.obligatoire).map(x => `${x.dep}>${x.dest}`).join('|') + '@' + (state.planDepartHour ?? '') + '@' + _jjmm(_departPlanMs());
}
const _depose = (a) => { try { return sessionStorage.getItem(CLE_DEPOSE) === _signature(a); } catch { return false; } };

const _abordsAVerifier = (a, t) => (a?.troncons.some(tr => tr.abordsAVerifier) && !a.troncons.some(tr => tr.obligatoire) ? escapeHtml(t.pdvRegleNuit) : '');
function _remplirInfo(div, html) {
    div.className = 'fp-fuel-short fp-pdv-info';
    div.innerHTML = `<i data-lucide="flag" style="width:16px;height:16px;flex-shrink:0;"></i><span>${html}</span>`;
}

// Alerte en tête du résultat du planificateur.
export async function afficherAlertePlanificateur(container, plan) {
    const a = await analyserPlan(plan);
    container.querySelector('#fp-pdv-alert')?.remove();
    if (!a || !container.isConnected) return;
    const t = _t();
    const obl = a.troncons.filter(x => x.obligatoire);
    const degagement = a.degagement?.transfrontalier && !obl.some(tr => tr.motifs.includes('frontiere'))
        ? escapeHtml(_fill(t.pdvDegagement, { icao: a.degagement.icao })) : '';
    const info = obl.length ? '' : [_abordsAVerifier(a, t), degagement].filter(Boolean).join('<br>');
    if (!obl.length && !info) return;
    const div = document.createElement('div');
    div.id = 'fp-pdv-alert';
    div.setAttribute('role', 'alert');
    if (!obl.length) _remplirInfo(div, info);
    else {
        div.className = 'fp-fuel-short';
        const motifs = obl.map(tr => `${escapeHtml(tr.dep)} → ${escapeHtml(tr.dest)} : ${escapeHtml(motifTroncon(tr))}`).join('<br>');
        div.innerHTML = `<i data-lucide="flag" style="width:16px;height:16px;flex-shrink:0;"></i>
            <span><strong>${escapeHtml(t.pdvTitre)}</strong><br>${motifs}<br>${escapeHtml(_consigneDepot(obl, t))}${degagement && `<br>${degagement}`}</span>
            <button type="button" class="btn-secondary fp-pdv-btn">${escapeHtml(t.pdvBouton)}</button>`;
        div.querySelector('.fp-pdv-btn').addEventListener('click', () => ouvrirPlanDeVol(plan));
    }
    div.classList.add('fp-mt10');
    const cible = container.querySelector('.fp-grid') || null;
    if (cible) cible.parentNode.insertBefore(div, cible); else container.appendChild(div);
    window.lucide?.createIcons?.({ root: div });
}

function _placer(div, body) {
    const grille = body.querySelector('.ff-grid');
    if (grille) grille.before(div); else body.prepend(div);
    window.lucide?.createIcons?.({ root: div });
}

// Bandeau du Dossier de vol : rouge tant que le pilote n'a pas coché « Plan de vol déposé ».
export async function afficherBandeauDossier(body, mode) {
    body.querySelector('#ff-pdv')?.remove();
    const plan = mode === 'nav' ? state._lastNavPlan?.plan : null;
    if (!plan) return;
    const a = await analyserPlan(plan);
    const obl = a?.troncons.filter(x => x.obligatoire) || [];
    const t = _t();
    const info = _abordsAVerifier(a, t);
    if ((!obl.length && !info) || !body.isConnected) return;
    const div = document.createElement('div');
    div.id = 'ff-pdv';
    if (info) {
        _remplirInfo(div, info);
        _placer(div, body);
        return;
    }
    const ok = _depose(a);
    div.className = 'ff-pdv' + (ok ? ' ff-pdv-ok' : '');
    div.innerHTML = `<div class="ff-pdv-tete"><i data-lucide="flag" style="width:14px;height:14px;"></i><strong>${escapeHtml(t.pdvTitre)}</strong></div>
        <div>${obl.map(tr => `${escapeHtml(tr.dep)} → ${escapeHtml(tr.dest)} : ${escapeHtml(motifTroncon(tr))}`).join('<br>')}</div>
        <div>${escapeHtml(_consigneDepot(obl, t))}</div>
        <div class="ff-pdv-actions">
            <button type="button" class="btn-secondary ff-pdv-btn">${escapeHtml(t.pdvBouton)}</button>
            <label><input type="checkbox" class="ff-pdv-depose" ${ok ? 'checked' : ''}> ${escapeHtml(t.pdvDepose)}</label>
        </div>`;
    div.querySelector('.ff-pdv-btn').addEventListener('click', () => ouvrirPlanDeVol(plan));
    div.querySelector('.ff-pdv-depose').addEventListener('change', (e) => {
        try {
            if (e.target.checked) sessionStorage.setItem(CLE_DEPOSE, _signature(a));
            else sessionStorage.removeItem(CLE_DEPOSE);
        } catch { /* stockage refusé : la case vaut pour l'affichage seulement */ }
        div.classList.toggle('ff-pdv-ok', e.target.checked);
    });
    _placer(div, body);
}

export async function plandeVolPourPdf(plan) {
    const a = await analyserPlan(plan).catch(() => null);
    const obl = a?.troncons.filter(x => x.obligatoire) || [];
    return obl.length ? { lead: _t().pdvPdf, suite: suitePdf(obl, _t()) } : null;
}

function _lireAvion(ac) {
    try { return JSON.parse(localStorage.getItem(CLE_AVION + (ac.id || ac.registration || 'avion')) || '{}') || {}; } catch { return {}; }
}
function _ecrireAvion(ac, v) {
    try { localStorage.setItem(CLE_AVION + (ac.id || ac.registration || 'avion'), JSON.stringify(v)); } catch { /* plein */ }
}

export function champJour(eobt, i, nowMs, t) {
    if (!eobt) return '';
    const options = joursProposes(eobt.ms, nowMs).map(ms => `<option value="${ms}"${eobt.jourSur && ms === eobt.ms ? ' selected' : ''}>${_jjmm(ms)}</option>`);
    if (!eobt.jourSur) options.unshift(`<option value="" selected>${escapeHtml(t.pdvACompleter)}</option>`);
    return `<label class="pdv-champ">${escapeHtml(t.pdvJour)}<select data-jour="${i}">${options.join('')}</select></label>`;
}

export async function ouvrirPlanDeVol(plan) {
    const a = await analyserPlan(plan);
    const obl = a?.troncons.filter(x => x.obligatoire) || [];
    if (!obl.length) return;
    const t = _t();
    const ac = getActiveAircraft() || {};
    const memo = _lireAvion(ac);
    const charge = resolveLoads(ac.id);
    const fob = charge.fuelL + carburantAuxiliaireL(ac.wb, charge.masses);
    const auto = autonomieMin(fob, ac.fuelBurnLph, ac.unusableFuelL);
    const saisie = {
        immat: memo.immat || ac.registration || '',
        type: memo.type || typeOaciProbable(ac.type) || '', equip: memo.equip || '', couleur: memo.couleur || '', pilote: memo.pilote || '',
        pob: memo.pob || '',
        endurance: auto != null ? String(Math.floor(auto / 60)).padStart(2, '0') + String(auto % 60).padStart(2, '0') : '',
    };
    const heures = eobtsInitiaux(obl, _departMs()).map(ms => (ms != null ? _hZ(ms).replace(/h|Z/g, '') : ''));
    const jours = obl.map(() => null);
    const dater = () => eobtsSaisis(heures, jours, obl, _departMs(), Date.now());
    let eobts = dater();

    document.getElementById('pdv-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'pdv-modal';
    modal.className = 'modal-overlay visible';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'pdv-modal-titre');
    const champ = (cle, lib, val, attrs = '') => `<label class="pdv-champ">${escapeHtml(lib)}<input type="text" data-pdv="${cle}" value="${escapeHtml(val)}" autocomplete="off" ${attrs}></label>`;
    modal.innerHTML = `
        <div class="modal-content pdv-modal">
            <div class="modal-header">
                <h2 class="fp-modal-title-sm" id="pdv-modal-titre"><i data-lucide="flag" style="width:16px;height:16px;"></i> ${escapeHtml(t.pdvModalTitre)}</h2>
                <button class="btn-close-modal" data-fermer aria-label="${escapeHtml(t.pdvFermer)}"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <p class="pdv-aide">${escapeHtml(t.pdvAide)}</p>
                <div class="pdv-saisies">
                    ${champ('immat', t.pdvSaisieImmat, saisie.immat, 'maxlength="12" style="text-transform:uppercase"')}
                    ${champ('type', t.pdvSaisieType, saisie.type, 'maxlength="4" style="text-transform:uppercase"')}
                    ${champ('equip', t.pdvSaisieEquip, saisie.equip, 'maxlength="40" style="text-transform:uppercase"')}
                    ${champ('endurance', t.pdvSaisieEndurance, saisie.endurance, 'maxlength="4" inputmode="numeric"')}
                    ${champ('pob', t.pdvSaisiePob, saisie.pob, 'maxlength="3" inputmode="numeric"')}
                    ${champ('couleur', t.pdvSaisieCouleur, saisie.couleur, 'maxlength="40"')}
                    ${champ('pilote', t.pdvSaisiePilote, saisie.pilote, 'maxlength="40"')}
                </div>
                <div class="pdv-plans"></div>
            </div>
            <div class="modal-footer">
                <button class="btn-secondary" data-fermer>${escapeHtml(t.pdvFermer)}</button>
                <a class="btn-primary pdv-sofia" href="${SOFIA_URL}" target="_blank" rel="noopener noreferrer">${escapeHtml(t.pdvSofia)}</a>
            </div>
        </div>`;
    document.body.appendChild(modal);
    const plans = modal.querySelector('.pdv-plans');

    const nomDe = (c) => getAirportByICAO(c)?.name || c;
    const rendre = () => {
        plans.innerHTML = obl.map((tr, i) => {
            const r = construirePlanDeVol({ troncon: tr, plan: a.nav, eobtMs: eobts[i]?.ms, jourSur: eobts[i]?.jourSur, avion: { ...ac, registration: saisie.immat }, saisie, nomDe, coordsOf: _coordsOf, dernier: tr.fin === a.nav.waypoints.length - 1 });
            const ligne = (num, val, cleManquant = String(num)) => `<tr><th>${escapeHtml(t['pdvC' + num])}</th><td>${val
                ? `<code>${escapeHtml(val)}</code>` : ''}${r.manquants.includes(cleManquant) ? ` <span class="pdv-manque">${escapeHtml(t.pdvACompleter)}</span>` : ''}</td></tr>`;
            return `<section class="pdv-plan">
                <h3>${escapeHtml(_fill(t.pdvTroncon, { i: i + 1, n: obl.length, dep: tr.dep, dest: tr.dest }))}</h3>
                <p class="pdv-motif">${escapeHtml(motifTroncon(tr))}</p>
                <label class="pdv-champ">${escapeHtml(t.pdvEobtSuivant)}<input type="text" data-eobt="${i}" maxlength="4" inputmode="numeric" placeholder="HHMM" value="${escapeHtml(heures[i])}"></label>
                ${champJour(eobts[i], i, Date.now(), t)}
                <table class="pdv-cases">
                    ${ligne(7, r.cases[7])}${ligne(8, r.cases[8])}${ligne(9, r.cases[9])}${ligne(10, r.cases[10])}
                    ${ligne(13, r.cases[13])}${ligne(15, r.cases[15])}${ligne(16, r.cases[16])}${ligne(18, r.cases[18])}
                    <tr><th>${escapeHtml(t.pdvC19)}</th><td>${r.cases[19] ? `<code>${escapeHtml(r.cases[19])}</code>` : ''}${r.manquants.some(m => m.startsWith('19')) ? ` <span class="pdv-manque">${escapeHtml(t.pdvACompleter)}</span>` : ''}</td></tr>
                </table>
                ${r.firInconnue ? `<p class="pdv-manque-note">${escapeHtml(t.pdvFirInconnue)}</p>` : ''}
                <pre class="pdv-message">${escapeHtml(r.message)}</pre>
                <button type="button" class="btn-secondary pdv-copier" data-i="${i}">${escapeHtml(t.pdvCopier)}</button>
            </section>`;
        }).join('');
        plans.querySelectorAll('.pdv-copier').forEach(b => b.addEventListener('click', async () => {
            const txt = b.previousElementSibling?.textContent || '';
            try { await navigator.clipboard.writeText(txt); b.textContent = t.pdvCopie; } catch { /* presse-papiers refusé */ }
        }));
    };
    rendre();

    modal.addEventListener('input', (e) => {
        const cle = e.target.dataset?.pdv;
        if (cle) {
            saisie[cle] = e.target.value.trim();
            _ecrireAvion(ac, { immat: saisie.immat, type: saisie.type, equip: saisie.equip, couleur: saisie.couleur, pilote: saisie.pilote, pob: saisie.pob });
            const pos = e.target.selectionStart;
            rendre();
            e.target.focus(); e.target.setSelectionRange?.(pos, pos);
            return;
        }
        const { eobt, jour } = e.target.dataset || {}, i = eobt ?? jour;
        if (i != null) {
            if (jour != null) jours[+i] = Number(e.target.value) || null; else heures[+i] = e.target.value;
            eobts = dater();
            const pos = e.target.selectionStart;
            rendre();
            const el = plans.querySelector(`[data-${jour != null ? 'jour' : 'eobt'}="${i}"]`);
            el?.focus(); el?.setSelectionRange?.(pos, pos);
        }
    });
    const fermer = () => { modal.remove(); document.removeEventListener('keydown', echap); };
    const echap = (e) => { if (e.key === 'Escape') fermer(); };
    document.addEventListener('keydown', echap);
    modal.addEventListener('click', (e) => { if (e.target === modal || e.target.closest('[data-fermer]')) fermer(); });
    window.lucide?.createIcons?.({ root: modal });
    modal.querySelector('[data-pdv="type"]')?.focus();
}

// Passage de frontière marqué sur la carte régionale, sur la route dessinée (route-weather.js).
let _marques = [];
async function _marquerCarte() {
    const map = getRegisteredMap();
    _marques.forEach(m => m.remove());
    _marques = [];
    const pts = window.__routePts;
    if (!map || !Array.isArray(pts) || pts.length < 2 || typeof L === 'undefined') return;
    const data = await loadFrontieres();
    if (!data || window.__routePts !== pts) return;
    const t = _t();
    for (const p of passagesFrontieres(pts.map(([lat, lon]) => ({ lat, lon })), data)) {
        const de = p.pays[0], vers = p.pays[1];
        const txt = _fill(t.pdvCarte, { de: _pays(de, t), vers: _pays(vers, t) });
        _marques.push(L.marker([p.lat, p.lon], {
            // Fanion planté au point de passage, décalé en haut à droite : une agglomération à cheval sur la
            // frontière (Halluin–Menin) a son repère au même endroit.
            icon: L.divIcon({ className: 'pdv-marque', iconSize: [22, 22], iconAnchor: [-4, 26], html: '<span aria-hidden="true">⚑</span>' }),
            keyboard: false, title: txt, alt: txt, zIndexOffset: 800,
        }).bindTooltip(escapeHtml(txt), { direction: 'top', offset: [0, -10] }).addTo(map));
    }
}
if (typeof document !== 'undefined') {
    document.addEventListener('route-drawn', () => { _marquerCarte().catch(() => {}); });
    // Module chargé après le premier dessin de la route : marquer tout de suite.
    _marquerCarte().catch(() => {});
}
