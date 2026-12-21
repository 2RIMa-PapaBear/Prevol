(() => {
    const liste = document.querySelector('.etapes');
    const carte = document.querySelector('.hero .capture');
    if (!liste || !carte) return;

    const DISTANCE_NM = 61, DUREE_MIN = 37;
    const AVION = '<path d="M0-17C1.9-17 2.7-13.5 2.7-9.5V-6L19-4Q20.5-3.7 20.5-2V.2Q20.5 1.4 19 1.4L2.6 2.4 1.5 11 7 12.7V15.4L0 14.6-7 15.4V12.7L-1.5 11-2.6 2.4-19 1.4Q-20.5 1.4-20.5.2V-2Q-20.5-3.7-19-4L-2.7-6V-9.5C-2.7-13.5-1.9-17 0-17Z"/>';
    const reduit = matchMedia('(prefers-reduced-motion: reduce)');
    const large = matchMedia('(min-width: 921px)');
    const borner = (v, min, max) => Math.min(max, Math.max(min, v));
    const adoucir = (t) => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    const elem = (html) => { const m = document.createElement('template'); m.innerHTML = html; return m.content.firstElementChild; };

    // Position des deux terrains dans la capture nav-carte.webp (1440 × 900)
    const DEPART = [732, 216], ARRIVEE = [709, 679];
    function volerSurLaCarte() {
        const longueur = Math.hypot(ARRIVEE[0] - DEPART[0], ARRIVEE[1] - DEPART[1]);
        const cap = Math.atan2(ARRIVEE[0] - DEPART[0], DEPART[1] - ARRIVEE[1]) * 180 / Math.PI;
        const svg = elem(`<svg class="hero-route" viewBox="0 0 1440 900" aria-hidden="true"><path class="vol" d="M${DEPART}L${ARRIVEE}" stroke-dasharray="${longueur}"/><g class="avion-carte">${AVION}</g></svg>`);
        carte.append(svg);
        const [trait, avion] = svg.children;
        const compteurs = [...document.querySelectorAll('.releve dd')].map(n => {
            const [, avant, valeur, apres] = n.textContent.match(/^(\D*)([\d.,]+)(.*)$/s);
            const decimales = valeur.split(/[.,]/)[1]?.length ?? 0;
            return { n, avant, apres, cible: Number(valeur.replace(',', '.')), decimales, virgule: valeur.includes(',') };
        });
        const poser = (t) => {
            trait.style.strokeDashoffset = longueur * (1 - t);
            avion.setAttribute('transform', `translate(${DEPART[0] + (ARRIVEE[0] - DEPART[0]) * t} ${DEPART[1] + (ARRIVEE[1] - DEPART[1]) * t}) rotate(${cap}) scale(2.3)`);
            for (const c of compteurs) {
                const v = (c.cible * t).toFixed(c.decimales);
                c.n.textContent = c.avant + (c.virgule ? v.replace('.', ',') : v) + c.apres;
            }
        };
        if (reduit.matches) { poser(1); return; }
        poser(0);
        let debut;
        requestAnimationFrame(function pas(t) {
            debut ??= t + 350;
            const p = borner((t - debut) / 1900, 0, 1);
            poser(adoucir(p));
            if (p < 1) requestAnimationFrame(pas);
        });
    }
    volerSurLaCarte();

    const etapes = [...liste.children].map(el => ({ el, texte: el.querySelector('.etape-texte'), capture: el.querySelector('.capture'), repere: el.querySelector('.repere') }));
    const anime = !reduit.matches;
    if (anime) document.documentElement.classList.add('anime');

    if (anime) {
        const vus = new IntersectionObserver((entrees) => {
            for (const e of entrees) if (e.isIntersecting && !large.matches) { e.target.classList.add('vue'); vus.unobserve(e.target); }
        }, { threshold: 0.3 });
        etapes.forEach(e => vus.observe(e.el));
    }

    const calque = elem(`<li class="vol-calque" role="presentation" aria-hidden="true"><svg class="prevue"><path/></svg><div class="trace"><svg><path class="vol"/></svg></div><svg class="points">${
        etapes.map((_, i) => `<g><circle class="onde" r="11"/>${i ? '<path class="point" d="M0-9 9 7H-9Z"/>' : '<circle class="point" r="8"/>'}</g>`).join('')}<g><circle class="onde" r="11"/><circle class="point" r="8"/></g></svg><p class="arrivee">Avignon (LFMV)</p><svg class="avion" viewBox="-24 -24 48 48">${AVION}</svg></li>`);
    liste.append(calque);
    const [prevue, trace, points, arrivee, avion] = calque.children;
    const journal = elem(`<div class="log-nav" aria-hidden="true"><span>LFLU</span><span class="log-ligne"><i></i></span><span>LFMV</span><b class="log-nm"></b><b class="log-min"></b></div>`);
    if (anime) liste.before(journal);
    const [, ligne, , nm, min] = journal.children;
    const jauge = ligne.firstElementChild;

    let table = [], fin = 0, reperes = [], y = 0, angle = 180, sens = 1, image = 0, dernier = 0;

    function relever() {
        if (!large.matches) return;
        const cadre = liste.getBoundingClientRect();
        fin = cadre.height - 56;
        const pts = etapes.map(({ texte, capture, repere }) => {
            const t = texte.getBoundingClientRect(), c = capture.getBoundingClientRect(), r = repere.getBoundingClientRect();
            return { x: (Math.min(t.right, c.right) + Math.max(t.left, c.left)) / 2 - cadre.left, haut: c.top - cadre.top, bas: c.bottom - cadre.top, y: r.top + r.height / 2 - cadre.top };
        });
        let d = `M${pts[0].x} ${pts[0].y}`;
        pts.forEach((p, i) => {
            d += `L${p.x} ${p.bas - 20}`;
            const s = pts[i + 1];
            if (s) { const m = (p.bas + s.haut) / 2; d += `C${p.x} ${m} ${s.x} ${m} ${s.x} ${s.haut + 20}`; }
        });
        d += `L${pts.at(-1).x} ${fin}`;
        for (const p of calque.querySelectorAll('.prevue path, .trace path')) p.setAttribute('d', d);
        const chemin = prevue.firstElementChild, longueur = chemin.getTotalLength();
        table = Array.from({ length: Math.ceil(longueur / 6) + 1 }, (_, i) => chemin.getPointAtLength(Math.min(longueur, i * 6)));
        reperes = [...pts.map(p => ({ x: p.x, y: p.y })), { x: pts.at(-1).x, y: fin }];
        [...points.children].forEach((g, i) => g.setAttribute('transform', `translate(${reperes[i].x} ${reperes[i].y})`));
        etapes.forEach((e, i) => { e.haut = pts[i].haut; });
        arrivee.style.transform = `translate(${reperes.at(-1).x + 30}px, ${fin - 13}px)`;
        y = borner(y, reperes[0].y, fin);
    }

    function surLaRoute(v) {
        let a = 0, b = table.length - 1;
        while (b - a > 1) { const m = (a + b) >> 1; if (table[m].y <= v) a = m; else b = m; }
        const [p, q] = [table[a], table[b]];
        const f = q.y > p.y ? borner((v - p.y) / (q.y - p.y), 0, 1) : 0;
        return { x: p.x + (q.x - p.x) * f, cap: 90 + Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI };
    }

    function dessiner(cible) {
        const p = surLaRoute(y);
        let ecart = (p.cap + (sens < 0 ? 180 : 0) - angle) % 360;
        if (ecart > 180) ecart -= 360; else if (ecart < -180) ecart += 360;
        angle += ecart * (anime ? 0.16 : 1);
        avion.style.transform = `translate3d(${p.x}px, ${y}px, 0) rotate(${angle}deg) scaleX(${1 - Math.min(0.3, Math.abs(ecart) / 120)})`;
        trace.style.transform = `translate3d(0, ${y - fin}px, 0)`;
        trace.firstElementChild.style.transform = `translate3d(0, ${fin - y}px, 0)`;
        reperes.forEach((r, i) => {
            const atteint = y >= r.y - 1;
            points.children[i].classList.toggle('atteint', atteint);
            if (atteint) points.children[i].classList.add('touche');
            etapes[i]?.el.classList.toggle('atteinte', atteint);
        });
        arrivee.classList.toggle('atteint', y >= fin - 1);
        for (const e of etapes) if (cible >= e.haut) e.el.classList.add('vue');
        const avance = (y - reperes[0].y) / (fin - reperes[0].y);
        jauge.style.transform = `scaleX(${avance})`;
        const ecrire = (n, t) => { if (n.textContent !== t) n.textContent = t; };
        ecrire(nm, `${Math.round(DISTANCE_NM * avance)} NM`);
        ecrire(min, `${Math.round(DUREE_MIN * avance)} min`);
        return Math.abs(ecart);
    }

    function boucle(t) {
        const dt = Math.min(64, t - (dernier || t - 16));
        dernier = t;
        const cible = borner(innerHeight * 0.6 - liste.getBoundingClientRect().top, reperes[0].y, fin);
        const reste = cible - y;
        if (Math.abs(reste) > 2) sens = Math.sign(reste);
        else if (sens < 0) sens = 1;
        y = Math.abs(reste) < 0.4 ? cible : y + reste * (1 - Math.exp(-dt / 110));
        const virage = dessiner(cible);
        if (y !== cible || virage > 0.5) image = requestAnimationFrame(boucle);
        else { image = 0; dernier = 0; }
    }
    const demander = () => { if (!image && large.matches && table.length) image = requestAnimationFrame(boucle); };

    function installer() {
        relever();
        if (!large.matches) return;
        if (anime) demander();
        else { y = fin; dessiner(fin); }
    }
    new ResizeObserver(installer).observe(liste);
    if (anime) addEventListener('scroll', demander, { passive: true });
})();
