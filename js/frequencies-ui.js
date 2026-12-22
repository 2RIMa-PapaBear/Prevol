import { state, escapeHtml, I18N } from './core.js';
import { getAirportByICAO, initAirportsDB } from './ui-module.js';
import { getVacLink } from './atc-info.js';
import { makeCollapsible, makeHeaderAccessible } from './collapsible.js';
import { loadFreqSources, getAirportFreqs, getSiaAirac, getVacFreqAirac, getBeFreqAirac, parseAtisTel } from './freq-sia.js';
import { loadSiaAux, getSiaAirfield, getSiaRunways, getSiaAuxAirac, airacCycleInfo } from './sia-data.js';
import { loadBeRunways, getBeRunways } from './runways-be.js';
import { hasVac, openVac } from './vac-viewer.js';
import { loadIcarusIndex, icarusEntry } from './icarus.js';
import { getDeclinationForIcao } from './magvar.js';
import { stopoverIcaos } from './takeoff-performance.js';
import { pistesFermeesPour } from './engine.js';
import { fermeturePiste, libelleNotamFermeture } from './runway-notam.js';
// Seul le dernier appel affiche : un appel plus ancien, encore en attente de ses données, ne doit pas
// réécrire le panneau avec les fréquences d'un autre terrain.
let _freqSeq = 0;
export async function showFrequenciesWidget(icao) {
    const freqContainer = document.getElementById('frequencies-widget');
    const terrainContainer = document.getElementById('airfield-widget');
    if (!freqContainer || !terrainContainer) return;
    const seq = ++_freqSeq;

    if (!icao) {
        freqContainer.style.display = 'none';
        terrainContainer.style.display = 'none';
        return;
    }
    const [, aux] = await Promise.all([
        loadFreqSources(),
        loadSiaAux().catch(() => null),
        loadBeRunways().catch(() => null),
        initAirportsDB().catch(() => {}),
        loadIcarusIndex().catch(() => null),
    ]);
    if (seq !== _freqSeq) return;
    const apt = getAirportByICAO(icao);
    const { source, freqs, recoupe } = getAirportFreqs(icao, apt?.frequencies);
    const sia = aux ? getSiaAirfield(icao) : null;
    const vac = getVacLink(icao);

    const isFr = state.lang === 'fr';
    const ident = identityRows(icao, apt, sia, isFr);
    const runways = runwayRows(icao, apt, sia);
    const avecCarte = await hasVac(icao).catch(() => false);
    if (seq !== _freqSeq) return;
    const icarus = icarusEntry(icao);
    // Terrains du vol : départ, étapes posées, arrivée, dégagement (mode navigation).
    const others = [];
    // Mode affiché lu sur la page, sans importer flight-mode.js : cet import fermait le cycle
    // flight-mode → regional-map → flight-planner-ui → frequencies-ui → flight-mode.
    if (document.body.classList.contains('mode-nav')) {
        const ok = (c) => /^[A-Z][A-Z0-9]{3}$/.test(c);
        const dest = ((document.getElementById('route-to-input')?.value || '').trim().toUpperCase())
            || (state.route?.length ? String(state.route[state.route.length - 1]).toUpperCase() : '');
        const vus = new Set([icao]);
        const add = (c, role) => { if (ok(c) && !vus.has(c)) { vus.add(c); others.push({ code: c, role }); } };
        for (const c of stopoverIcaos(state.route, state.routePoses)) add(c, 'stop');
        add(dest, 'dest');
        add(String(state.diversionIcao || '').toUpperCase(), 'div');
    }
    const ROLE = {
        dep: isFr ? ['Fréquences de départ', 'Info terrain de départ'] : ['Frequencies — departure', 'Airfield info — departure'],
        stop: isFr ? ['Fréquences d\u2019étape', 'Info terrain d\u2019étape'] : ['Frequencies — stopover', 'Airfield info — stopover'],
        dest: isFr ? ['Fréquences d\u2019arrivée', 'Info terrain d\u2019arrivée'] : ['Frequencies — arrival', 'Airfield info — arrival'],
        div: isFr ? ['Fréquences du dégagement', 'Info terrain du dégagement'] : ['Frequencies — alternate', 'Airfield info — alternate'],
    };
    const titre = (role, code, i) => others.length
        ? `${ROLE[role][i]} · ${code}`
        : (i ? (isFr ? 'Info terrain' : 'Airfield info') : (isFr ? 'Fréquences' : 'Frequencies'));
    const freqBlocks = [];
    // Chaque terrain du vol garde son bloc, même sans fréquence connue : un terrain absent du cadre
    // passerait pour un oubli. Terrain consulté seul et sans fréquence : pas de cadre.
    if (freqs.length || others.length) freqBlocks.push({ freqs, source, recoupe, title: titre('dep', icao, 0) });
    const blocks = [{ icao, ident, runways, sia, vac, avecCarte, icarus, title: titre('dep', icao, 1) }];
    for (const { code, role } of others) {
        const a2 = getAirportByICAO(code);
        const f2 = getAirportFreqs(code, a2?.frequencies);
        freqBlocks.push({ freqs: f2.freqs, source: f2.source, recoupe: f2.recoupe, title: titre(role, code, 0) });
        const s2 = aux ? getSiaAirfield(code) : null;
        blocks.push({
            icao: code, ident: identityRows(code, a2, s2, isFr), runways: runwayRows(code, a2, s2), sia: s2,
            vac: getVacLink(code), avecCarte: await hasVac(code).catch(() => false), icarus: icarusEntry(code),
            title: titre(role, code, 1),
        });
    }
    if (seq !== _freqSeq) return;
    if (freqBlocks.length) {
        const body = makeCollapsible(freqContainer, isFr ? 'Fréquences' : 'Frequencies', 'headset');
        renderFrequencies(body, freqBlocks, isFr);
        freqContainer.style.display = 'block';
    } else {
        freqContainer.style.display = 'none';
    }
    const hasData = (b) => b.ident.length || b.runways.length || b.sia?.horAts || b.sia?.tel || b.sia?.horAvt || b.avecCarte || !!b.vac || !!b.icarus;
    const shown = blocks.filter(hasData);
    if (shown.length) {
        const body = makeCollapsible(terrainContainer, isFr ? 'Info terrain' : 'Airfield info', 'tower-control');
        renderTerrain(body, shown, isFr);
        terrainContainer.style.display = 'block';
    } else {
        terrainContainer.style.display = 'none';
    }
}
export function identityRows(icao, apt, sia, isFr) {
    const rows = [];
    const elevFt = Number.isFinite(sia?.elevFt) ? sia.elevFt : apt?.elevation;
    if (Number.isFinite(elevFt)) rows.push({ l: isFr ? 'Alt. terrain' : 'Field elevation', v: `${elevFt} ft`, mono: true });
    const dec = Number.isFinite(sia?.magVar) ? sia.magVar : getDeclinationForIcao(icao, apt);
    if (Number.isFinite(dec)) {
        const deg = Math.abs(dec) >= 10 ? Math.abs(dec).toFixed(0) : Math.abs(dec).toFixed(1);
        rows.push({ l: isFr ? 'Déclinaison' : 'Variation', v: `${deg}° ${dec >= 0 ? 'E' : 'W'}${sia?.magVarYear ? ` (${sia.magVarYear})` : ''}`, mono: true });
    }

    if (sia) {
        const t = [sia.vfr === true && 'VFR', sia.ifr === true && 'IFR'].filter(Boolean);
        if (t.length === 2) rows.push({ l: isFr ? 'Ouvert aux vols' : 'Open to traffic', v: t.join(' · ') });
        else if (t.length === 1 && t[0] === 'VFR') rows.push({ l: isFr ? 'Ouvert aux vols' : 'Open to traffic', v: isFr ? 'VFR uniquement' : 'VFR only' });
        else if (t.length === 1) rows.push({ l: isFr ? 'Ouvert aux vols' : 'Open to traffic', v: t[0] });

        const STATUTS = {
            CAP: isFr ? 'Ouvert à la circulation aérienne publique' : 'Open to public air traffic',
            RST: isFr ? 'Usage restreint' : 'Restricted use',
            PRV: isFr ? 'Usage privé' : 'Private use',
            MIL: isFr ? 'Militaire' : 'Military',
            OFF: isFr ? '⚠ Fermé (OFF) : vérifiez la carte VAC et les NOTAM' : '⚠ Closed (OFF): check the VAC chart and NOTAMs',
        };
        // Terrain fermé : ligne en rouge, pas une ligne d'identité ordinaire (audit du 06/12/2026).
        if (STATUTS[sia.statut]) rows.push({ l: isFr ? 'Statut' : 'Status', v: STATUTS[sia.statut], alerte: sia.statut === 'OFF' });
    } else if (apt?.country) {
        rows.push({ l: isFr ? 'Pays' : 'Country', v: apt.country });
    }
    return rows;
}
function runwayRows(icao, apt, sia) {
    const rows = runwayRowsBrutes(icao, apt, sia);
    const fermees = pistesFermeesPour(icao);
    for (const r of rows) r.fermeture = fermeturePiste(r.d, fermees);
    return rows;
}
function runwayRowsBrutes(icao, apt, sia) {
    const rows = [];
    const fr = state.lang === 'fr';
    const surfWorld = (code) => {
        const s = String(code || '').toUpperCase();
        if (/ASP|CONC|BITU|PEM/.test(s)) return fr ? 'revêtue' : 'paved';
        if (/GRS|GRASS/.test(s)) return fr ? 'herbe' : 'grass';
        if (/GRV|DIRT|EARTH/.test(s)) return fr ? 'non revêtue' : 'unpaved';
        return s || '';
    };

    const siaRw = getSiaRunways(icao);
    // Belgique et Luxembourg : AIP belge (AD 2.12), même format que le SIA.
    const beRw = siaRw?.length ? null : getBeRunways(icao);
    const officielles = siaRw?.length ? siaRw : beRw;
    if (officielles?.length) {
        rows.source = siaRw?.length ? 'sia' : 'be';
        rows.releve = !siaRw?.length && officielles.some(r => r.releve === 'satellite');
        for (const r of officielles) {
            rows.push({
                d: r.d,
                cap: Number.isFinite(r.brg) ? Math.round(r.brg) : null,
                lenM: r.len, widM: r.wid || null,
                surf: r.surf || '',
                main: !!r.main,
                thr: (r.t1 && r.t2 && Number.isFinite(r.t1.altFt) && Number.isFinite(r.t2.altFt))
                    ? `${r.t1.altFt}/${r.t2.altFt} ft` : null,
            });
        }
        return rows;
    }

    rows.source = /^E[BL][A-Z]{2}$/.test(String(icao || '').toUpperCase()) ? 'ourairports' : 'openaip';
    for (const str of (apt?.runways || [])) {
        const m = String(str).match(/^(\w+)\s*\((\d+)°\)\s*\/\s*(\w+)\s*\((\d+)°\)$/);
        const qfu1 = m?.[1], qfu2 = m?.[3];
        const lenFt = qfu1 && apt?.runwayLengths?.[qfu1] != null ? apt.runwayLengths[qfu1] : apt?.longestRunway;
        const surf = qfu1 && apt?.runwaySurfaces ? surfWorld(apt.runwaySurfaces[qfu1]) : '';
        rows.push({
            d: qfu1 && qfu2 ? `${qfu1}/${qfu2}` : String(str),
            cap: m ? +m[2] : null,
            lenM: Number.isFinite(lenFt) ? Math.round(lenFt * 0.3048) : null,
            widM: null, surf, main: false, thr: null,
        });
    }
    return rows;
}
function renderFrequencies(container, blocks, isFr) {
    let html = '';
    blocks.forEach((b, i) => {
        if (i) html += `<div class="af-dual-sep"></div>`;
        html += freqBlockHtml(b, isFr);
    });
    container.innerHTML = html;
    if (window.lucide) window.lucide.createIcons({ root: container });
}

