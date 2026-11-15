// Ancienne adresse HTTP (papabear56.free.fr) : ni suivi GPS ni service worker, car le navigateur
// réserve ces fonctions aux adresses sécurisées. On renvoie vers l'adresse HTTPS de Free.
// Les deux adresses sont deux origines distinctes : le stockage (flotte, réglages, vols) ne passe
// pas de l'une à l'autre. Un visiteur sans données est redirigé tout de suite ; un pilote qui a déjà
// travaillé ici ne l'est pas, pour qu'il ne croie pas ses données perdues : app.js lui affiche un
// bandeau qui l'invite à exporter sa flotte avant de changer d'adresse (window.__adresseHttps).
(function () {
    if (location.protocol !== 'http:' || !/^(www\.)?papabear56\.free\.fr$/i.test(location.hostname)) return;
    var cible = 'https://papabear56.pages-perso.free.fr' + location.pathname + location.search + location.hash;
    var donnees = 0;
    try { donnees = window.localStorage.length; } catch (e) { }
    if (!donnees) { location.replace(cible); return; }
    window.__adresseHttps = cible;
})();
