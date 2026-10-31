import { state, escapeHtml } from './core.js';

// Confirmation intégrée à l'appli, à la place de window.confirm() : certains navigateurs
// embarqués bloquent les fenêtres natives et répondent « non » sans rien afficher.
// Résout true (Confirmer / Entrée) ou false (Annuler / Échap / clic hors de la fenêtre).
export function confirmerIntegre({ titre, message, ok, icone = 'trash-2' } = {}) {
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
                        <i data-lucide="${escapeHtml(icone)}" style="width:16px;height:16px;color:var(--c-bad);"></i>
                        ${escapeHtml(titre || (isFr ? 'Confirmer' : 'Confirm'))}
                    </h2>
                    <button class="btn-close-modal" data-cancel aria-label="${isFr ? 'Annuler' : 'Cancel'}"><i data-lucide="x"></i></button>
                </div>
                <div class="modal-body confirm-modal-msg">${escapeHtml(message || '')}</div>
                <div class="modal-footer">
                    <button class="btn-secondary" data-cancel>${isFr ? 'Annuler' : 'Cancel'}</button>
                    <button class="btn-primary confirm-modal-ok" data-ok>${escapeHtml(ok || (isFr ? 'Confirmer' : 'Confirm'))}</button>
                </div>
            </div>`;
        modal.setAttribute('aria-labelledby', 'confirm-modal-titre');
        document.body.appendChild(modal);
        if (window.lucide) window.lucide.createIcons({ root: modal });
        modal.querySelector('[data-ok]')?.focus();

        const onKey = (e) => {
            if (e.key === 'Escape') done(false);
            if (e.key === 'Enter') { e.preventDefault(); done(true); }
        };
        const done = (val) => {
            document.removeEventListener('keydown', onKey);
            modal.remove();
            resolve(val);
        };
        modal.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', () => done(false)));
        modal.querySelector('[data-ok]').addEventListener('click', () => done(true));
        modal.addEventListener('click', e => { if (e.target === modal) done(false); });
        document.addEventListener('keydown', onKey);
    });
}
