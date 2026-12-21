(() => {
    const figures = [...document.querySelectorAll('.gd-capture, .gd-fig:has(.gd-vac)')];
    for (const f of figures) {
        const reperes = f.querySelectorAll('.repere, .badge');
        const lignes = f.querySelectorAll('.gd-reperes li, .gd-legende li');
        reperes.forEach((r, i) => r.style.setProperty('--i', i));
        lignes.forEach((l, i) => {
            l.style.setProperty('--i', i);
            const r = f.querySelectorAll('.repere')[i];
            if (!r) return;
            const allumer = (oui) => { r.classList.toggle('actif', oui); l.classList.toggle('actif', oui); };
            for (const c of [l, r]) {
                c.addEventListener('pointerenter', () => allumer(true));
                c.addEventListener('pointerleave', () => allumer(false));
            }
        });
    }
    if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const obs = new IntersectionObserver((entrees) => {
        for (const e of entrees) {
            if (!e.isIntersecting) continue;
            const f = e.target;
            obs.unobserve(f);
            f.classList.add('joue');
            f.classList.remove('a-venir');
            setTimeout(() => f.classList.add('fini'), 2000);
        }
    }, { rootMargin: '0px 0px -20% 0px', threshold: 0.15 });
    for (const f of figures) {
        if (f.getBoundingClientRect().top < innerHeight * 0.8) continue;
        f.classList.add('a-venir');
        obs.observe(f);
    }
})();