function freqBlockHtml({ freqs, source, recoupe, title }, isFr) {
    const HOR_CODES = {
        H24: isFr ? 'Service permanent 24 h/24' : 'Continuous service',
        HO: isFr ? 'Service sur demande (hors horaires publiés)' : 'Service on request',
        HX: isFr ? 'Horaires variables (consulter le complément AIP)' : 'Variable hours',
        HJ: isFr ? 'Du lever au coucher du soleil' : 'Sunrise to sunset',
        HN: isFr ? 'Du coucher au lever du soleil' : 'Sunset to sunrise',
    };
    const freqRow = (f) => {
        const isPrimary = f.primary;
        const freqStr = f.freq.toFixed(3);
        const hor = f.hor || null;
        const rem = f.rem ? String(f.rem).trim() : '';
        const atisTel = rem && f.type === 'ATIS' ? parseAtisTel(rem) : null;
        const remText = atisTel?.rest || '';
        const remShort = remText.length > 92 ? remText.slice(0, 92).replace(/\s+\S*$/, '') + '…' : remText;
        return `<div style="display:flex; flex-direction:column; gap:1px; padding:6px 12px; background:${isPrimary ? 'rgb(var(--rgb-ciel) / 0.08)' : 'rgba(255,255,255,0.03)'}; border-radius:6px; border-left:3px solid ${isPrimary ? 'var(--c-info)' : 'rgba(148,163,184,0.3)'};">
            <div class="fq-row">
                <span style="font-family:'DM Mono',monospace; font-size:var(--fs-corps); font-weight:700; color:${isPrimary ? 'var(--c-info)' : 'var(--text-color)'}; min-width:70px;">${freqStr}</span>
                ${f.type ? `<span class="fq-type">${escapeHtml(f.type)}</span>` : ''}
                <span class="fq-name">${escapeHtml(f.name || (f.vac && f.type === 'A/A' ? (isFr ? 'Auto-information' : 'Self-announce') : ''))}</span>
                ${hor ? `<span title="${escapeHtml(HOR_CODES[f.hor] || (isFr ? 'Code horaire eAIP — détail dans le complément AIP' : 'eAIP schedule code — see AIP supplement'))}" class="fq-hor">${hor}</span>` : ''}
            </div>
            ${(rem || atisTel) ? `<div title="${escapeHtml(rem)}" class="fq-rem">${atisTel ? `<a href="tel:${escapeHtml(atisTel.href)}" title="${isFr ? 'Appeler l’ATIS' : 'Call ATIS'}" style="display:inline-flex; align-items:center; gap:4px; color:var(--primary); text-decoration:none;">
                <i data-lucide="phone" style="width:14px;height:14px;"></i>
                <span class="fq-tel-num">${escapeHtml(atisTel.display)}</span>
            </a>` : ''}${remText ? `<span>${escapeHtml(remShort)}</span>` : ''}</div>` : ''}
        </div>`;
    };

    const primary = freqs.filter(f => f.primary);
    const others = freqs.filter(f => !f.primary);

    let html = `<div class="dash-title fq-mb10">
        <i data-lucide="radio-tower" class="icon-sm"></i>
        <span>${escapeHtml(title)}</span>
    </div>
    <div class="fq-list">`;
    primary.forEach(f => { html += freqRow(f); });
    others.forEach(f => { html += freqRow(f); });
    html += `</div>`;

    html += `<div class="fq-note">
        <i data-lucide="info" style="width:14px;height:14px;vertical-align:middle;"></i>
        ${freqs.length ? freqSourceNote(source, recoupe, isFr)
            : (isFr ? 'Aucune fréquence connue pour ce terrain · consulter la carte d’aérodrome' : 'No frequency known for this airfield · check the aerodrome chart')}
    </div>`;

    return html;
}
// `recoupe` : 'accord' quand la fréquence du terrain publiée dans l'AIP figure aussi sur sa carte VAC,
// 'ecart' quand les deux publications ne donnent pas la même, 'vac' quand la carte est la seule source.
function freqSourceNote(source, recoupe, isFr) {
    const airac = getSiaAirac();
    if (source === 'overrides') return isFr ? 'Fréquences : corrections manuelles' : 'Frequencies: manual corrections';
    if (source === 'aip-be') {
        const cycle = getBeFreqAirac();
        const tr = I18N[state.lang] || I18N.fr;
        const perime = cycle && airacCycleInfo(cycle)?.expired
            ? ` <strong style="color:var(--fg-warn, var(--c-warn));">${tr.freqBePerime}</strong>` : '';
        return tr.freqSourceBe + (cycle ? ` (AIRAC ${cycle})` : '') + perime;
    }
    if (source === 'vac') {
        const cycle = getVacFreqAirac();
        return isFr
            ? `Fréquences : SIA · carte VAC du terrain${cycle ? ' (AIRAC ' + cycle + ')' : ''}`
            : `Frequencies: SIA · airfield VAC chart${cycle ? ' (AIRAC ' + cycle + ')' : ''}`;
    }
    if (source === 'sia') {
        // Hors ligne, la copie gardée d'un cycle expiré reste servie : la note le dit (audit du 06/12/2026).
        const perime = airac && airacCycleInfo(airac)?.expired
            ? ` <strong style="color:var(--fg-warn, var(--c-warn));">${isFr ? '· cycle AIRAC périmé, vérifiez sur l’AIP en vigueur' : '· expired AIRAC cycle, check the current AIP'}</strong>`
            : '';
        const base = (isFr
            ? `Fréquences : SIA · eAIP France${airac ? ' (AIRAC ' + airac + ')' : ''}`
            : `Frequencies: SIA French AIP${airac ? ' (AIRAC ' + airac + ')' : ''}`) + perime;
        if (recoupe === 'accord') return base + (isFr ? ' · recoupées avec la carte VAC' : ' · cross-checked with the VAC chart');
        if (recoupe === 'ecart') {
            return `<strong style="color:var(--fg-warn, var(--c-warn));">${isFr
                ? 'Écart entre l’AIP et la carte VAC du terrain : les deux fréquences sont affichées, vérifiez avant le vol.'
                : 'AIP and the airfield VAC chart disagree: both frequencies are shown, check before the flight.'}</strong> ` + base;
        }
        return base;
    }
    return isFr ? 'Fréquences : OpenAIP' : 'Frequencies: OpenAIP';
}
function subsection(icon, label, innerHtml, isFr) {
    return `<div class="card-ss">
        <button type="button" class="ss-head" title="${isFr ? 'Afficher/masquer' : 'Toggle'}">
            <i data-lucide="${icon}" style="width:14px;height:14px;"></i>
            <span class="fq-btn-label">${escapeHtml(label)}</span>
            <i data-lucide="chevron-down" class="ss-chev" style="width:14px;height:14px;transition:transform .15s;"></i>
        </button>
        <div class="ss-body">${innerHtml}</div>
    </div>`;
}
function renderTerrain(container, blocks, isFr) {
    let html = '';
    blocks.forEach((b, i) => {
        if (i) html += `<div class="af-dual-sep"></div>`;
        html += terrainBlockHtml(b, isFr);
    });

    container.innerHTML = html;
    if (window.lucide) window.lucide.createIcons({ root: container });
    container.querySelectorAll('.ss-head').forEach(h => {
        h.addEventListener('click', () => h.parentElement.classList.toggle('open'));
        makeHeaderAccessible(h, h.parentElement);
    });

    container.querySelectorAll('[data-vac-open]').forEach(btn => {
        btn.addEventListener('click', function () {
            this.disabled = true;
            openVac(this.dataset.vacOpen).finally(() => { this.disabled = false; });
        });
    });
}

