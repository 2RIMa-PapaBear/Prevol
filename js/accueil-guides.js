(() => {
    const liste = document.querySelector('.etapes');
    if (!liste) return;
    const etapes = [...liste.querySelectorAll('.etape')];
    for (const e of etapes) e.querySelectorAll('.cartes li').forEach((li, i) => li.style.setProperty('--i', Math.min(i, 5)));
    if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const atteindre = (e) => {
        e.classList.add('atteinte');
        setTimeout(() => e.classList.add('posee'), 350);
    };
    const obs = new IntersectionObserver((entrees) => {
        for (const x of entrees) {
            if (!x.isIntersecting) continue;
            obs.unobserve(x.target);
            atteindre(x.target);
        }
    }, { rootMargin: '0px 0px -30% 0px' });
    liste.classList.add('anime');
    for (const e of etapes) {
        if (e.getBoundingClientRect().top < innerHeight * 0.7) atteindre(e);
        else obs.observe(e);
    }
})();
