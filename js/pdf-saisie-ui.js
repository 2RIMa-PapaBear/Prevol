// Couche de saisie de la visionneuse PDF (dossier de vol) :
// - les champs du PDF deviennent des cases à remplir, posées sur la page ;
// - les heures proposées (GPS, HEA calculées) s'affichent en orange dans les cases vides :
//   Entrée ou « Valider » les reprend, une saisie les remplace ;
// - le mode stylet écrit à main levée (doigt, souris ou stylet ; la paume est ignorée
//   dès qu'un stylet a été vu) ;
// - tout est conservé sur l'appareil (dossier-vol.js) et réécrit dans le PDF exporté.
import { lireDossier, majSaisie, EVT_MAJ } from './dossier-vol.js';
import { proposerHea, encreVersAnnotation, lireHeure } from './pdf-saisie.js';

const ENCRE = '#1E40AF';
const ENCRE_RGB = [30, 64, 175];
const EPAISSEUR_PT = 1.4;
const CSS_ID = 'pdf-saisie-css';
const CSS = `
.pdfs-champ{position:absolute;box-sizing:border-box;margin:0;border:0;border-bottom:1px dashed rgba(30,64,175,.45);
  background:rgba(56,189,248,.10);color:${ENCRE};font-family:Helvetica,Arial,sans-serif;padding:0 2px;outline:none;resize:none;line-height:1.2;}
.pdfs-champ:focus{background:rgba(56,189,248,.22);box-shadow:0 0 0 1.5px #38BDF8;}
.pdfs-champ.rempli{background:transparent;border-bottom-color:transparent;}
.pdfs-champ.propose{background:rgba(245,158,11,.14);border-bottom:1px solid rgba(217,119,6,.7);}
.pdfs-champ::placeholder{color:#B45309;opacity:1;font-style:italic;}
.pdfs-champ{z-index:1;}
.pdfs-encre{position:absolute;inset:0;z-index:2;pointer-events:none;touch-action:auto;}
.pdfs-encre.actif{pointer-events:auto;touch-action:none;cursor:crosshair;}
#vac-overlay button[data-vac="stylo"][aria-pressed="true"]{background:var(--primary,#38BDF8)!important;color:#0F172A!important;border-color:var(--primary,#38BDF8)!important;}
`;

// Rouvre le dernier dossier de vol conservé, avec ses saisies. false s'il n'y en a pas.
export async function ouvrirDossierEnregistre() {
    const d = await lireDossier();
    if (!d?.blob) return false;
    const { openPdfViewer } = await import('./vac-viewer.js');
    return openPdfViewer(d.blob, { title: d.title || '', filename: d.filename || 'dossier.pdf', icon: 'file-text', saisie: creerSaisieDossier() });
}

