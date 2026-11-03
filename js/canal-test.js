// S7 (audit 25/10) : la prod et le canal test /test/ partagent la même origine, donc le même
// stockage du navigateur. Sur le canal test, les clés localStorage et les bases IndexedDB sont
// préfixées : un essai ne touche jamais la flotte, les réglages ni les vols de la prod.
// Au premier lancement du canal test, les réglages de la prod y sont recopiés une fois ;
// la prod n'est que lue.
(function () {
    if (!/^\/test(\/|$)/.test(location.pathname) || Storage.prototype.__canalTest) return;
    Storage.prototype.__canalTest = true;
    var P = 'test:';
    try {
        var S = Storage.prototype, ls = window.localStorage;
        var lire = S.getItem, ecrire = S.setItem, retirer = S.removeItem, cle = S.key;
        if (lire.call(ls, P + '__copie') == null) {
            var cles = [];
            for (var i = 0; i < ls.length; i++) {
                var k = cle.call(ls, i);
                if (k && k.indexOf(P) !== 0) cles.push(k);
            }
            cles.forEach(function (k) { ecrire.call(ls, P + k, lire.call(ls, k)); });
            ecrire.call(ls, P + '__copie', String(Date.now()));
        }
        S.getItem = function (k) { return lire.call(this, this === ls ? P + k : k); };
        S.setItem = function (k, v) { return ecrire.call(this, this === ls ? P + k : k, v); };
        S.removeItem = function (k) { return retirer.call(this, this === ls ? P + k : k); };
    } catch (e) { }
    try {
        var F = IDBFactory.prototype, ouvrir = F.open, supprimer = F.deleteDatabase;
        F.open = function (nom, version) {
            return arguments.length > 1 ? ouvrir.call(this, P + nom, version) : ouvrir.call(this, P + nom);
        };
        F.deleteDatabase = function (nom) { return supprimer.call(this, P + nom); };
    } catch (e) { }
})();
