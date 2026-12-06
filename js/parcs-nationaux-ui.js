import { escapeHtml, I18N } from './core.js';
import { routeLegsOf } from './agglomerations.js';
import { monterBranche } from './agglomerations-ui.js';
import { evaluerParcsMemo } from './parcs-nationaux.js';

// Cœur de parc national à la manière de la carte OACI : contour vert
const ICON_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3 5 14h4l-3 5h12l-3-5h4Z" fill="#BBF7D0" stroke="#15803D" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 19v2" stroke="#15803D" stroke-width="1.6" stroke-linecap="round"/></svg>';
const _fmt = (v) => Math.round(v).toLocaleString('fr-FR');
const _legLib = (leg) => `${leg.from.icao || ''} → ${leg.to.icao || ''}`;
const DE = { Vanoise: 'de la Vanoise', 'Port-Cros': 'de Port-Cros', 'Pyrénées': 'des Pyrénées', 'Cévennes': 'des Cévennes',
    Ecrins: 'des Écrins', Mercantour: 'du Mercantour', Calanques: 'des Calanques', 'Forêts': 'de forêts' };
const _nom = (t, isFr) => (isFr ? `Cœur du parc national ${DE[t.nom] || t.nom}` : `${t.nom} National Park core`);
const _nm = (m, isFr) => (Math.round(m / 185.2) / 10).toLocaleString(isFr ? 'fr-FR' : 'en-US');

export async function renderParcsSection(el, plan, isFr) {
    if (!el) return;
    let res;
    try { res = await evaluerParcsMemo(routeLegsOf(plan)); } catch { res = null; }
    if (!el.isConnected) return;
    const tous = res ? res.legs.flatMap(l => l.traversees.map(t => ({ t, leg: l }))) : [];
    // Section affichée seulement si la route traverse un cœur (ou si les données manquent).
    if (res && !tous.length) { el.innerHTML = ''; return; }
    const ligne = ({ t, leg }) => `<div class="agglo-item${t.conflit ? ' conflit' : ''}">
        <span class="agglo-item-ico">${ICON_SVG}</span>
        <span class="agglo-item-txt"><b>${escapeHtml(_nom(t, isFr))}</b>
            <span class="agglo-muted">${escapeHtml(_legLib(leg))} · ${_nm(t.finM - t.debutM, isFr)} NM</span><br>
            ${isFr ? 'Altitude mini' : 'Min altitude'} <b${t.altMiniFt == null ? ' style="color:var(--fg-warn, var(--c-warn));"' : ''}>${t.altMiniFt != null ? _fmt(t.altMiniFt) + ' ft' : (isFr ? I18N.fr : I18N.en).parcsAltNonVerifiee}</b> (1 000 m ${isFr ? 'sol' : 'ground'}${t.solFt != null ? `, ${isFr ? 'relief' : 'terrain'} ${_fmt(t.solFt)} ft` : ''}) · ${isFr ? 'prévue' : 'planned'} ${Number.isFinite(leg.altFt) ? _fmt(leg.altFt) + ' ft' : '—'}
            · <a href="${escapeHtml(t.url)}" target="_blank" rel="noopener">INPN</a></span>
        <span class="agglo-item-actions">
            ${t.conflit ? `<button type="button" class="agglo-btn agglo-btn-climb" data-climb="${leg.idx}:${t.altMiniFt}">${isFr ? 'Monter' : 'Climb'}</button>` : ''}
        </span></div>`;
    const ko = tous.filter(x => x.t.conflit);
    // Relief indisponible : la vérification n'a pas eu lieu, la section le dit (audit du 06/12/2026).
    const nonVerifie = tous.some(x => x.t.altMiniFt == null);
    const body = !res
        ? `<div class="agglo-muted">${isFr ? 'Données des parcs nationaux indisponibles.' : 'National park data unavailable.'}</div>`
        : `${ko.length ? `<div class="agglo-alert"><b>${isFr ? 'Survol du cœur sous 1 000 m sol' : 'Core overflight below 1,000 m AGL'}</b> — ${isFr ? 'interdit sauf autorisation du directeur du parc : montez ou contournez.' : 'prohibited without the park director’s authorisation: climb or route around.'}</div>` : ''}
            ${nonVerifie ? `<div class="agglo-alert">${(isFr ? I18N.fr : I18N.en).parcsReliefIndispo}</div>` : ''}
            ${tous.map(ligne).join('')}`;
    el.innerHTML = `<div class="fp-section agglo-section">
        <div class="fp-section-title">${isFr ? 'Parcs nationaux' : 'National parks'}</div>
        ${body}
        <div class="agglo-attrib">${isFr
            ? 'Cœurs des parcs nationaux : survol motorisé interdit à moins de 1 000 m du sol (décret de chaque parc). Contours INPN (MNHN/OFB) via API Carto IGN.'
            : 'National park cores: motorised overflight prohibited below 1,000 m above ground (each park’s decree). Boundaries INPN (MNHN/OFB) via IGN API Carto.'}</div></div>`;
    // Un seul écouteur par élément, qui lit le dernier plan rendu : avant, chaque rendu en ajoutait un, et « Monter »
    // montait autant de fois (audit du 06/12/2026).
    el._parcsPlan = plan;
    if (!el.dataset.ecouteParcs) {
        el.dataset.ecouteParcs = '1';
        el.addEventListener('click', (e) => {
            const c = e.target.closest?.('[data-climb]');
            if (c) { const [i, alt] = c.dataset.climb.split(':').map(Number); monterBranche(el._parcsPlan, i, alt); }
        });
    }
}
