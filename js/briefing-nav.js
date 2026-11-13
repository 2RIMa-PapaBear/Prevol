// Navigation par étapes du briefing : rail sur grand écran, barre d'onglets sur téléphone.
// Aucun calcul ici : l'état de chaque étape est lu sur les tuiles du Dossier de vol
// (flight-file.js), qui restent la seule source de vérité.
import { state, I18N, escapeHtml } from './core.js';
import { allerAuPanneau } from './collapsible.js';

const RANG = { ok: 0, warn: 1, bad: 2 };
export function tileLevel(tile) {
    const s = tile?.dataset?.status;
    if (s === 'danger') return 'bad';
    if (s === 'ok') return 'ok';
    return 'warn';
}
export function prepSummary(tiles) {
    const restes = tiles.filter(t => tileLevel(t) !== 'ok');
    return {
        faits: tiles.length - restes.length,
        total: tiles.length,
        restes: restes.map(t => ({
            key: t.dataset.goto,
            titre: t.querySelector('.ff-tile-head span')?.textContent.trim() || t.dataset.goto,
            raison: t.dataset.reason || '',
            niveau: tileLevel(t),
        })),
    };
}
const _pire = (niveaux) => niveaux.filter(Boolean).reduce((a, b) => (RANG[b] > RANG[a] ? b : a), 'ok');
const _visible = (el) => !!el && el.offsetParent !== null;
function _reveal(el) {
    if (!el) return;
    if (el.classList.contains('collapsible-panel') && !el.classList.contains('open')) {
        el.querySelector('[data-toggle]')?.click();
    }
    allerAuPanneau(el);
}

// Onglets du téléphone : cible de défilement et tuiles du dossier qui donnent l'état.
const ONGLETS = [
    { id: 'meteo',   icon: 'cloud-sun',   cible: () => document.getElementById('metar-dashboard'), tuiles: ['weather'] },
    { id: 'route',   icon: 'route',       cible: () => document.getElementById('route-planner'), tuiles: [] },
    { id: 'avion',   icon: 'plane',       cible: () => [document.getElementById('takeoff-widget'), document.getElementById('wb-widget')].find(_visible), tuiles: ['fuel', 'perf', 'wb'] },
    { id: 'dossier', icon: 'clipboard-check', cible: () => document.getElementById('flight-file-panel'), tuiles: ['weather', 'notam', 'vac', 'fuel', 'perf', 'wb'] },
    { id: 'carte',   icon: 'map',         cible: () => document.getElementById('regional-map-panel'), tuiles: [] },
];

function _tuiles() {
    const panel = document.getElementById('flight-file-panel');
    if (!panel || panel.style.display === 'none') return null;
    const tiles = [...panel.querySelectorAll('.ff-tile[data-goto]')];
    return tiles.length ? tiles : null;
}