function terrainBlockHtml({ icao, ident, runways, sia, vac, avecCarte, icarus, title }, isFr) {
    let html = `<div class="dash-title fq-mb10">
        <i data-lucide="id-card" class="icon-sm"></i>
        <span>${escapeHtml(title)}</span>
    </div>`;
    if (ident.length) {
        html += `<div class="fq-ident">` + ident.map(r =>
            `<div class="fq-ident-row">
                <span class="fq-ident-key">${escapeHtml(r.l)} :</span>
                <span style="color:${r.alerte ? 'var(--c-bad)' : 'var(--text-color)'}; font-weight:${r.alerte ? 700 : 500};${r.mono ? " font-family:'DM Mono',monospace; font-size:var(--fs-corps);" : ''}">${escapeHtml(r.v)}</span>
            </div>`
        ).join('') + `</div>`;
    }
    if (runways.length) {
        html += `<div class="fq-rwys">`;
        const trF = I18N[state.lang] || I18N.fr;
        for (const r of runways) {
            const dims = [r.lenM != null ? `${r.lenM}` : null, r.widM != null ? `${r.widM}` : null].filter(Boolean).join(' × ');
            const f = r.fermeture;
            const fermeLib = f ? (f.totale ? trF.rwyFermee : trF.rwyFermeeSeuil.replace('{qfu}', f.seuils.join('/'))).replace('{notam}', libelleNotamFermeture(f.refs)) : '';
            html += `<div class="fq-rwy${f ? ' fq-rwy-fermee' : ''}">
                <span class="fq-rwy-id">${escapeHtml(r.d)}${r.main ? ' ★' : ''}</span>
                ${r.cap != null ? `<span class="fq-rwy-cap">${String(r.cap).padStart(3, '0')}°${runways.source !== 'openaip' ? (isFr ? ' vrai' : ' true') : ''}</span>` : ''}
                ${dims ? `<span class="fq-rwy-dims">${dims} m</span>` : ''}
                <span class="fq-rwy-meta">
                    ${r.surf ? escapeHtml(r.surf) : ''}${r.surf && r.thr ? ' · ' : ''}${r.thr ? `${isFr ? 'seuils' : 'thr.'} <span class="fq-mono">${escapeHtml(r.thr)}</span>` : ''}
                </span>
                ${f ? `<span class="fq-rwy-ferme"><i data-lucide="alert-octagon" style="width:14px;height:14px;"></i>${escapeHtml(fermeLib)}</span>` : ''}
            </div>`;
        }
        html += `</div>`;
        const trR = I18N[state.lang] || I18N.fr;
        if (runways.some(r => r.fermeture)) html += `<div class="fq-rwy-note fq-rwy-note-fermee">${trR.rwyFermeeNote}</div>`;
        html += `<div class="fq-rwy-note">${({ sia: trR.rwyNoteSia, be: trR.rwyNoteBe, ourairports: trR.rwyNoteOurairports })[runways.source] || trR.rwyNoteOpenaip}${runways.releve ? ` · ${trR.rwyNoteReleve}` : ''}</div>`;
    }
    if (sia?.horAts || sia?.tel) {
        let inner = '';
        if (sia?.horAtsCode) inner += `<span class="fq-hor-ats">${escapeHtml(sia.horAtsCode)}</span>`;
        if (sia?.horAts) inner += `<div style="${sia.horAtsCode ? 'margin-top:5px;' : ''}padding:7px 11px; border-left:3px solid rgba(148,163,184,0.3); border-radius:6px; font-size:var(--fs-legende); color:var(--text-muted); line-height:1.55;">${sia.horAts.map(l => escapeHtml(l)).join('<br>')}</div>`;
        if (sia?.tel) inner += `<a href="tel:${escapeHtml(sia.tel.replace(/\s/g, ''))}" class="fq-tel">
            <i data-lucide="phone" style="width:14px;height:14px;"></i>
            <span class="fq-tel-val">${escapeHtml(sia.tel)}</span>
            <span class="fq-tel-role">${isFr ? '· exploitant' : '· operator'}</span></a>`;
        html += subsection('clock', isFr ? 'Horaires du service' : 'Service hours', inner, isFr);
    }
    if (sia?.horAvt) {
        const inner = `<div class="fq-avt">${sia.horAvt.map(l => escapeHtml(l)).join('<br>')}</div>`;
        html += subsection('fuel', isFr ? 'Avitaillement' : 'Fuel', inner, isFr);
    }
    if (avecCarte) {
        html += `<button data-vac-open="${escapeHtml(icao)}" class="fq-cta-btn">
            <i data-lucide="map" style="width:14px;height:14px;"></i>
            <span>${isFr ? 'Carte VAC · Atterrissage à vue' : 'VAC · Visual approach'}</span>
            <span class="fq-aside">${isFr ? 'lisible hors ligne' : 'works offline'}</span>
        </button>`;
    } else if (vac) {
        html += `<a href="${escapeHtml(vac.url)}" target="_blank" rel="noopener noreferrer" class="fq-cta-link">
            <i data-lucide="map" style="width:14px;height:14px;"></i>
            <span>${escapeHtml(isFr ? vac.labelFr : vac.labelEn)}</span>
            ${vac.country ? `<span class="fq-aside">${escapeHtml(vac.country)}</span>` : ''}
            <i data-lucide="external-link" style="width:14px;height:14px;color:var(--text-muted);"></i>
        </a>`;
    }
    if (icarus?.url) {
        html += `<a href="${escapeHtml(icarus.url)}" target="_blank" rel="noopener noreferrer" class="fq-cta-full">
            <i data-lucide="shield-alert" style="width:14px;height:14px;"></i>
            <span>${isFr ? 'Fiche Icarus (FFA)' : 'ICARUS sheet (FFA)'}</span>
            <span class="fq-aside">${isFr ? 'menaces locales du terrain' : 'local airfield hazards'}</span>
            <i data-lucide="external-link" style="width:14px;height:14px;color:var(--text-muted);"></i>
        </a>`;
        html += `<div class="fq-note-tight">
            <i data-lucide="info" style="width:14px;height:14px;vertical-align:middle;"></i>
            ${isFr
                ? 'Fiche ICARUS — FFA (Commission Prévention Sécurité) : complément non officiel, la VAC reste la référence. Lien sortant, aucune copie hébergée, © FFA.'
                : 'ICARUS sheet — FFA (Safety &amp; Prevention Committee): unofficial supplement, the VAC chart remains the reference. Outbound link, no copy hosted, © FFA.'}
        </div>`;
    }
    html += `<div class="fq-note">
        <i data-lucide="info" style="width:14px;height:14px;vertical-align:middle;"></i>
        ${terrainSourceNote(!!sia, isFr)}
    </div>`;

    return html;
}
function terrainSourceNote(hasSia, isFr) {
    const auxAirac = getSiaAuxAirac();
    return hasSia
        ? (isFr ? `infos terrain : SIA${auxAirac ? ' (AIRAC ' + auxAirac + ')' : ''}` : `field info: SIA${auxAirac ? ' (AIRAC ' + auxAirac + ')' : ''}`)
        : (isFr ? 'infos terrain : base embarquée' : 'field info: embedded database');
}
// Route, poses ou dégagement modifiés : les terrains affichés suivent le plan.
if (typeof document !== 'undefined') {
    let _rafraichir = null;
    const _suivrePlan = () => {
        clearTimeout(_rafraichir);
        _rafraichir = setTimeout(() => {
            if (state.requestedIcao && document.getElementById('airfield-widget')) showFrequenciesWidget(state.requestedIcao);
        }, 300);
    };
    window.addEventListener('navplan-changed', _suivrePlan);
    document.addEventListener('notams-updated', _suivrePlan);
    document.addEventListener('diversion-changed', _suivrePlan);
}
