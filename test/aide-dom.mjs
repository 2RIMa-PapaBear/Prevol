const VIDES = new Set(['input', 'img', 'br', 'path', 'circle', 'line', 'rect']);

class Texte {
    constructor(v) { this.nodeType = 3; this.nodeValue = v; }
    get textContent() { return this.nodeValue; }
}

export class Element {
    constructor(nom) {
        this.nodeType = 1; this.nom = nom; this.attributs = {}; this.childNodes = []; this.parent = null;
        this.dataset = {}; this.style = {}; this.ecouteurs = {}; this.hidden = false; this.isConnected = true;
        const el = this;
        this.classList = {
            contains: (c) => el.className.split(' ').includes(c),
            add: (c) => { if (!this.classList.contains(c)) el.className = `${el.className} ${c}`.trim(); },
            remove: (c) => { el.className = el.className.split(' ').filter(x => x !== c).join(' '); },
            toggle: (c, oui) => { (oui ? this.classList.add : this.classList.remove)(c); },
        };
    }
    get children() { return this.childNodes.filter(n => n.nodeType === 1); }
    get content() { return this; }
    get className() { return this.attributs.class || ''; }
    set className(v) { this.attributs.class = v; }
    get id() { return this.attributs.id || ''; }
    set id(v) { this.attributs.id = v; }
    get title() { return this.attributs.title || ''; }
    set title(v) { this.attributs.title = v; }
    getAttribute(a) { return this.attributs[a] ?? null; }
    setAttribute(a, v) { this.attributs[a] = String(v); }
    removeAttribute(a) { delete this.attributs[a]; }
    get textContent() { return this.childNodes.map(n => n.textContent).join(''); }
    set textContent(v) { this.childNodes = [new Texte(v)]; }
    set innerHTML(html) { this.childNodes = analyser(html); for (const n of this.childNodes) n.parent = this; }
    appendChild(n) { if (n.parent) n.parent.childNodes = n.parent.childNodes.filter(x => x !== n); n.parent = this; this.childNodes.push(n); return n; }
    append(...ns) { ns.forEach(n => this.appendChild(n)); }
    remove() { if (this.parent) this.parent.childNodes = this.parent.childNodes.filter(x => x !== this); this.isConnected = false; }
    addEventListener(nom, f) { this.ecouteurs[nom] = f; }
    *descendants() { for (const e of this.children) { yield e; yield* e.descendants(); } }
    querySelector(s) {
        const [premier, ...suite] = s.split(' '), nom = premier.replace(/^[.#]/, '');
        const attribut = premier.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
        for (const e of this.descendants()) {
            const trouve = attribut ? attribut[1] in e.attributs && (attribut[2] ?? e.attributs[attribut[1]]) === e.attributs[attribut[1]]
                : premier[0] === '.' ? e.classList.contains(nom) : premier[0] === '#' ? e.attributs.id === nom : e.nom === nom;
            const cible = trouve && (suite.length ? e.querySelector(suite.join(' ')) : e);
            if (cible) return cible;
        }
        return null;
    }
}

function analyser(html) {
    const racine = new Element('racine'), pile = [racine];
    for (const [, balise, fin, nom, attrs, texte] of html.matchAll(/(<(\/?)([a-z][a-z0-9]*)((?:\s+[a-zA-Z-]+(?:="[^"]*")?)*)\s*\/?>)|([^<]+)/g)) {
        const parent = pile.at(-1);
        if (!balise) { parent.childNodes.push(new Texte(texte)); continue; }
        if (fin) { pile.pop(); continue; }
        const el = new Element(nom);
        for (const [, a, v] of attrs.matchAll(/([a-zA-Z-]+)(?:="([^"]*)")?/g)) el.attributs[a] = v ?? '';
        el.parent = parent;
        parent.childNodes.push(el);
        if (!VIDES.has(nom)) pile.push(el);
    }
    return racine.childNodes;
}

export const lucideFactice = {
    createIcons({ root }) { for (const e of root.descendants()) if (e.nom === 'i' && e.attributs['data-lucide']) e.nom = 'svg'; },
};
