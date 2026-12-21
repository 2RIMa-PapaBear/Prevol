(() => {
    const liste = document.querySelector('.etapes');
    const carte = document.querySelector('.hero .capture');
    if (!liste || !carte) return;

    const DISTANCE_NM = 61, DUREE_MIN = 37;
    const AVION = '<path d="M0-17C1.9-17 2.7-13.5 2.7-9.5V-6L19-4Q20.5-3.7 20.5-2V.2Q20.5 1.4 19 1.4L2.6 2.4 1.5 11 7 12.7V15.4L0 14.6-7 15.4V12.7L-1.5 11-2.6 2.4-19 1.4Q-20.5 1.4-20.5.2V-2Q-20.5-3.7-19-4L-2.7-6V-9.5C-2.7-13.5-1.9-17 0-17Z"/>';
    const HELICE = '<path class="helice" d="M-6.5-17.8H6.5"/>';
    // Décollage et atterrissage : l'avion grandit et son ombre s'écarte avec la hauteur (0 au sol, 1 en croisière)
    const palier = (v) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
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
        const svg = elem(`<svg class="hero-route" viewBox="0 0 1440 900" aria-hidden="true"><path class="vol" d="M${DEPART}L${ARRIVEE}" stroke-dasharray="${longueur}"/><g class="points-carte"><circle class="onde" r="26" cx="${DEPART[0]}" cy="${DEPART[1]}"/><circle class="onde" r="26" cx="${ARRIVEE[0]}" cy="${ARRIVEE[1]}"/></g><g class="ombre">${AVION}</g><g class="avion-carte">${HELICE}${AVION}</g></svg>`);
        carte.append(svg);
        const [trait, terrains, ombre, avion] = svg.children;
        const compteurs = [...document.querySelectorAll('.releve dd')].map(n => {
            const [, avant, valeur, apres] = n.textContent.match(/^(\D*)([\d.,]+)(.*)$/s);
            const decimales = valeur.split(/[.,]/)[1]?.length ?? 0;
            return { n, avant, apres, cible: Number(valeur.replace(',', '.')), decimales, virgule: valeur.includes(',') };
        });
        const poser = (t, chiffres = compteurs.map(() => t)) => {
            const h = Math.min(palier(t / 0.18), palier((1 - t) / 0.18));
            const x = DEPART[0] + (ARRIVEE[0] - DEPART[0]) * t, y = DEPART[1] + (ARRIVEE[1] - DEPART[1]) * t;
            const orientation = `rotate(${cap}) scale(${1.85 + 0.6 * h})`;
            trait.style.strokeDashoffset = longueur * (1 - t);
            avion.setAttribute('transform', `translate(${x} ${y}) ${orientation}`);
            ombre.setAttribute('transform', `translate(${x + 26 * h} ${y + 34 * h}) ${orientation}`);
            for (const [i, c] of compteurs.entries()) {
                const v = (c.cible * chiffres[i]).toFixed(c.decimales);
                c.n.textContent = c.avant + (c.virgule ? v.replace('.', ',') : v) + c.apres;
            }
        };
        if (reduit.matches) { poser(1); return; }
        poser(0);
        const DUREE = large.matches ? 2200 : 1800, DECALAGE = 70;
        let debut;
        const partir = () => requestAnimationFrame(function pas(t) {
            if (debut === undefined) { debut = t + 400; terrains.children[0].classList.add('touche'); avion.classList.add('en-route'); }
            const avance = (retard) => adoucir(borner((t - debut - retard) / DUREE, 0, 1));
            const p = avance(0);
            poser(p, compteurs.map((_, i) => avance(i * DECALAGE)));
            if (p === 1) { terrains.children[1].classList.add('touche'); avion.classList.remove('en-route'); }
            if (t < debut + DUREE + DECALAGE * compteurs.length) requestAnimationFrame(pas);
        });
        // Le vol part quand le METAR est décodé et le verdict posé
        const verdict = carte.querySelector('.verdict');
        Promise.allSettled((verdict?.getAnimations() ?? []).map(a => a.finished)).then(partir);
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

    const cuve = document.querySelector('.jauge');
    if (cuve && anime) {
        const parts = [...cuve.children].map(i => ({ i, litres: parseFloat(getComputedStyle(i).flexGrow) }));
        const total = parts.reduce((s, p) => s + p.litres, 0);
        let attente = 0;
        const remplir = () => {
            attente = 0;
            const haut = cuve.getBoundingClientRect().top;
            if (haut < -100 || haut > innerHeight + 100) return;
            let reste = borner((innerHeight * 0.88 - haut) / (innerHeight * 0.38), 0, 1) * total;
            for (const { i, litres } of parts) {
                i.style.setProperty('--plein', borner(reste / litres, 0, 1).toFixed(3));
                reste -= litres;
            }
        };
        addEventListener('scroll', () => { attente ||= requestAnimationFrame(remplir); }, { passive: true });
        remplir();
    }

    const eventail = document.querySelector('.eventail');
    if (eventail && anime) new IntersectionObserver((entrees, obs) => {
        if (entrees.some(e => e.isIntersecting)) { eventail.classList.add('ouvert'); obs.disconnect(); }
    }, { threshold: 0.45 }).observe(eventail);

    const calque = elem(`<li class="vol-calque" role="presentation" aria-hidden="true"><svg class="prevue"><path/></svg><div class="trace"><svg><path class="vol"/></svg></div><svg class="points">${
        etapes.map((_, i) => `<g><circle class="onde" r="11"/>${i ? '<path class="point" d="M0-9 9 7H-9Z"/>' : '<circle class="point" r="8"/>'}</g>`).join('')}<g><circle class="onde" r="11"/><circle class="point" r="8"/></g></svg><p class="arrivee">Avignon (LFMV)</p><svg class="avion ombre" viewBox="-24 -24 48 48">${AVION}</svg><svg class="avion" viewBox="-24 -24 48 48">${HELICE}${AVION}</svg></li>`);
    liste.append(calque);
    const [prevue, trace, points, arrivee, ombre, avion] = calque.children;
    const journal = elem(`<div class="log-nav" aria-hidden="true"><span>LFLU</span><span class="log-ligne"><i></i></span><span>LFMV</span><b class="log-nm"></b><b class="log-min"></b></div>`);
    if (anime) liste.before(journal);
    const [, ligne, , nm, min] = journal.children;
    const jauge = ligne.firstElementChild;

    let table = [], fin = 0, reperes = [], y = 0, vitesse = 0, angle = 180, inclinaison = 0, sens = 1, image = 0, dernier = 0;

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

    function dessiner(cible, dt = 1e4) {
        const p = surLaRoute(y);
        let ecart = (p.cap + (sens < 0 ? 180 : 0) - angle) % 360;
        if (ecart > 180) ecart -= 360; else if (ecart < -180) ecart += 360;
        const suivre = (constante) => 1 - Math.exp(-dt / constante);
        angle += ecart * suivre(130);
        inclinaison += (Math.min(0.34, Math.abs(ecart) / 90) - inclinaison) * suivre(180);
        const h = Math.min(palier((y - reperes[0].y) / 170), palier((fin - y) / 170));
        const pose = `rotate(${angle}deg) scale(${(0.8 + 0.2 * h) * (1 - inclinaison)}, ${0.8 + 0.2 * h})`;
        avion.style.transform = `translate3d(${p.x}px, ${y}px, 0) ${pose}`;
        ombre.style.transform = `translate3d(${p.x + 13 * h}px, ${y + 17 * h}px, 0) ${pose}`;
        trace.style.transform = `translate3d(0, ${y - fin}px, 0)`;
        trace.firstElementChild.style.transform = `translate3d(0, ${fin - y}px, 0)`;
        reperes.forEach((r, i) => {
            const atteint = y >= r.y - 1;
            points.children[i].classList.toggle('atteint', atteint);
            if (atteint) points.children[i].classList.add('touche');
            etapes[i]?.el.classList.toggle('atteinte', atteint);
        });
        const suivant = reperes.findIndex(r => y < r.y - 1);
        [...points.children].forEach((g, i) => g.classList.toggle('suivant', i === suivant));
        arrivee.classList.toggle('atteint', y >= fin - 1);
        for (const e of etapes) if (cible >= e.haut) e.el.classList.add('vue');
        const avance = (y - reperes[0].y) / (fin - reperes[0].y);
        jauge.style.transform = `scaleX(${avance})`;
        const ecrire = (n, t) => { if (n.textContent !== t) n.textContent = t; };
        ecrire(nm, `${Math.round(DISTANCE_NM * avance)} NM`);
        ecrire(min, `${Math.round(DUREE_MIN * avance)} min`);
        return Math.abs(ecart) + inclinaison * 10;
    }

    // Entre deux points, l'avion accélère puis ralentit : au passage d'un point il avance à 35 % de la vitesse du défilement
    function ralentir(v) {
        const i = reperes.findIndex(r => v < r.y);
        if (i < 1) return v;
        const [a, b] = [reperes[i - 1].y, reperes[i].y];
        const f = (v - a) / (b - a);
        return a + (b - a) * (f - 0.65 * Math.sin(2 * Math.PI * f) / (2 * Math.PI));
    }

    function boucle(t) {
        const dt = Math.min(64, t - (dernier || t - 16));
        dernier = t;
        const cible = ralentir(borner(innerHeight * 0.6 - liste.getBoundingClientRect().top, reperes[0].y, fin));
        const reste = cible - y;
        if (Math.abs(reste) > 2) sens = Math.sign(reste);
        else if (sens < 0) sens = 1;
        // Ressort à l'amortissement critique : l'avion prend de la vitesse puis ralentit, sans dépasser
        const w = 13;
        for (let t = dt / 1000; t > 0; t -= 0.008) {
            const pas = Math.min(t, 0.008);
            vitesse += (w * w * (cible - y) - 2 * w * vitesse) * pas;
            y += vitesse * pas;
        }
        if (Math.abs(cible - y) < 0.4 && Math.abs(vitesse) < 8) { y = cible; vitesse = 0; }
        y = borner(y, reperes[0].y, fin);
        avion.classList.toggle('en-route', y !== cible);
        const virage = dessiner(cible, dt);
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
