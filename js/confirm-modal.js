import { state, escapeHtml } from './core.js';

// Fenêtre commune à confirmerIntegre et choisirIntegre. piedHtml : boutons de réponse après « Annuler ».
// Échap, « Annuler » et un clic hors de la fenêtre résolvent annule ; brancher(modal, done) relie les autres boutons.
function _ouvrirModale({ titre, message, icone, couleur, titreDefaut, piedHtml, annule, brancher, onKey }) {
    return new Promise(resolve => {
        document.getElementById('confirm-modal')?.remove();
        const isFr = state.lang === 'fr';
        const modal = document.createElement('div');
        modal.id = 'confirm-modal';
        modal.className = 'modal-overlay visible';
        modal.setAttribute('role', 'alertdialog');
        modal.setAttribute('aria-modal', 'true');
        modal.innerHTML = `
            <div class="modal-content fp-modal-rename">
                <div class="modal-header">
                    <h2 class="fp-modal-title-sm" id="confirm-modal-titre">
                        <i data-lucide="${escapeHtml(icone)}" style="width:16px;height:16px;color:var(${couleur});"></i>
                        ${escapeHtml(titre || titreDefaut)}
                    </h2>
                    <button class="btn-close-modal" data-cancel aria-label="${isFr ? 'Annuler' : 'Cancel'}"><i data-lucide="x"></i></button>
                </div>
                <div class="modal-body confirm-modal-msg">${escapeHtml(message || '')}</div>
                <div class="modal-footer">
                    <button class="btn-secondary" data-cancel>${isFr ? 'Annuler' : 'Cancel'}</button>
                    ${piedHtml}
                </div>
            </div>`;
        modal.setAttribute('aria-labelledby', 'confirm-modal-titre');
        document.body.appendChild(modal);
        if (window.lucide) window.lucide.createIcons({ root: modal });

        const touche = (e) => {
            if (e.key === 'Escape') done(annule);
            else onKey?.(e, done);
        };
        const done = (val) => {
            document.removeEventListener('keydown', touche);
            modal.remove();
            resolve(val);
        };
        modal.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', () => done(annule)));
        brancher(modal, done);
        modal.addEventListener('click', e => { if (e.target === modal) done(annule); });
        document.addEventListener('keydown', touche);
    });
}

// Confirmation intégrée à l'appli, à la place de window.confirm() : certains navigateurs
// embarqués bloquent les fenêtres natives et répondent « non » sans rien afficher.
// Résout true (Confirmer / Entrée) ou false (Annuler / Échap / clic hors de la fenêtre).
export function confirmerIntegre({ titre, message, ok, icone = 'trash-2' } = {}) {
    const isFr = state.lang === 'fr';
    return _ouvrirModale({
        titre, message, icone, couleur: '--c-bad', annule: false,
        titreDefaut: isFr ? 'Confirmer' : 'Confirm',
        piedHtml: `<button class="btn-primary confirm-modal-ok" data-ok>${escapeHtml(ok || (isFr ? 'Confirmer' : 'Confirm'))}</button>`,
        brancher: (modal, done) => {
            const btn = modal.querySelector('[data-ok]');
            btn?.focus();
            btn.addEventListener('click', () => done(true));
        },
        // Entrée confirme seulement si le focus n'est pas sur un autre bouton : Tab vers « Annuler » puis Entrée
        // annule, comme un clic (audit du 06/12/2026).
        onKey: (e, done) => {
            if (e.key !== 'Enter') return;
            const cible = e.target?.closest?.('button');
            if (cible && !cible.hasAttribute('data-ok')) return;
            e.preventDefault();
            done(true);
        },
    });
}

// Choix entre plusieurs réponses, même fenêtre que confirmerIntegre. choix : [{ label, value }].
// Résout la value choisie, ou undefined (Annuler / Échap / clic hors de la fenêtre).
export function choisirIntegre({ titre, message, choix = [], icone = 'help-circle' } = {}) {
    const isFr = state.lang === 'fr';
    return _ouvrirModale({
        titre, message, icone, couleur: '--c-info', annule: undefined,
        titreDefaut: isFr ? 'Choisir' : 'Choose',
        piedHtml: choix.map((c, i) => `<button class="btn-primary" data-choix="${i}">${escapeHtml(c.label)}</button>`).join(''),
        brancher: (modal, done) => {
            modal.querySelector('[data-choix]')?.focus();
            modal.querySelectorAll('[data-choix]').forEach(b => b.addEventListener('click', () => done(choix[+b.dataset.choix].value)));
        },
    });
}
