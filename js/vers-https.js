(function () {
    if (location.protocol !== 'http:' || !/^(www\.)?papabear56\.free\.fr$/i.test(location.hostname)) return;
    var test = /^\/test(\/|$)/.test(location.pathname);
    var donnees = 0;
    try { donnees = window.localStorage.length; } catch (e) { }
    if (donnees && !test) return;
    var hote = test ? 'https://papabear56.pages-perso.free.fr' : 'https://prevol-vfr.fr';
    location.replace(hote + location.pathname + location.search + location.hash);
})();
