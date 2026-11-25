(function () {
    try {
        if (new URLSearchParams(location.search).has('icao')) return;
        var snap = JSON.parse(localStorage.getItem('route-saisie') || 'null');
        if (!snap || snap.mode !== 'nav' || !/^[A-Z][A-Z0-9]{3}$/.test(String(snap.dep || '').trim().toUpperCase())) return;
        var rp = document.getElementById('route-planner');
        var search = document.querySelector('.center-column > header.card .hpp-group.search-group');
        if (!rp || !search) return;
        rp._homeParent = rp.parentElement;
        rp._homeNext = rp.nextSibling;
        search.parentElement.insertBefore(rp, search);
        rp.dataset.navInitiale = '1';
        document.body.classList.remove('mode-local');
        document.body.classList.add('mode-nav');
    } catch (e) { }
})();