export function creerSaisieDossier() {
    return async ({ lib, isFr }) => {
        let d = await lireDossier();
        if (!d) return null;
        if (typeof document !== 'undefined' && !document.getElementById(CSS_ID)) {
            const s = document.createElement('style'); s.id = CSS_ID; s.textContent = CSS; document.head.appendChild(s);
        }
        let ov = null, rendu = null, stylo = false, styletVu = false;
        const champsParPage = new Map();
        let sauveTimer = null, attente = {};

        const propositions = () => {
            const p = { ...(d.propositions || {}) };
            const hea = proposerHea(d.meta?.lignes || [], d.valeurs || {});
            for (const [k, v] of Object.entries(hea)) if (!p[k]) p[k] = v;
            return p;
        };
        const enAttente = () => {
            const p = propositions();
            return Object.keys(p).filter(k => p[k] && !(d.valeurs || {})[k]);
        };
        const sauver = (valeurs) => {
            Object.assign(attente, valeurs);
            d.valeurs = { ...d.valeurs, ...valeurs };
            for (const [k, v] of Object.entries(valeurs)) if (!v) delete d.valeurs[k];
            clearTimeout(sauveTimer);
            sauveTimer = setTimeout(() => { const v = attente; attente = {}; majSaisie({ valeurs: v }); }, 400);
            majBoutons();
        };
        const majBoutons = () => {
            if (!ov) return;
            const n = enAttente().length;
            const b = ov.querySelector('[data-vac="valider"]');
            if (b) {
                b.style.display = n ? 'flex' : 'none';
                const c = b.querySelector('[data-n]'); if (c) c.textContent = String(n);
            }
            const u = ov.querySelector('[data-vac="annuler"]');
            if (u) u.style.display = stylo ? 'flex' : 'none';
        };
        const majChamps = () => {
            if (!rendu) return;
            const p = propositions();
            rendu.wrap.querySelectorAll('.pdfs-champ').forEach((el) => {
                const nom = el.dataset.champ;
                const v = (d.valeurs || {})[nom] || '';
                if (document.activeElement !== el && el.value !== v) el.value = v;
                const prop = !el.value && p[nom] ? p[nom] : '';
                el.placeholder = prop;
                el.classList.toggle('rempli', !!el.value);
                el.classList.toggle('propose', !!prop);
                el.title = prop ? (isFr ? `Proposé : ${prop} UTC — Entrée pour valider` : `Suggested: ${prop} UTC — Enter to accept`) : '';
            });
        };

        // ── Champs ──
        async function champsDe(page) {
            if (!champsParPage.has(page.pageNumber)) {
                const annots = await page.getAnnotations().catch(() => []);
                champsParPage.set(page.pageNumber, annots.filter(a => a.fieldType === 'Tx' && a.fieldName));
            }
            return champsParPage.get(page.pageNumber);
        }
        async function poserChamps(page, viewport, wrap, jeton) {
            const champs = await champsDe(page);
            if (jeton !== rendu?.jeton) return;
            wrap.querySelectorAll('.pdfs-champ').forEach(el => el.remove());
            for (const a of champs) {
                const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(a.rect);
                const el = document.createElement(a.multiLine ? 'textarea' : 'input');
                if (!a.multiLine) { el.type = 'text'; el.inputMode = /^(log\.|hr)/.test(a.fieldName) ? 'numeric' : 'text'; }
                el.className = 'pdfs-champ';
                el.dataset.champ = a.fieldName;
                el.autocomplete = 'off'; el.spellcheck = false;
                // Même taille que celle que donnera le PDF exporté (réglée sur la hauteur du champ).
                const hPt = Math.abs(a.rect[3] - a.rect[1]);
                const taille = (a.defaultAppearanceData?.fontSize || (a.multiLine ? 11 : Math.min(9, hPt / 1.6))) * viewport.scale;
                Object.assign(el.style, {
                    left: Math.min(x1, x2) + 'px', top: Math.min(y1, y2) + 'px',
                    width: Math.abs(x2 - x1) + 'px', height: Math.abs(y2 - y1) + 'px',
                    fontSize: Math.max(8, taille) + 'px',
                    textAlign: a.textAlignment === 1 ? 'center' : (a.textAlignment === 2 ? 'right' : 'left'),
                });
                el.setAttribute('aria-label', a.alternativeText || a.fieldName);
                el.addEventListener('input', () => { sauver({ [a.fieldName]: el.value }); majChamps(); });
                el.addEventListener('change', () => el.dispatchEvent(new Event('blur')));
                el.addEventListener('blur', () => {
                    // « 1042 » → « 10:42 » pour les heures.
                    if (/^log\.r\d+\.(hea|hra)$|^hr(Dep|Arr)$/.test(a.fieldName)) {
                        const m = lireHeure(el.value);
                        if (m != null) {
                            const t = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
                            if (t !== el.value) { el.value = t; sauver({ [a.fieldName]: t }); }
                        }
                    }
                    majChamps();
                });
                el.addEventListener('keydown', (e) => {
                    if (e.key !== 'Enter' || a.multiLine) return;
                    e.preventDefault();
                    if (!el.value && el.placeholder) { el.value = el.placeholder; sauver({ [a.fieldName]: el.value }); majChamps(); }
                    // Case suivante de la page, comme une tabulation.
                    const tous = [...wrap.querySelectorAll('input.pdfs-champ')];
                    tous[tous.indexOf(el) + 1]?.focus();
                });
                wrap.appendChild(el);
            }
            majChamps();
        }

        // ── Stylet ──
        function poserEncre(viewport, wrap, pageIndex, dpr) {
            wrap.querySelector('.pdfs-encre')?.remove();
            const cv = document.createElement('canvas');
            cv.className = 'pdfs-encre' + (stylo ? ' actif' : '');
            const w = Math.round(viewport.width), h = Math.round(viewport.height);
            cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
            cv.style.width = w + 'px'; cv.style.height = h + 'px';
            wrap.appendChild(cv);
            const ctx = cv.getContext('2d');
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.lineCap = 'round'; ctx.lineJoin = 'round';
            ctx.strokeStyle = ENCRE; ctx.lineWidth = EPAISSEUR_PT * viewport.scale;
            const versEcran = (x, y) => viewport.convertToViewportPoint(x, y);
            const dessinerTrait = (t) => {
                if (!t || t.length < 2) return;
                ctx.beginPath();
                const [x0, y0] = versEcran(t[0], t[1]);
                ctx.moveTo(x0, y0);
                if (t.length === 2) ctx.lineTo(x0 + 0.1, y0 + 0.1);
                for (let i = 2; i + 1 < t.length; i += 2) { const [x, y] = versEcran(t[i], t[i + 1]); ctx.lineTo(x, y); }
                ctx.stroke();
            };
            const redessiner = () => {
                ctx.clearRect(0, 0, w, h);
                for (const t of (d.encre?.[pageIndex] || [])) dessinerTrait(t);
            };
            redessiner();
            let cur = null, pid = null;
            const point = (e) => {
                const r = cv.getBoundingClientRect();
                return viewport.convertToPdfPoint(e.clientX - r.left, e.clientY - r.top);
            };
            cv.addEventListener('pointerdown', (e) => {
                if (!stylo) return;
                if (e.pointerType === 'pen') styletVu = true;
                else if (e.pointerType === 'touch' && styletVu) return;
                if (cur) return;
                e.preventDefault();
                try { cv.setPointerCapture?.(e.pointerId); } catch { /* pointeur déjà relâché */ }
                pid = e.pointerId;
                const [x, y] = point(e);
                cur = [x, y];
            });
            cv.addEventListener('pointermove', (e) => {
                if (!cur || e.pointerId !== pid) return;
                const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
                for (const ev of (evs.length ? evs : [e])) {
                    const [x, y] = point(ev);
                    const lx = cur[cur.length - 2], ly = cur[cur.length - 1];
                    if (Math.hypot(x - lx, y - ly) < 0.4) continue;
                    const [a0, b0] = versEcran(lx, ly), [a1, b1] = versEcran(x, y);
                    ctx.beginPath(); ctx.moveTo(a0, b0); ctx.lineTo(a1, b1); ctx.stroke();
                    cur.push(+x.toFixed(2), +y.toFixed(2));
                }
            });
            const finir = (e) => {
                if (!cur || e.pointerId !== pid) return;
                const t = cur; cur = null; pid = null;
                if (t.length === 2) dessinerTrait(t);
                const traits = [...(d.encre?.[pageIndex] || []), t];
                d.encre = { ...(d.encre || {}), [pageIndex]: traits };
                majSaisie({ encre: { [pageIndex]: traits } });
            };
            cv.addEventListener('pointerup', finir);
            cv.addEventListener('pointercancel', finir);
            return { cv, redessiner };
        }

        const surMaj = (e) => {
            const nd = e.detail?.dossier;
            if (!nd || nd.cree !== d.cree) return;
            // Valeurs et tracés : la visionneuse fait foi (elle les enregistre elle-même).
            // Seules les propositions GPS viennent d'ailleurs.
            d = { ...d, propositions: nd.propositions || {}, suiviIndex: nd.suiviIndex };
            majChamps(); majBoutons();
        };
        document.addEventListener(EVT_MAJ, surMaj);

        return {
            outilsHtml(btn, ico) {
                const IB = 'padding:0 9px;display:flex;align-items:center;gap:4px;';
                return btn('valider', isFr ? 'Valider les heures proposées (orange)' : 'Accept the suggested times (orange)',
                    `${ico('check-check')}<span data-n style="font-size:var(--fs-legende);">0</span>`, IB + 'display:none;color:#F59E0B;border-color:rgba(245,158,11,.5);')
                    + btn('annuler', isFr ? 'Effacer le dernier trait' : 'Undo last stroke', ico('undo-2'), IB + 'display:none;')
                    + btn('stylo', isFr ? 'Écrire à main levée (stylet ou doigt)' : 'Freehand writing (stylus or finger)', ico('pen-line'), IB);
            },
            brancher(o) {
                ov = o;
                const bs = ov.querySelector('[data-vac="stylo"]');
                bs?.setAttribute('aria-pressed', 'false');
                bs?.addEventListener('click', () => {
                    stylo = !stylo;
                    bs.setAttribute('aria-pressed', String(stylo));
                    ov.querySelectorAll('.pdfs-encre').forEach(c => c.classList.toggle('actif', stylo));
                    majBoutons();
                });
                ov.querySelector('[data-vac="annuler"]')?.addEventListener('click', () => {
                    if (!rendu) return;
                    const pi = rendu.pageIndex;
                    const traits = (d.encre?.[pi] || []).slice(0, -1);
                    d.encre = { ...(d.encre || {}), [pi]: traits };
                    rendu.encre?.redessiner();
                    majSaisie({ encre: { [pi]: traits } });
                });
                ov.querySelector('[data-vac="valider"]')?.addEventListener('click', () => {
                    const p = propositions();
                    const v = {};
                    // Les HEA dépendent des HRA : on valide en plusieurs tours.
                    for (let tour = 0; tour < 40; tour++) {
                        const pp = tour ? propositions() : p;
                        const ks = Object.keys(pp).filter(k => pp[k] && !(d.valeurs || {})[k]);
                        if (!ks.length) break;
                        for (const k of ks) { v[k] = pp[k]; d.valeurs = { ...d.valeurs, [k]: pp[k] }; }
                    }
                    sauver(v);
                    majChamps();
                });
                majBoutons();
            },
            apresRendu({ page, viewport, wrap, pageIndex, dpr }) {
                const jeton = {};
                rendu = { jeton, wrap, pageIndex };
                rendu.encre = poserEncre(viewport, wrap, pageIndex, dpr);
                poserChamps(page, viewport, wrap, jeton);
            },
            // PDF rempli : valeurs dans les champs, tracés en annotations « Ink ».
            async obtenirBlob() {
                clearTimeout(sauveTimer);
                if (Object.keys(attente).length) { const v = attente; attente = {}; await majSaisie({ valeurs: v }); }
                const valeurs = d.valeurs || {};
                const encre = d.encre || {};
                const aEncre = Object.values(encre).some(t => t?.length);
                if (!Object.keys(valeurs).length && !aEncre) return d.blob;
                const doc = await lib.getDocument({ data: new Uint8Array(await d.blob.arrayBuffer()), isEvalSupported: false }).promise;
                try {
                    const fo = (await doc.getFieldObjects()) || {};
                    for (const [nom, v] of Object.entries(valeurs)) {
                        for (const o of (fo[nom] || [])) if (o.id) doc.annotationStorage.setValue(o.id, { value: String(v) });
                    }
                    let k = 0;
                    for (const [pi, traits] of Object.entries(encre)) {
                        const a = encreVersAnnotation(traits, Number(pi), { couleur: ENCRE_RGB, epaisseur: EPAISSEUR_PT });
                        if (a) doc.annotationStorage.setValue(`pdfjs_internal_editor_${9000 + k++}`, a);
                    }
                    const bytes = await doc.saveDocument();
                    return new Blob([bytes], { type: 'application/pdf' });
                } finally { doc.destroy(); }
            },
            fermer() {
                document.removeEventListener(EVT_MAJ, surMaj);
                clearTimeout(sauveTimer);
                if (Object.keys(attente).length) { majSaisie({ valeurs: attente }); attente = {}; }
                ov = null; rendu = null;
            },
        };
    };
}
