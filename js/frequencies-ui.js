import { state, escapeHtml } from './core.js';
import { getAirportByICAO, initAirportsDB } from './ui-module.js';
import { getVacLink } from './atc-info.js';
import { makeCollapsible } from './collapsible.js';
import { loadFreqSources, getAirportFreqs, getSiaAirac, parseAtisTel } from './freq-sia.js';
import { loadSiaAux, getSiaAirfield, getSiaRunways, getSiaAuxAirac } from './sia-data.js';
import { hasVac, openVac } from './vac-viewer.js';
import { loadIcarusIndex, icarusEntry } from './icarus.js';
import { getDeclinationForIcao } from './magvar.js';
import { getFlightMode } from './flight-mode.js';
export async function showFrequenciesWidget(icao) {
    const freqContainer = document.getElementById('frequencies-widget');
    const terrainContainer = document.getElementById('airfield-widget');
    if (!freqContainer || !terrainContainer) return;

    if (!icao) {
        freqContainer.style.display = 'none';
        terrainContainer.style.display = 'none';
        return;
    }
    const [, aux] = await Promise.all([
        loadFreqSources(),
        loadSiaAux().catch(() => null),
        initAirportsDB().catch(() => {}),
        loadIcarusIndex().catch(() => null),
    ]);
    const apt = getAirportByICAO(icao);
    const { source, freqs } = getAirportFreqs(icao, apt?.frequencies);
    const sia = aux ? getSiaAirfield(icao) : null;
    const vac = getVacLink(icao);

    const isFr = state.lang === 'fr';
    const ident = identityRows(icao, apt, sia, isFr);
    const runways = runwayRows(icao, apt, sia);
    const avecCarte = await hasVac(icao).catch(() => false);
    const icarus = icarusEntry(icao);
    let dest = null;
    if (getFlightMode() === 'nav') {
        const d = ((document.getElementById('route-to-input')?.value || '').trim().toUpperCase())
            || (state.route?.length ? String(state.route[state.route.length - 1]).toUpperCase() : '');
        if (/^[A-Z][A-Z0-9]{3}$/.test(d) && d !== icao) dest = d;
    }
    let apt2 = null, sia2 = null, vac2 = null, avecCarte2 = false, icarus2 = null, freqs2 = [], source2 = null;
    if (dest) {
        apt2 = getAirportByICAO(dest);
        ({ source: source2, freqs: freqs2 } = getAirportFreqs(dest, apt2?.frequencies));
        sia2 = aux ? getSiaAirfield(dest) : null;
        vac2 = getVacLink(dest);
        avecCarte2 = await hasVac(dest).catch(() => false);
        icarus2 = icarusEntry(dest);
    }
    const freqBlocks = [];
    if (freqs.length) freqBlocks.push({ freqs, source, title: isFr ? 'Fréquences' : 'Frequencies' });
    if (freqs2.length) {
        if (freqBlocks.length) freqBlocks[0].title = isFr ? 'Fréquences de départ' : 'Frequencies — departure';
        freqBlocks.push({ freqs: freqs2, source: source2, title: isFr ? 'Fréquences d\u2019arrivée' : 'Frequencies — arrival' });
    }
    if (freqBlocks.length) {
        const body = makeCollapsible(freqContainer, isFr ? 'Fréquences' : 'Frequencies', 'headset');
        renderFrequencies(body, freqBlocks, isFr);
        freqContainer.style.display = 'block';
    } else {
        freqContainer.style.display = 'none';
    }
    const blocks = [{ icao, ident, runways, sia, vac, avecCarte, icarus, title: isFr ? 'Info terrain' : 'Airfield info' }];
    if (dest) {
        const ident2 = identityRows(dest, apt2, sia2, isFr);
        const runways2 = runwayRows(dest, apt2, sia2);
        if (ident2.length || runways2.length || sia2?.horAts || sia2?.tel || sia2?.horAvt || avecCarte2 || !!vac2 || icarus2) {
            blocks[0].title = isFr ? 'Info terrain de départ' : 'Airfield info — departure';
            blocks.push({ icao: dest, ident: ident2, runways: runways2, sia: sia2, vac: vac2, avecCarte: avecCarte2, icarus: icarus2, title: isFr ? 'Info terrain d\u2019arrivée' : 'Airfield info — arrival' });
        }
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
function identityRows(icao, apt, sia, isFr) {
    const rows = [];
    const elevFt = Number.isFinite(sia?.elevFt) ? sia.elevFt : apt?.elevation;
    if (Number.isFinite(elevFt)) rows.push({ l: isFr ? 'Alt. terrain' : 'Field elevation', v: `${elevFt} ft`, mono: true });
    let dec = Number.isFinite(sia?.magVar) ? sia.magVar : getDeclinationForIcao(icao);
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
            OFF: isFr ? 'Fermé (OFF)' : 'Closed (OFF)',
        };
        if (STATUTS[sia.statut]) rows.push({ l: isFr ? 'Statut' : 'Status', v: STATUTS[sia.statut] });
    } else if (apt?.country) {
        rows.push({ l: isFr ? 'Pays' : 'Country', v: apt.country });
    }
    return rows;
}
function runwayRows(icao, apt, sia) {
    const rows = [];
    const surfWorld = (code) => {
        const s = String(code || '').toUpperCase();
        if (/ASP|CONC|BITU|PEM/.test(s)) return 'revêtue';
        if (/GRS|GRASS/.test(s)) return 'herbe';
        if (/GRV|DIRT|EARTH/.test(s)) return 'non revêtue';
        return s || '';
    };

    const siaRw = getSiaRunways(icao);
    if (siaRw?.length) {
        for (const r of siaRw) {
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

function freqBlockHtml({ freqs, source, title }, isFr) {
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
        return `<div style="display:flex; flex-direction:column; gap:1px; padding:6px 12px; background:${isPrimary ? 'rgba(56,189,248,0.08)' : 'rgba(255,255,255,0.03)'}; border-radius:6px; border-left:3px solid ${isPrimary ? 'var(--c-info)' : 'rgba(148,163,184,0.3)'};">
            <div style="display:flex; align-items:center; gap:10px;">
                <span style="font-family:'DM Mono',monospace; font-size:13.5px; font-weight:700; color:${isPrimary ? 'var(--c-info)' : 'var(--text-color)'}; min-width:70px;">${freqStr}</span>
                ${f.type ? `<span style="font-size:max(var(--fs-min, 0px), 10px); background:rgba(255,255,255,0.08); color:var(--text-muted); padding:2px 7px; border-radius:3px; font-weight:700; letter-spacing:0.5px; min-width:40px; text-align:center;">${escapeHtml(f.type)}</span>` : ''}
                <span style="font-size:12px; color:var(--text-muted); flex:1;">${escapeHtml(f.name || '')}</span>
                ${hor ? `<span title="${escapeHtml(HOR_CODES[f.hor] || (isFr ? 'Code horaire eAIP — détail dans le complément AIP' : 'eAIP schedule code — see AIP supplement'))}" style="font-size:max(var(--fs-min, 0px), 10px); font-weight:700; font-family:'DM Mono',monospace; color:var(--text-muted); border:1px solid var(--border-color); border-radius:4px; padding:1px 6px;">${hor}</span>` : ''}
            </div>
            ${(rem || atisTel) ? `<div title="${escapeHtml(rem)}" style="font-size:max(var(--fs-min, 0px), 11px); color:var(--text-muted); line-height:1.45; padding-left:80px; display:flex; align-items:center; flex-wrap:wrap; gap:2px 8px;">${atisTel ? `<a href="tel:${escapeHtml(atisTel.href)}" title="${isFr ? 'Appeler l’ATIS' : 'Call ATIS'}" style="display:inline-flex; align-items:center; gap:4px; color:var(--primary); text-decoration:none;">
                <i data-lucide="phone" style="width:10px;height:10px;"></i>
                <span style="font-family:'DM Mono',monospace; font-size:12px; font-weight:600;">${escapeHtml(atisTel.display)}</span>
            </a>` : ''}${remText ? `<span>${escapeHtml(remShort)}</span>` : ''}</div>` : ''}
        </div>`;
    };

    const primary = freqs.filter(f => f.primary);
    const others = freqs.filter(f => !f.primary);

    let html = `<div class="dash-title" style="margin-bottom:10px;">
        <i data-lucide="radio-tower" class="icon-sm"></i>
        <span>${escapeHtml(title)}</span>
    </div>
    <div style="display:flex; flex-direction:column; gap:5px;">`;
    primary.forEach(f => { html += freqRow(f); });
    others.forEach(f => { html += freqRow(f); });
    html += `</div>`;

    html += `<div style="font-size:max(var(--fs-min, 0px), 10.5px); color:var(--text-muted); margin-top:8px;">
        <i data-lucide="info" style="width:11px;height:11px;vertical-align:middle;"></i>
        ${freqSourceNote(source, isFr)}
    </div>`;

    return html;
}
function freqSourceNote(source, isFr) {
    const airac = getSiaAirac();
    if (source === 'overrides') return isFr ? 'Fréquences : corrections manuelles' : 'Frequencies: manual corrections';
    if (source === 'sia') {
        return isFr
            ? `Fréquences : SIA · eAIP France${airac ? ' (AIRAC ' + airac + ')' : ''}`
            : `Frequencies: SIA French AIP${airac ? ' (AIRAC ' + airac + ')' : ''}`;
    }
    return isFr ? 'Fréquences : OpenAIP' : 'Frequencies: OpenAIP';
}
function subsection(icon, label, innerHtml, isFr) {
    return `<div class="card-ss">
        <button type="button" class="ss-head" title="${isFr ? 'Afficher/masquer' : 'Toggle'}">
            <i data-lucide="${icon}" style="width:12px;height:12px;"></i>
            <span style="flex:1;text-align:left;">${escapeHtml(label)}</span>
            <i data-lucide="chevron-down" class="ss-chev" style="width:13px;height:13px;transition:transform .15s;"></i>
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
    });

    container.querySelectorAll('[data-vac-open]').forEach(btn => {
        btn.addEventListener('click', function () {
            this.disabled = true;
            openVac(this.dataset.vacOpen).finally(() => { this.disabled = false; });
        });
    });
}

function terrainBlockHtml({ icao, ident, runways, sia, vac, avecCarte, icarus, title }, isFr) {
    let html = `<div class="dash-title" style="margin-bottom:10px;">
        <i data-lucide="id-card" class="icon-sm"></i>
        <span>${escapeHtml(title)}</span>
    </div>`;
    if (ident.length) {
        html += `<div style="display:flex; flex-direction:column; gap:2px;">` + ident.map(r =>
            `<div style="display:flex; align-items:baseline; flex-wrap:wrap; gap:4px 7px; padding:3px 0; font-size:12px;">
                <span style="color:var(--text-muted); white-space:nowrap;">${escapeHtml(r.l)} :</span>
                <span style="color:var(--text-color); font-weight:500;${r.mono ? " font-family:'DM Mono',monospace; font-size:13px;" : ''}">${escapeHtml(r.v)}</span>
            </div>`
        ).join('') + `</div>`;
    }
    if (runways.length) {
        html += `<div style="display:flex; flex-direction:column; gap:4px; margin-top:6px;">`;
        for (const r of runways) {
            const dims = [r.lenM != null ? `${r.lenM}` : null, r.widM != null ? `${r.widM}` : null].filter(Boolean).join(' × ');
            html += `<div style="display:flex; align-items:baseline; flex-wrap:wrap; gap:2px 10px; padding:5px 10px; background:rgba(255,255,255,0.03); border-radius:6px;">
                <span style="font-family:'DM Mono',monospace; font-size:13px; font-weight:700; color:var(--text-color); min-width:58px;">${escapeHtml(r.d)}${r.main ? ' ★' : ''}</span>
                ${r.cap != null ? `<span style="font-family:'DM Mono',monospace; font-size:13px; color:var(--text-muted); min-width:74px;">${String(r.cap).padStart(3, '0')}°${sia ? (isFr ? ' vrai' : ' true') : ''}</span>` : ''}
                ${dims ? `<span style="font-family:'DM Mono',monospace; font-size:13px; color:var(--text-color); font-weight:500;">${dims} m</span>` : ''}
                <span style="font-size:12px; color:var(--text-muted); margin-left:auto; text-align:right;">
                    ${r.surf ? escapeHtml(r.surf) : ''}${r.surf && r.thr ? ' · ' : ''}${r.thr ? `${isFr ? 'seuils' : 'thr.'} <span style="font-family:'DM Mono',monospace;">${escapeHtml(r.thr)}</span>` : ''}
                </span>
            </div>`;
        }
        html += `</div>`;
        html += `<div style="font-size:max(var(--fs-min, 0px), 10.5px); color:var(--text-muted); margin-top:3px;">${isFr ? '★ piste principale · caps et dimensions officiels SIA' : '★ main runway · official SIA data'}</div>`;
    }
    if (sia?.horAts || sia?.tel) {
        let inner = '';
        if (sia?.horAtsCode) inner += `<span style="display:inline-block; font-size:max(var(--fs-min, 0px), 10px); background:rgba(56,189,248,0.15); color:var(--fg-info, var(--c-info)); padding:2px 7px; border-radius:3px; font-weight:700; font-family:'DM Mono',monospace;">${escapeHtml(sia.horAtsCode)}</span>`;
        if (sia?.horAts) inner += `<div style="${sia.horAtsCode ? 'margin-top:5px;' : ''}padding:7px 11px; border-left:3px solid rgba(148,163,184,0.3); border-radius:6px; font-size:12px; color:var(--text-muted); line-height:1.55;">${sia.horAts.map(l => escapeHtml(l)).join('<br>')}</div>`;
        if (sia?.tel) inner += `<a href="tel:${escapeHtml(sia.tel.replace(/\s/g, ''))}" style="display:flex; align-items:center; gap:7px; margin-top:6px; color:var(--primary); font-size:12.5px; font-weight:600; text-decoration:none;">
            <i data-lucide="phone" style="width:13px;height:13px;"></i>
            <span style="font-family:'DM Mono',monospace; font-size:13.5px;">${escapeHtml(sia.tel)}</span>
            <span style="color:var(--text-muted); font-weight:400; font-size:max(var(--fs-min, 0px), 11px);">${isFr ? '· exploitant' : '· operator'}</span></a>`;
        html += subsection('clock', isFr ? 'Horaires du service' : 'Service hours', inner, isFr);
    }
    if (sia?.horAvt) {
        const inner = `<div style="padding:7px 11px; border-left:3px solid rgba(148,163,184,0.3); border-radius:6px; font-size:12px; color:var(--text-muted); line-height:1.55;">${sia.horAvt.map(l => escapeHtml(l)).join('<br>')}</div>`;
        html += subsection('fuel', isFr ? 'Avitaillement' : 'Fuel', inner, isFr);
    }
    if (avecCarte) {
        html += `<button data-vac-open="${escapeHtml(icao)}"
            style="display:flex; align-items:center; gap:8px; margin-top:10px; width:100%; padding:9px 12px; background:rgba(56,189,248,0.08); border:1px solid rgba(56,189,248,0.25); border-radius:6px; color:var(--primary-text, var(--primary)); font-size:12.5px; font-weight:600; cursor:pointer; transition:background 0.15s;"
            onmouseover="this.style.background='rgba(56,189,248,0.15)'"
            onmouseout="this.style.background='rgba(56,189,248,0.08)'">
            <i data-lucide="map" style="width:14px;height:14px;"></i>
            <span>${isFr ? 'Carte VAC · Atterrissage à vue' : 'VAC · Visual approach'}</span>
            <span style="margin-left:auto; font-size:max(var(--fs-min, 0px), 10px); color:var(--text-muted); font-weight:500;">${isFr ? 'lisible hors ligne' : 'works offline'}</span>
        </button>`;
    } else if (vac) {
        html += `<a href="${escapeHtml(vac.url)}" target="_blank" rel="noopener noreferrer"
            style="display:flex; align-items:center; gap:8px; margin-top:10px; padding:9px 12px; background:rgba(56,189,248,0.08); border:1px solid rgba(56,189,248,0.25); border-radius:6px; text-decoration:none; color:var(--primary); font-size:12.5px; font-weight:600; transition:background 0.15s;"
            onmouseover="this.style.background='rgba(56,189,248,0.15)'"
            onmouseout="this.style.background='rgba(56,189,248,0.08)'">
            <i data-lucide="map" style="width:14px;height:14px;"></i>
            <span>${escapeHtml(isFr ? vac.labelFr : vac.labelEn)}</span>
            ${vac.country ? `<span style="margin-left:auto; font-size:max(var(--fs-min, 0px), 10px); color:var(--text-muted); font-weight:500;">${escapeHtml(vac.country)}</span>` : ''}
            <i data-lucide="external-link" style="width:11px;height:11px;color:var(--text-muted);"></i>
        </a>`;
    }
    if (icarus?.url) {
        html += `<a href="${escapeHtml(icarus.url)}" target="_blank" rel="noopener noreferrer"
            style="display:flex; align-items:center; gap:8px; margin-top:6px; width:100%; box-sizing:border-box; padding:9px 12px; background:rgba(56,189,248,0.08); border:1px solid rgba(56,189,248,0.25); border-radius:6px; text-decoration:none; color:var(--primary); font-size:12.5px; font-weight:600; transition:background 0.15s;"
            onmouseover="this.style.background='rgba(56,189,248,0.15)'"
            onmouseout="this.style.background='rgba(56,189,248,0.08)'">
            <i data-lucide="shield-alert" style="width:14px;height:14px;"></i>
            <span>${isFr ? 'Fiche Icarus (FFA)' : 'ICARUS sheet (FFA)'}</span>
            <span style="margin-left:auto; font-size:max(var(--fs-min, 0px), 10px); color:var(--text-muted); font-weight:500;">${isFr ? 'menaces locales du terrain' : 'local airfield hazards'}</span>
            <i data-lucide="external-link" style="width:11px;height:11px;color:var(--text-muted);"></i>
        </a>`;
        html += `<div style="font-size:max(var(--fs-min, 0px), 10.5px); color:var(--text-muted); margin-top:4px;">
            <i data-lucide="info" style="width:11px;height:11px;vertical-align:middle;"></i>
            ${isFr
                ? 'Fiche ICARUS — FFA (Commission Prévention Sécurité) : complément non officiel, la VAC reste la référence. Lien sortant, aucune copie hébergée, © FFA.'
                : 'ICARUS sheet — FFA (Safety &amp; Prevention Committee): unofficial supplement, the VAC chart remains the reference. Outbound link, no copy hosted, © FFA.'}
        </div>`;
    }
    html += `<div style="font-size:max(var(--fs-min, 0px), 10.5px); color:var(--text-muted); margin-top:8px;">
        <i data-lucide="info" style="width:11px;height:11px;vertical-align:middle;"></i>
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
