(() => {
    const retenir = (langue) => { try { localStorage.setItem('prevol-lang', langue); } catch {} };
    const versAppli = (a) => a.origin === location.origin && /^\/(test\/)?(index\.html)?$/.test(a.pathname);
    document.addEventListener('click', (e) => {
        const a = e.target.closest('a[href]');
        if (!a) return;
        if (a.dataset.langue) {
            retenir(a.dataset.langue);
            if (location.hash) a.hash = location.hash;
        } else if (document.documentElement.lang === 'en' && versAppli(a)) retenir('en');
    });
})();
