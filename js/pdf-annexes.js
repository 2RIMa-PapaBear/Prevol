import { PAGE, INK, LINE, DARK, GREEN_INK, AMBER, GREEN, REDTX, SZ, entetePage, _setInk, _ajuste } from './pdf-commun.js';

export function drawNotamAnnex(doc, items, isFr = true) {
    if (!items?.length) return doc;
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const M = 28;
    const SZ_G = 8.5, SZ_B = 7.5;
    let y = 0;
    const _inkAnnex = () => doc.setTextColor(...INK);

    const newPage = () => { doc.addPage(); y = M; _inkAnnex(); };
    const need = (h) => { if (y + h > H - M) newPage(); };
    newPage();
    y = entetePage(doc, isFr ? 'NOTAM sélectionnés — dossier de vol' : 'Selected NOTAM — flight dossier') + 12;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5);
    doc.text(isFr ? 'Source : SOFIA-Briefing (SIA) — extrait du dossier NOTAM du plan' : 'Source: SOFIA-Briefing (SIA)', M, y);
    y += 14;

    let lastGrp = '';
    for (const n of items) {
        const grp = n._grp || '';
        if (grp !== lastGrp) {
            lastGrp = grp;
            need(18);
            doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ_G);
            _inkAnnex();
            doc.text(grp.toUpperCase(), M, y);
            y += 12;
        }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ_B);
        const title = (notamTitleLocal(n) + '  —  ' + notamPeriodLocal(n, isFr)).replace(/→/g, '-');
        const titleLines = doc.splitTextToSize(title, W - 2 * M) || [title];
        need(9 * titleLines.length + 12);
        for (const tl of titleLines) {
            doc.text(tl, M, y);
            y += 9;
        }
        doc.setFont('helvetica', 'normal');
        const body = notamBodyLocal(n);
        const lines = doc.splitTextToSize(body, W - 2 * M) || [];
        for (const l of lines) {
            need(10);
            doc.text(l, M, y);
            y += 8.5;
        }
        y += 7;
    }
    return doc;
}
function notamTitleLocal(n) {
    const q = n.qLine?.code23 || '';
    return `${n.series || ''} ${n.number || ''}/${String(n.year || '').slice(-2)}${q ? ' · ' + q : ''}`.trim();
}
function notamPeriodLocal(n, isFr) {
    const fmt = (iso) => {
        if (!iso) return '';
        const d = new Date(iso);
        const p = (x) => String(x).padStart(2, '0');
        return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}Z`;
    };
    // Validités SOFIA en UTC : « Z » après chaque heure qui ne l'a pas (comme notamPeriod, notam.js).
    const z = (v) => String(v || '').replace(/(\b\d{2}:\d{2})(?!\d|Z|\s*UTC)/g, '$1Z');
    let s = z(n.startValidityFormat) || fmt(n.startValidity);
    return `${s || '?'} → ${z(n.endValidityFormat) || fmt(n.endValidity) || '?'}${n.itemD ? ' (' + n.itemD.trim() + ')' : ''}`;
}
function notamBodyLocal(n) {
    return (n.multiLanguage && n.multiLanguage.itemE) || n.itemE || '';
}
export function vacPaysage(p) {
    return Number.isFinite(p?.w) && Number.isFinite(p?.h) && p.w > p.h * 1.05;
}
export function drawVacPages(doc, vacs, isFr = true) {
    for (const v of vacs || []) {
        const pages = v.pages || [];
        pages.forEach((p, i) => {
            const paysage = vacPaysage(p);
            const pw = paysage ? PAGE.h : PAGE.w, ph = paysage ? PAGE.w : PAGE.h;
            doc.addPage([pw, ph], paysage ? 'landscape' : 'portrait');
            const M = 16;
            const haut = entetePage(doc, `VAC · ${v.label}`, `${v.airac || ''} · ${isFr ? 'page' : 'p.'} ${i + 1}/${pages.length}`) + 6;
            const area = { x: M, y: haut, w: pw - 2 * M, h: ph - haut - M - 10 };
            const dim = Number.isFinite(p.w) && p.w > 0 && Number.isFinite(p.h) && p.h > 0;
            const w = dim ? p.w : area.w;
            const h = dim ? p.h : area.h;
            const sc = dim ? Math.min(area.w / w, area.h / h) : 1;
            try {
                doc.addImage(p.data, p.fmt || 'JPEG',
                    area.x + (area.w - w * sc) / 2, area.y + (area.h - h * sc) / 2, w * sc, h * sc);
            } catch (e) { console.warn('page VAC non insérée :', e.message); }
            doc.setFont('helvetica', 'normal'); doc.setFontSize(5.5);
            doc.setTextColor(100, 116, 139);
            doc.text(isFr ? 'Source : SIA — carte d’atterrissage à vue. Document d’aide à la préparation.'
                : 'Source: SIA — visual approach chart. Preparation aid.',
                pw / 2, ph - 4, { align: 'center' });
            doc.setTextColor(...INK);
        });
    }
}
export function drawFileCover(doc, d) {
    const W = PAGE.w, M = 28;
    const LVL = { ok: GREEN, warn: AMBER, danger: REDTX };
    doc.addPage();
    let y = 14.3;
    doc.setFillColor(...INK);
    doc.rect(16.4, y, W - 2 * 16.4, 24, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(255, 255, 255);
    doc.text(d.isFr ? 'Dossier de vol' : 'Flight file', W / 2, y + 16, { align: 'center' });
    y += 32;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(d.generatedLabel, W / 2, y, { align: 'center' });
    y += 16;
    doc.setFont('helvetica', 'bold'); _setInk(doc, INK);
    const titre = _ajuste(doc, String(d.routeLabel || '').replace(/→/g, '-'), W - 2 * M, 11, 8, 2);
    titre.lines.forEach((l, i) => doc.text(l, W / 2, y + i * (titre.size + 2), { align: 'center' }));
    y += 12 + (titre.lines.length - 1) * (titre.size + 2);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(d.aircraftLabel, W / 2, y, { align: 'center' });
    y += 20;
    for (const r of d.rows || []) {
        const c = LVL[r.status] || LINE;
        doc.setFillColor(...c);
        doc.circle(M + 3.5, y - 2.8, 3.2, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9); _setInk(doc, INK);
        doc.text(r.label, M + 13, y);
        if (r.ref) {
            doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
            doc.setTextColor(100, 116, 139);
            doc.text(r.ref, W - M, y, { align: 'right' });
        }
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
        doc.setTextColor(51, 65, 85);
        const { lines } = _ajuste(doc, r.detail || '', W - 2 * M - 13, 8, 8, 2);
        lines.forEach((l, i) => doc.text(l, M + 13, y + 10 + i * 9.5));
        y += 17 + (lines.length - 1) * 9.5;
        doc.setDrawColor(...LINE); doc.setLineWidth(0.3);
        doc.line(M, y, W - M, y);
        y += 10;
    }
    y += 6;
    if ((d.vac || []).length) {
        const h = 18 + d.vac.length * 11 + 14;
        doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
        doc.rect(M, y, W - 2 * M, h);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); _setInk(doc, INK);
        doc.text(d.isFr ? 'Cartes VAC' : 'VAC charts', M + 8, y + 13);
        let vy = y + 27;
        for (const v of d.vac) {
            const p2 = (n) => String(n).padStart(2, '0');
            const dt = v.ts ? new Date(v.ts) : null;
            const seen = dt
                ? `${p2(dt.getUTCDate())}/${p2(dt.getUTCMonth() + 1)} ${p2(dt.getUTCHours())}:${p2(dt.getUTCMinutes())}Z`
                : null;
            doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
            doc.text(v.icao, M + 8, vy);
            doc.setFont('helvetica', seen ? 'normal' : 'bold');
            if (seen) _setInk(doc, GREEN_INK);
            else doc.setTextColor(...AMBER);
            doc.text(seen
                ? (v.jointe
                    ? (d.isFr ? `consultée le ${seen} — jointe au dossier` : `viewed on ${seen} — attached`)
                    : (d.isFr ? `consultée le ${seen} (hors ligne disponible)` : `viewed on ${seen} (offline available)`))
                : (v.jointe
                    ? (d.isFr ? 'NON CONSULTÉE — jointe, à visualiser avant le vol' : 'NOT VIEWED — attached, open before flight')
                    : (d.isFr ? 'NON CONSULTÉE — à visualiser avant le vol' : 'NOT VIEWED — open before flight')),
                M + 40, vy);
            _setInk(doc, INK);
            vy += 11;
        }
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text((d.isFr ? 'Cycle AIRAC des cartes : ' : 'Charts AIRAC cycle: ') + (d.vacAirac || '—'), M + 8, vy + 2);
        y += h + 14;
    }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    const warn = d.isFr
        ? 'Document d\u2019aide à la préparation : chaque rubrique doit être vérifiée (vert) avant le vol. Ne remplace ni les sources officielles (SIA, SOFIA), ni le manuel de vol, ni le jugement du pilote. Le commandant de bord reste seul responsable de ses décisions.'
        : 'Preparation aid: every item should be verified (green) before flight. Does not replace official sources, the POH, or pilot judgment. The pilot-in-command remains solely responsible.';
    const lines = doc.splitTextToSize(warn, W - 2 * M);
    doc.text(lines, M, PAGE.h - 30 - lines.length * 8);
}
export function _metarSummary(raw, isFr) {
    const s = `${String(raw || '').split(/\s(?:RMK|NOSIG|BECMG|TEMPO)\b/)[0]} `;
    const out = [];
    const w = s.match(/\b(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS|KMH)\b/);
    if (w) {
        const k = w[4] === 'MPS' ? 1.94384 : w[4] === 'KMH' ? 1 / 1.852 : 1;
        const cv = x => k === 1 ? parseInt(x, 10) : Math.round(parseInt(x, 10) * k);
        out.push(`${isFr ? 'vent' : 'wind'} ${w[1] === 'VRB' ? (isFr ? 'variable' : 'variable') : w[1] + '\u00B0'} ${cv(w[2])} kt${w[3] ? (isFr ? ', rafales ' : ', gusts ') + cv(w[3]) : ''}`);
    }
    if (/CAVOK/.test(s)) out.push('CAVOK');
    else {
        const v = s.match(/\s(\d{4})\s/);
        if (v) out.push(`${isFr ? 'visibilité' : 'visibility'} ${+v[1] >= 9999 ? (isFr ? '10 km ou plus' : '10 km or more') : v[1] + ' m'}`);
        // « BKN010CB », « SCT030TCU » et la visibilité verticale « VV002 » sont lus : le résumé ne tait plus
        // la couche la plus dangereuse (audit du 06/12/2026).
        const clouds = [...s.matchAll(/\b(FEW|SCT|BKN|OVC)(\d{3})(CB|TCU)?\b/g)]
            .map(m => `${m[1]} ${+m[2] * 100} ft${m[3] ? ' ' + m[3] : ''}`);
        const vv = s.match(/\bVV(\d{3}|\/\/\/)/);
        if (vv) clouds.push(vv[1] === '///' ? (isFr ? 'ciel invisible (VV///)' : 'sky obscured (VV///)') : `VV ${+vv[1] * 100} ft`);
        if (clouds.length) out.push(clouds.join(', '));
    }
    const t = s.match(/\s(M?\d{2})\/(M?\d{2})\s/);
    if (t) out.push(`${isFr ? 'température' : 'temp'} ${t[1].replace('M', '-')}\u00B0C / ${isFr ? 'point de rosée' : 'dew point'} ${t[2].replace('M', '-')}\u00B0C`);
    const q = s.match(/\bQ(\d{4})\b/) || s.match(/\bA(\d{4})\b/);
    if (q) {
        const hpa = q[0][0] === 'A' ? Math.round(parseInt(q[1], 10) / 100 * 33.8639) : parseInt(q[1], 10);
        out.push(`QNH ${hpa} hPa`);
    }
    return out.join(' \u00B7 ');
}
export function drawWeatherPage(doc, d) {
    const W = PAGE.w, M = 28;
    const INNER = W - 2 * M;
    doc.addPage();

    let y = entetePage(doc, d.isFr ? 'Météo au dossier' : 'Weather at briefing') + 12;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text((d.isFr ? 'Messages chargés au moment de la génération — ' : 'Messages loaded at generation time — ') + d.generatedLabel, M, y);
    y += 16;

    const bande = (txt) => {
        doc.setFillColor(...DARK);
        doc.rect(M, y, INNER, 11, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(255, 255, 255);
        doc.text(String(txt).replace(/→/g, '-'), M + 5, y + 7.6);
        y += 21;
    };
    const brut = (titre, raw, note) => {
        const lignes = doc.splitTextToSize(String(raw || ''), INNER - 8);
        if (y + 10 + lignes.length * 8.6 > PAGE.h - M) { doc.addPage(); y = 30; }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); doc.setTextColor(71, 85, 105);
        doc.text(`${titre}${note ? ` (${note})` : ''}`.toUpperCase(), M + 2, y, { charSpace: 0.3 });
        y += 9;
        doc.setFont('courier', 'normal'); doc.setFontSize(7.5); _setInk(doc, INK);
        doc.text(lignes, M + 2, y);
        y += lignes.length * 8.6 + 5;
    };
    if (d.dep) {
        bande(d.dep.title);
        const l = doc.splitTextToSize(String(d.dep.raw || ''), INNER - 8);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); _setInk(doc, INK);
        doc.text(l, M + 2, y);
        y += l.length * 9.2 + 6;
        const dec = d.dep.decode ? doc.splitTextToSize(_metarSummary(d.dep.raw, d.isFr), INNER - 8) : [];
        if (dec.length) {
            doc.setFont('helvetica', 'italic'); doc.setFontSize(7);
            doc.setTextColor(71, 85, 105);
            doc.text(dec, M + 2, y);
            y += dec.length * 8.8 + 6;
        }
        if (d.dep.metarUsed) brut(d.isFr ? 'METAR utilisé pour le décollage' : 'METAR used for takeoff', d.dep.metarUsed);
        y += 12;
    }
    const nCharts = (d.terrains || []).filter(t => t.chart).length;
    const availImg = (PAGE.h - M) - y - nCharts * (21 + 12 + 14);
    const hFit = nCharts >= 2 ? Math.max(availImg / nCharts, 120) : Infinity;
    for (const t of d.terrains || []) {
        let ratio = Math.min(t.chartRatio || 0.4, 1.3);
        if (nCharts >= 2) ratio = Math.min(ratio, hFit / INNER);
        const h = INNER * ratio;
        if (t.chart && y + h + 14 > PAGE.h - M) {
            doc.addPage();
            y = 30;
        }
        bande(t.label);
        if (t.metarRaw) brut(d.isFr ? 'METAR utilisé (atterrissage)' : 'METAR used (landing)', t.metarRaw, t.metarNote);
        if (t.tafRaw) brut('TAF', t.tafRaw, t.note);
        if (t.chart && y + h + 14 > PAGE.h - M) {
            doc.addPage();
            y = 30;
        }
        if (t.chart) {
            try {
                doc.addImage(t.chart, t.chartFmt || 'PNG', M, y, INNER, h);
            } catch (e) { console.warn('graphique TAF non inséré :', e.message); }
            y += h + 12;
        }
        y += 14;
    }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); _setInk(doc, INK);
}
export function sigwxPageSpecs(charts) {
    const out = [];
    for (const c of charts || []) {
        if (c.kind === 'wintem' && Array.isArray(c.panneaux) && c.panneaux.length === 3) {
            c.panneaux.forEach((p, i) => out.push({ ...c, title: `${c.title} (${i + 1}/3)`, images: [p] }));
        } else {
            out.push({ ...c, images: [{ data: c.img, w: c.w, h: c.h }] });
        }
    }
    return out;
}
// Cartes TEMSI, WinTEM ou fronts absentes (relais injoignable, échéance manquante) : une page le dit et
// renvoie vers AEROWEB, au lieu d'un dossier qui les omet sans mention (audit du 06/12/2026, P2-10).
export function sigwxManquantes(charts) {
    const presentes = new Set((charts || []).map(c => c?.kind));
    return ['temsi', 'wintem', 'fronts'].filter(k => !presentes.has(k));
}
export function drawSigwxAbsence(doc, manquantes, isFr = true) {
    if (!Array.isArray(manquantes) || !manquantes.length) return false;
    const noms = { temsi: 'TEMSI', wintem: 'WinTEM', fronts: isFr ? 'fronts' : 'fronts (surface analysis)' };
    doc.addPage([PAGE.w, PAGE.h], 'portrait');
    const pw = doc.internal.pageSize.getWidth();
    const L = 16.4;
    let y = entetePage(doc, isFr ? 'Cartes météo manquantes' : 'Missing weather charts') + 14;
    const liste = manquantes.map(k => noms[k] || k).join(', ');
    const texte = isFr
        ? `Cartes absentes de ce dossier : ${liste}. Elles n’ont pas pu être obtenues au moment où le dossier a été fait (AEROWEB injoignable ou échéance non publiée). Consultez-les sur aviation.meteo.fr avant le vol.`
        : `Charts missing from this file: ${liste}. They could not be retrieved when the file was made (AEROWEB unreachable or forecast time not published). Check them on aviation.meteo.fr before flight.`;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.body);
    doc.setTextColor(180, 83, 9);
    for (const ligne of doc.splitTextToSize(texte, pw - 2 * L)) { doc.text(ligne, L, y); y += SZ.body * 1.4; }
    doc.setTextColor(...INK);
    return true;
}
export function drawSigwxPages(doc, charts, isFr = true) {
    for (const c of sigwxPageSpecs(charts)) {
        const paysage = c.kind === 'temsi';
        const pw = paysage ? PAGE.h : PAGE.w;
        const ph = paysage ? PAGE.w : PAGE.h;
        doc.addPage([pw, ph], paysage ? 'landscape' : 'portrait');
        const M = 14;
        const haut = entetePage(doc, String(c.title || c.kind || ''), String(c.when || '')) + 5;
        const zone = { x: M, y: haut, w: pw - 2 * M, h: ph - haut - M - 9 };
        const n = c.images.length, GAP = 8;
        c.images.forEach((im, i) => {
            const area = { x: zone.x, y: zone.y + i * (zone.h + GAP) / n, w: zone.w, h: (zone.h - (n - 1) * GAP) / n };
            const dim = Number.isFinite(im.w) && im.w > 0 && Number.isFinite(im.h) && im.h > 0;
            const w = dim ? im.w : area.w;
            const h = dim ? im.h : area.h;
            const sc = dim ? Math.min(area.w / w, area.h / h) : 1;
            try {
                doc.addImage(im.data, c.fmt || 'JPEG',
                    area.x + (area.w - w * sc) / 2, area.y + (area.h - h * sc) / 2, w * sc, h * sc);
            } catch (e) { console.warn('carte TEMSI/WinTEM/fronts non insérée :', e.message); }
        });

        const source = c.source === 'DWD' ? 'Deutscher Wetterdienst (DWD), CC BY 4.0' : 'Météo-France (AEROWEB)';
        doc.setFont('helvetica', 'normal'); doc.setFontSize(5.5);
        doc.setTextColor(100, 116, 139);
        doc.text(isFr
            ? `Source : ${source}. Document d\u2019aide à la préparation — vérifiez la météo avant le vol.`
            : `Source: ${source}. Preparation aid — check the weather before flight.`,
            pw / 2, ph - 4, { align: 'center' });
        doc.setTextColor(...INK);
    }
}
