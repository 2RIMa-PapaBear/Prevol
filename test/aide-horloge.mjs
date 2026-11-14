// Horloge simulée pour les tests dont le code attend réellement (relances du relais, espacement des
// requêtes Open-Meteo) : les `setTimeout` s'écoulent en temps virtuel, dans le même ordre, sans rien
// attendre. Ce fichier n'est pas un test : il s'importe en tête d'un fichier de test.
//
//     import { accelererHorloge } from './aide-horloge.mjs';
//     accelererHorloge();
//
// Seul `setTimeout` est simulé : `Date.now()` garde l'heure réelle (ou celle que le test impose).
import { mock, after } from 'node:test';

const PAS_MS = 5;

export function accelererHorloge() {
    const prochainTour = setImmediate;
    let actif = true;
    mock.timers.enable({ apis: ['setTimeout'] });
    // À chaque tour de la boucle d'événements, l'horloge virtuelle avance de PAS_MS : les promesses
    // en cours ont le temps de se résoudre entre deux minuteries, comme en temps réel.
    (function avancer() {
        if (!actif) return;
        mock.timers.tick(PAS_MS);
        prochainTour(avancer);
    })();
    after(() => { actif = false; mock.timers.reset(); });
}