export function syncBriefingNav() {
    if (typeof document === 'undefined') return;
    const tr = I18N[state.lang] || I18N.fr;
    const tiles = _tuiles();

    const rail = document.getElementById('briefing-rail');
    const items = document.getElementById('briefing-rail-items');
    if (rail && items) {
        rail.hidden = !tiles;
        if (tiles) {
            const faits = tiles.filter(t => tileLevel(t) === 'ok').length;
            const compte = document.getElementById('briefing-rail-count');
            if (compte) compte.textContent = `${faits}/${tiles.length}`;
            items.innerHTML = tiles.map(t => {
                const titre = t.querySelector('.ff-tile-head span')?.textContent.trim() || t.dataset.goto;
                // Texte de la tuile sans ses boutons (« Voir » des cartes VAC) : « LFRV à consulter · LFRM à consulter ».
                const det = t.querySelector('.ff-tile-detail')?.cloneNode(true);
                det?.querySelectorAll('button').forEach(b => b.replaceWith(' · '));
                const detail = (det?.textContent || '').replace(/\s+/g, ' ').replace(/(\s*·\s*)+$/, '').replace(/\s*·\s*·\s*/g, ' · ').trim();
                const niv = tileLevel(t);
                return `<button type="button" class="rail-item" data-goto="${escapeHtml(t.dataset.goto)}">
                    <span class="rail-dot rail-dot--${niv}" aria-hidden="true"></span>
                    <span class="rail-txt"><span class="rail-titre">${escapeHtml(titre)}<span class="sr-only"> — ${tr['rail_' + niv]}</span></span><span class="rail-detail">${escapeHtml(detail)}</span></span>
                </button>`;
            }).join('');
        }
    }

    // Rappel de la préparation sous le verdict GO/NO-GO : il ne change pas le verdict
    // (qui juge les conditions), il dit seulement ce qui reste à faire.
    const prep = document.getElementById('go-nogo-prep');
    if (prep) {
        prep.hidden = !tiles;
        if (tiles) {
            const p = prepSummary(tiles);
            const niv = _pire(p.restes.map(r => r.niveau));
            const titres = p.restes.map(r => r.raison ? `${r.titre} (${r.raison})` : r.titre);
            prep.dataset.goto = p.restes[0]?.key || '';
            prep.innerHTML = `<span class="rail-dot rail-dot--${niv}" aria-hidden="true"></span>`
                + `<span><strong>${escapeHtml(tr.prepTitle)} ${p.faits}/${p.total}</strong>`
                + (p.restes.length ? ` · ${escapeHtml(tr.prepTodo)} ${escapeHtml(titres.join(', '))}` : ` · ${escapeHtml(tr.prepDone)}`)
                + '</span>';
        }
    }

    const barre = document.getElementById('mobile-tabs');
    if (barre) {
        const parCle = Object.fromEntries((tiles || []).map(t => [t.dataset.goto, tileLevel(t)]));
        ONGLETS.forEach(o => {
            const btn = barre.querySelector(`[data-tab="${o.id}"]`);
            if (!btn) return;
            const lbl = btn.querySelector('.tab-lbl');
            if (lbl) lbl.textContent = tr['tab_' + o.id] || o.id;
            const dot = btn.querySelector('.tab-dot');
            const niveaux = o.tuiles.map(k => parCle[k]);
            const etat = tiles && o.tuiles.length && niveaux.some(Boolean) ? _pire(niveaux) : null;
            if (dot) dot.className = 'tab-dot' + (etat ? ' tab-dot--' + etat : '');
            let sr = btn.querySelector('.tab-etat');
            if (!sr) {
                sr = document.createElement('span');
                sr.className = 'sr-only tab-etat';
                btn.appendChild(sr);
            }
            sr.textContent = etat ? ` — ${tr['tabState_' + etat]}` : '';
        });
    }
}

export function initBriefingNav() {
    if (typeof document === 'undefined') return;
    const items = document.getElementById('briefing-rail-items');
    // Un clic sur une étape agit comme un clic sur la tuile du dossier : même destination.
    items?.addEventListener('click', (e) => {
        const btn = e.target.closest('.rail-item');
        if (!btn) return;
        document.querySelector(`#flight-file-panel .ff-tile[data-goto="${btn.dataset.goto}"]`)?.click();
    });
    // Le rappel de préparation mène à la première étape restante, comme le rail.
    document.getElementById('go-nogo-banner')?.addEventListener('click', (e) => {
        const btn = e.target.closest('#go-nogo-prep');
        if (!btn) return;
        const cle = btn.dataset.goto;
        const cible = cle
            ? document.querySelector(`#flight-file-panel .ff-tile[data-goto="${cle}"]`)
            : null;
        if (cible) cible.click();
        else _reveal(document.getElementById('flight-file-panel'));
    });
    const barre = document.getElementById('mobile-tabs');
    barre?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-tab]');
        const onglet = btn && ONGLETS.find(o => o.id === btn.dataset.tab);
        if (!onglet) return;
        barre.querySelectorAll('[data-tab]').forEach(b => b.toggleAttribute('aria-current', b === btn));
        if (btn.hasAttribute('aria-current')) btn.setAttribute('aria-current', 'true');
        _reveal(onglet.cible());
    });

    const panel = document.getElementById('flight-file-panel');
    if (panel) {
        let prevu = false;
        new MutationObserver(() => {
            if (prevu) return;
            prevu = true;
            setTimeout(() => { prevu = false; syncBriefingNav(); }, 50);
        }).observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-status', 'data-reason'] });
    }
    window.addEventListener('lang-changed', syncBriefingNav);
    document.addEventListener('theme-changed', syncBriefingNav);
    syncBriefingNav();
}
