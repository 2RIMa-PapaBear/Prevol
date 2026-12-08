const ENTITES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', deg: '°' };

function _texte(html) {
    return String(html || '')
        .replace(/<br[^>]*>/gi, ' / ')
        .replace(/<[^>]+>/g, '')
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
        .replace(/&([a-z]+);/gi, (m, n) => ENTITES[n.toLowerCase()] ?? m)
        .replace(/\s+/g, ' ')
        .trim();
}

export function lignesEnr331(html) {
    const debut = html.search(/3\.3\.1\.1\b/);
    if (debut < 0) throw new Error('section ENR 3.3.1.1 introuvable');
    const suite = html.slice(debut).search(/3\.3\.2\b(?:<[^>]*>|\s)*ITIN/);
    const fin = suite < 0 ? html.length : debut + suite;
    const zone = html.slice(debut, fin);
    const lignes = [];
    for (const tr of zone.match(/<tr\b[\s\S]*?<\/tr>/g) || []) {
        const cellules = [];
        for (const m of tr.matchAll(/<td\b([^>]*?)(?:\/>|>([\s\S]*?)<\/td>)/g)) {
            cellules.push({ t: _texte(m[2]), fort: /\bstrong\b/.test(m[1]) });
        }
        if (cellules.length) lignes.push(cellules);
    }
    return lignes;
}

const RE_DMS = /(\d{1,3})\s*°\s*(\d{1,2})\s*['’]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["”]|['’]{2})?\s*([NSEW])?/g;
const RE_RADIAL = /(\d{3})\s*°\s*\/\s*(\d+(?:[.,]\d+)?)\s*NM\s*([A-Z]{2,3})\b/;

function _dms(m) {
    return +m[1] + +m[2] / 60 + parseFloat(m[3].replace(',', '.')) / 3600;
}

export function coordonnees(s) {
    const t = [...String(s).matchAll(RE_DMS)];
    const out = [];
    for (let i = 0; i + 1 < t.length; i += 2) {
        const a = t[i], b = t[i + 1];
        const lat = _dms(a) * (a[4] === 'S' ? -1 : 1);
        const lon = _dms(b) * (b[4] === 'W' ? -1 : 1);
        if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
        out.push({ lat, lon, debut: a.index });
    }
    return out;
}

export function pointDepuisRadial(lat, lon, radialMag, distNm, declinaison) {
    const R = 3440.065;
    const brg = (radialMag + declinaison) * Math.PI / 180;
    const d = distNm / R;
    const p1 = lat * Math.PI / 180, l1 = lon * Math.PI / 180;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(brg));
    const l2 = l1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    return { lat: p2 * 180 / Math.PI, lon: l2 * 180 / Math.PI };
}

function _sansAccent(s) {
    return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function _etiquette(avant) {
    let s = avant.replace(/^[*\s\-–]+/, '').replace(/[\s,:\-–(]+$/, '').trim();
    const arp = s.match(/^ARP\s+(LF[A-Z]{2})\b/);
    if (arp) return { code: arp[1], nom: `ARP ${arp[1]}` };
    const m = s.match(/^([A-Z][A-Z0-9]{0,4}(?:\(\d\))?)(?=\s*(?:[-–:,]|\s|$))(?:\s*\(([^)]*)\))?\s*[-–:,]?\s*(.*)$/);
    if (m && !/^(AD|VOR|ZONE|CTR|TMA)$/.test(m[1])) {
        const nom = [m[2], m[3]].filter(Boolean).join(' - ').replace(/[\s,:\-–(.]+$/, '').trim();
        return { code: m[1].replace(/\(\d\)$/, ''), nom: nom || null };
    }
    return { code: null, nom: s.replace(/[\s.]+$/, '') || null };
}

const RE_ZONE = /^(ZONES? |Zone |CTR |TMA |CTA |LFR |LF-R |TRANSIT |LA MOLE|PARC NATIONAL)/;
const RE_ITI = /^(Itinéraires?|Cheminement|Transit|Couloir)\b/i;
const RE_ENTETE = /^(ITINERAIRES DE TRANSIT|DAY VFR|3\.3\.1\.2|VFR DAY)/;

export function categorieGenerale(rem) {
    const r = rem.join(' ');
    if (/obligatoires? sans (obligation de )?contact radio/i.test(r)) return 'obligatoire-sans-radio';
    if (/itin[ée]raires?( de transit)? obligatoires?/i.test(r)) return 'obligatoire-radio';
    return 'recommande';
}

export function troncons(rem) {
    const out = [];
    for (const m of rem.join(' · ').matchAll(/Tron[çc]on\s+([A-Z][A-Z0-9]*(?:\s*-\s*[A-Z][A-Z0-9]*)+)\s*:?\s*(recommandé|obligatoire)/gi)) {
        out.push({ codes: m[1].split(/\s*-\s*/), cat: /oblig/i.test(m[2]) ? 'obligatoire-radio' : 'recommande' });
    }
    return out;
}

export function categoriesSegments(branche, generale, liste) {
    const cats = branche.slice(1).map(() => generale);
    for (const t of liste) {
        for (let k = 0; k + 1 < t.codes.length; k++) {
            const i = branche.findIndex(p => p.code === t.codes[k]);
            const j = branche.findIndex(p => p.code === t.codes[k + 1]);
            if (i >= 0 && j >= 0 && Math.abs(i - j) === 1) cats[Math.min(i, j)] = t.cat;
        }
    }
    return cats;
}

export function estConditionnel(rem) {
    return /lorsque|hors activation|du \d{1,2} \S+ au \d{1,2} \S+|si R ?\d/i.test(rem.join(' '));
}

export const estSensUnique = (rem) => /sens unique/i.test(rem.join(' '));
export const pointsTousObligatoires = (rem) => /les points de (report|compte[- ]rendu) sont des points de (report|compte[- ]?rendu)( -)? obligatoire/i.test(rem.join(' '));
export function pointsObligatoires(rem) {
    return [...rem.join(' ').matchAll(/le point ([A-Z][A-Z0-9]*) est un point de (?:report|compte[- ]rendu) obligatoire/gi)].map(m => m[1]);
}
export const estHelico = (rem) => /r[ée]serv[ée]s?( prioritairement)? aux HEL/i.test(rem.join(' '));

export function analyserEnr331(html, ctx = {}) {
    const { navaids = [], aerodromes = [], declinaison = () => 0, corrections = {} } = ctx;
    const lignes = lignesEnr331(html);
    const zones = [];
    const ignores = [];
    let fir = null, zone = null, iti = null, horsEspaces = false, alternative = false, brancheDepuis = null;
    let zoneDeLaLigne = false, itisDeLaLigne = [];

    const nouvelleZone = (nom) => {
        zone = { fir, nom, horsEspaces, alt: [], rem: [], itineraires: [] };
        zones.push(zone);
        iti = null;
        zoneDeLaLigne = true;
    };
    const nouvelIti = (nom) => {
        if (!zone) nouvelleZone(fir || '?');
        iti = { nom, branches: [[]], alt: [], rem: [] };
        zone.itineraires.push(iti);
        itisDeLaLigne.push(iti);
        alternative = false;
    };
    const ajouterTexte = (liste, t) => {
        const s = t.replace(/^[/\s]+|[/\s]+$/g, '').trim();
        if (s && s !== '*' && !liste.includes(s)) liste.push(s);
    };
    const corr = () => corrections[zone?.nom] || {};
    const ajouterPoint = (p, debutMarque) => {
        if (debutMarque && iti && iti.branches.some(b => b.length) && !corr().joindre) nouvelIti(null);
        if (!iti) nouvelIti(null);
        const depuis = brancheDepuis || corr().depuis?.[p.code];
        let br = iti.branches[iti.branches.length - 1];
        const meme = (a) => (a.code && a.code === p.code) || (Math.abs(a.lat - p.lat) < 1e-4 && Math.abs(a.lon - p.lon) < 1e-4);
        if (depuis) {
            const i = br.findIndex(a => a.code === depuis);
            if (i >= 0) { br = br.slice(0, i + 1); iti.branches.push(br); }
            brancheDepuis = null;
        } else if (alternative && br.length) {
            const i = br.findIndex(meme);
            br = i >= 0 ? br.slice(0, i + 1) : br.slice(0, -1);
            iti.branches.push(br);
            alternative = false;
            if (i >= 0) return;
        }
        if (br.length && meme(br[br.length - 1])) return;
        br.push(p);
    };

    const placer = (seg, prefixe = '') => {
        const coords = coordonnees(seg);
        if (coords.length) {
            const { code, nom } = _etiquette([prefixe, seg.slice(0, coords[0].debut)].filter(Boolean).join(' / '));
            coords.forEach((c, k) => ajouterPoint({ code: k ? null : code, nom: k ? null : nom, lat: c.lat, lon: c.lon }, false));
            return true;
        }
        const r = seg.match(RE_RADIAL);
        if (r) {
            const ref = zone?.itineraires.flatMap(i => i.branches.flat()).concat(zones.flatMap(z => z.itineraires.flatMap(i => i.branches.flat())).slice(-3));
            const cx = ref?.length ? ref.reduce((s, a) => s + a.lat, 0) / ref.length : 46.5;
            const cy = ref?.length ? ref.reduce((s, a) => s + a.lon, 0) / ref.length : 2.5;
            const vor = navaids.filter(n => n.ident === r[3] && n.lat > 41 && n.lat < 52 && n.lon > -6 && n.lon < 10)
                .sort((a, b) => Math.hypot(a.lat - cx, a.lon - cy) - Math.hypot(b.lat - cx, b.lon - cy))[0];
            if (!vor) { ignores.push(`${zone?.nom} : ${seg} (VOR ${r[3]} inconnu)`); return true; }
            const pos = pointDepuisRadial(vor.lat, vor.lon, +r[1], parseFloat(r[2].replace(',', '.')), declinaison(vor.lat, vor.lon));
            const { code, nom } = _etiquette([prefixe, seg.slice(0, r.index)].filter(Boolean).join(' / '));
            ajouterPoint({ code, nom, lat: pos.lat, lon: pos.lon, radial: `${r[1]}°/${r[2].replace(',', '.')} NM ${r[3]}` }, false);
            return true;
        }
        const ad = seg.match(/^AD\s+(.+?)\s*$/);
        if (ad) {
            const q = _sansAccent(ad[1]);
            const a = aerodromes.find(x => /^LF/.test(x.icao) && _sansAccent(x.name).includes(q));
            if (a) { ajouterPoint({ code: a.icao, nom: `AD ${ad[1]}`, lat: a.lat, lon: a.lon }, false); return true; }
        }
        return false;
    };

    for (const cellules of lignes) {
        const c1 = cellules[0]?.t || '';
        const fort = !!cellules[0]?.fort;
        const c2 = cellules.length >= 3 ? cellules[1].t : '';
        const c3 = cellules.length >= 3 ? cellules[2].t : (cellules[1]?.t || '');
        if (/^3\.3\.1\.2\b/.test(c1)) { horsEspaces = true; continue; }
        if (RE_ENTETE.test(c1)) continue;
        if (/^FIR [A-Z]/.test(c1) && !/\d/.test(c1)) { fir = c1; zone = null; iti = null; continue; }
        if (!fir) continue;

        zoneDeLaLigne = false;
        itisDeLaLigne = [];
        const segments = c1.replace(/(\d{3})\s*°\s*\/\s*(\d)/g, '$1°\u0001$2')
            .split(/\s+\/\s*|\s*\/\s+|^\/|\/$/)
            .map(s => s.replace(/\u0001/g, '/').trim());
        const aPosition = (s) => coordonnees(s).length > 0 || RE_RADIAL.test(s);
        if (RE_ZONE.test(c1.replace(/^\*\s*/, '')) && !segments.some(aPosition) && !segments.some(s => RE_ITI.test(s))) {
            nouvelleZone(segments.filter(s => s && s !== '*').join(' / ').replace(/^\*\s*/, '').replace(/\s*:\s*$/, ''));
            if (c2) ajouterTexte(zone.alt, c2);
            if (c3) ajouterTexte(zone.rem, c3);
            continue;
        }
        let itiDeCetteCellule = null;
        let premier = true;
        let enAttente = [];
        let marqueEnAttente = false;
        for (let s = 0; s < segments.length; s++) {
            let seg = segments[s];
            if (!seg) continue;
            const suivant = segments.slice(s + 1).find(Boolean);
            if (!coordonnees(seg).length && RE_RADIAL.test(seg) && suivant && coordonnees(suivant)[0]?.debut === 0) {
                enAttente.push(seg.replace(/^\*\s*/, ''));
                marqueEnAttente ||= /^\*/.test(seg) || (premier && fort);
                premier = false;
                continue;
            }
            let marque = /^\*/.test(seg) || (premier && fort);
            premier = false;
            seg = seg.replace(/^\*\s*/, '').replace(/^-\s+/, '').trim();
            if (!seg) continue;
            if (/^ou$/i.test(seg)) { alternative = true; continue; }
            if (/^ou\s+/i.test(seg)) { alternative = true; seg = seg.replace(/^ou\s+/i, ''); }
            if (/^puis\s+/i.test(seg)) { seg = seg.replace(/^puis\s+/i, ''); marque = false; }
            if (alternative) marque = false;
            if (RE_ZONE.test(seg) && !aPosition(seg)) {
                nouvelleZone(seg.replace(/\s*:\s*$/, ''));
                enAttente = [];
                continue;
            }
            if (RE_ITI.test(seg) && !aPosition(seg)) {
                if (!(itiDeCetteCellule && itiDeCetteCellule === iti && !iti.branches.some(b => b.length))) {
                    nouvelIti(seg.replace(/\s*:\s*$/, ''));
                    itiDeCetteCellule = iti;
                }
                enAttente = [];
                continue;
            }
            if (/^Pour la sortie/i.test(seg)) continue;
            if (!aPosition(seg)) {
                if (/^AD\s/.test(seg) && placer(seg)) continue;
                enAttente.push(seg);
                marqueEnAttente ||= marque;
                continue;
            }
            if (marque || marqueEnAttente) {
                if (iti && iti.branches.some(b => b.length) && !corr().joindre) nouvelIti(null);
            }
            placer(seg, enAttente.join(' / '));
            enAttente = [];
            marqueEnAttente = false;
        }
        for (const t of enAttente) {
            if (t.length > 3) {
                if (iti || zone) ajouterTexte((iti || zone).rem, t);
                ignores.push(`${zone?.nom ?? fir} : ${t}`);
            }
        }
        const cibles = zoneDeLaLigne && zone ? [zone] : itisDeLaLigne.length > 1 ? itisDeLaLigne : [iti || zone].filter(Boolean);
        for (const cible of cibles) {
            if (c2) ajouterTexte(cible.alt, c2);
            if (c3) ajouterTexte(cible.rem, c3);
        }
    }
    for (const z of zones) {
        if (!corrections[z.nom]?.partager) continue;
        for (const it of z.itineraires) { for (const t of it.rem) ajouterTexte(z.rem, t); it.rem = []; }
    }

    const itineraires = [];
    for (const z of zones) {
        for (const it of z.itineraires) {
            const branches = it.branches.filter(b => b.length >= 2);
            if (!branches.length) continue;
            const rem = [...z.rem, ...it.rem];
            const generale = categorieGenerale(rem);
            const liste = troncons(rem);
            const cats = branches.map(b => categoriesSegments(b, generale, liste));
            const toutes = [...new Set(cats.flat())];
            itineraires.push({
                fir: z.fir,
                zone: z.nom,
                nom: it.nom,
                horsEspaces: z.horsEspaces,
                cat: toutes.length === 1 ? toutes[0] : 'mixte',
                segments: toutes.length === 1 ? undefined : cats,
                conditionnel: estConditionnel(rem) || undefined,
                sensUnique: estSensUnique(rem) || undefined,
                helico: estHelico(rem) || undefined,
                reportObligatoire: pointsTousObligatoires(rem) ? true : (pointsObligatoires(rem).length ? pointsObligatoires(rem) : undefined),
                alt: (it.alt.length ? it.alt : z.alt).join(' · ') || null,
                rem: rem.join(' · ') || null,
                branches: branches.map(b => b.map(p => {
                    const o = [Math.round(p.lat * 1e5) / 1e5, Math.round(p.lon * 1e5) / 1e5, p.code || null, p.nom || null];
                    if (p.radial) o.push(p.radial);
                    return o;
                })),
            });
        }
    }
    return { itineraires, ignores };
}

const AD_MED = { CANNES: 'LFMD', NICE: 'LFMN', AJACCIO: 'LFKJ', BASTIA: 'LFKB', CALVI: 'LFKC' };
const _dansMed = (p) => p.lat > 40.5 && p.lat < 44.5 && p.lon > 5.5 && p.lon < 10.5;

export function texteMediterranee(html) {
    const t = _texte(html);
    const debut = t.search(/MEDITERRANEE OCCIDENTALE\s*:\s*ITINERAIRES/);
    if (debut < 0) throw new Error('ENR 3.3.3 Méditerranée occidentale introuvable');
    const fin = t.slice(debut).search(/3\s*PROCEDURES/);
    return t.slice(debut, fin < 0 ? undefined : debut + fin);
}

export function bulletsMediterranee(texte) {
    const parties = [
        { cle: 'permanent', re: /2\.1\s*Itin.raires permanents/ },
        { cle: 'continent-corse', re: /2\.2\.1\s*Entre le continent/ },
        { cle: 'italie-corse', re: /2\.2\.2\s*Entre l.Italie/ },
        { cle: 'raccordement', re: /2\.3\s*Raccordement/ },
    ].map(p => ({ ...p, i: texte.search(p.re) }));
    if (parties.some(p => p.i < 0)) throw new Error('structure de l’ENR 3.3.3 Méditerranée modifiée');
    const res = [];
    parties.forEach((p, k) => {
        if (p.cle === 'raccordement') return;
        const bloc = texte.slice(p.i, parties[k + 1].i);
        let condition = '';
        const morceaux = bloc.split('•');
        morceaux.forEach((m, j) => {
            if (j === 0) { condition = _conditionMed(m); return; }
            const fr = (j - 1) % 2 === 0;
            const [route, ...suite] = m.split(/(?<=[.,;)])\s*(?=Ces itinéraires)/);
            if (fr) res.push({ partie: p.cle, texte: route.trim(), condition });
            const nouvelle = _conditionMed(suite.join(' '));
            if (nouvelle) condition = nouvelle;
        });
    });
    return res;
}

function _conditionMed(s) {
    const i = s.search(/Ces itinéraires/);
    if (i < 0) return '';
    const anglais = /\b(routes?|available|by day|by night|areas|information concerning|User’s|They are|usable|connected)\b/;
    return s.slice(i).split(/(?<=[.:;])\s*-?\s*|\s+-\s+/)
        .map(f => f.replace(/^-\s*/, '').replace(/[;:]\s*$/, '').trim())
        .filter(f => f && !anglais.test(f))
        .join(' ; ').replace(/\s+/g, ' ').replace(/ ; \/ /g, ' ; ').replace(/\. ;/g, ' ;').replace(/uniquement ; /, 'uniquement : ');
}

export function analyserMediterranee(html, ctx = {}) {
    const { navaids = [], aerodromes = [], vrps = [], fixes = {}, statuts = {} } = ctx;
    const itineraires = [], ignores = [], reports = {};
    for (const b of bulletsMediterranee(texteMediterranee(html))) {
        const rem = [];
        let corps = b.texte.replace(/\.\s*$/, '');
        corps = corps.replace(/\(([^)]*)\)/g, (_, r) => { rem.push(r.trim()); return ''; }).trim();
        const apres = corps.match(/\.\s+(.+)$/);
        if (apres) { rem.push(apres[1].trim()); corps = corps.slice(0, apres.index); }
        const points = [];
        let ok = true;
        for (let tok of corps.split(/\s+[-–]\s+|\s+–\s*/).map(s => s.trim()).filter(Boolean)) {
            const dir = tok.match(/\s+en direction (?:de l'|de |du |d')(.+)$/i);
            if (dir) { rem.push(`vers ${dir[1].trim()}`); tok = tok.slice(0, dir.index); }
            tok = tok.replace(/,$/, '').replace(/^[Pp]oint\s+/, '').trim();
            const p = _pointMed(tok, { navaids, aerodromes, vrps, fixes, precedent: points[points.length - 1] });
            if (p === 'ignore') { rem.push(`depuis ${tok}`); continue; }
            if (!p) { ignores.push(`Méditerranée : ${tok} (${b.texte.slice(0, 60)})`); ok = false; break; }
            points.push(p);
            const s = statuts[tok.toUpperCase()];
            if (s && !p.aerodrome) reports[`${p.lat},${p.lon}`] = s;
        }
        if (!ok || points.length < 2) continue;
        const helico = /réservé aux hélicoptères/i.test(rem.join(' '));
        if (b.condition) rem.push(b.condition);
        const nom = points.map(p => p.libelle).join(' - ');
        itineraires.push({
            fir: 'MARSEILLE',
            zone: 'Survol de la Méditerranée occidentale',
            nom: b.partie === 'permanent' ? `Itinéraire permanent : ${nom}`
                : b.partie === 'continent-corse' ? `Itinéraire complémentaire Continent – Corse : ${nom}`
                    : `Itinéraire complémentaire Italie – Corse : ${nom}`,
            src: 'ENR 3.3.3',
            horsEspaces: false,
            cat: 'obligatoire-radio',
            conditionnel: b.partie !== 'permanent' || undefined,
            helico: helico || undefined,
            alt: /1000ft AMSL de jour/.test(b.condition) ? '1000 ft AMSL maximum de jour' : null,
            rem: ['Plan de vol obligatoire, contact radio permanent avec NICE, AJACCIO ou BASTIA INFO (FRA.5006, ENR 3.3.3 § 3)', ...rem].join(' · '),
            branches: [points.map(p => [p.lat, p.lon, p.code, p.nom])],
        });
    }
    return { itineraires, ignores, reports };
}

function _pointMed(tok, { navaids, aerodromes, vrps, fixes, precedent }) {
    const r5 = (v) => Math.round(v * 1e5) / 1e5;
    const t = tok.toUpperCase();
    const vor = t.match(/^(?:VOR\s+)?([A-Z]{3})$/);
    if (vor) {
        const n = navaids.find(x => x.ident === vor[1] && _dansMed(x));
        return n && { lat: r5(n.lat), lon: r5(n.lon), code: vor[1], nom: `VOR ${vor[1]}`, libelle: vor[1] };
    }
    if (AD_MED[t]) {
        const a = aerodromes.find(x => x.icao === AD_MED[t]);
        return a && { lat: r5(a.lat), lon: r5(a.lon), code: a.icao, nom: `AD ${tok}`, libelle: tok, aerodrome: true };
    }
    if (t === 'MONACO') return 'ignore';
    if (fixes[t]) return { lat: r5(fixes[t].lat), lon: r5(fixes[t].lon), code: t, nom: null, libelle: t };
    const ad = t.match(/^([A-Z]{1,3}\d?)\s+([A-Z]+)$/);
    if (ad && AD_MED[ad[2]]) {
        const v = vrps.find(x => x.name === `${AD_MED[ad[2]].slice(2)}-${ad[1]}`);
        return v && { lat: r5(v.lat), lon: r5(v.lon), code: ad[1], nom: `${ad[1]} ${_casse(ad[2])}${v.desc ? ` - ${v.desc}` : ''}`, libelle: tok };
    }
    if (/^[A-Z]{2}$/.test(t)) {
        const ref = precedent || { lat: 42.8, lon: 8.3 };
        const v = vrps.filter(x => x.name.split('-').pop() === t && _dansMed(x))
            .sort((a, b) => Math.hypot(a.lat - ref.lat, a.lon - ref.lon) - Math.hypot(b.lat - ref.lat, b.lon - ref.lon))[0];
        return v && { lat: r5(v.lat), lon: r5(v.lon), code: t, nom: v.desc && !/^SIV\b/.test(v.desc) ? v.desc : null, libelle: t };
    }
    return null;
}

const _casse = (s) => s.charAt(0) + s.slice(1).toLowerCase();

export function lireFixesAixm(xml, idents) {
    const out = {};
    for (const id of idents) {
        const m = xml.match(new RegExp(`<DpnUid[^>]*>\\s*<codeId>${id}</codeId>\\s*<geoLat>([^<]+)</geoLat>\\s*<geoLong>([^<]+)</geoLong>`));
        if (m) out[id] = { lat: _geoAixm(m[1]), lon: _geoAixm(m[2]) };
    }
    return out;
}

function _geoAixm(s) {
    const m = s.match(/^(\d+(?:\.\d+)?)([NSEW])$/);
    if (!m) return NaN;
    const [ent, dec = ''] = m[1].split('.');
    const deg = m[1].includes('.') && ent.length <= 3 ? parseFloat(m[1])
        : (() => { const lon = /[EW]/.test(m[2]); const d = lon ? 3 : 2; const v = ent.padStart(d + 4, '0'); return +v.slice(0, d) + +v.slice(d, d + 2) / 60 + parseFloat(v.slice(d + 2) + (dec ? '.' + dec : '')) / 3600; })();
    return /[SW]/.test(m[2]) ? -deg : deg;
}

export function accrocherAuxVrp(itineraires, vrps, toleranceNm = 2.5) {
    let n = 0;
    for (const it of itineraires) for (const b of it.branches) for (const p of b) {
        if (!p[2] || /^(LF|LS)[A-Z]{2}$/.test(p[2])) continue;
        const v = vrps.map(x => ({ x, d: Math.hypot((x.lat - p[0]) * 60, (x.lon - p[1]) * 60 * Math.cos(p[0] * Math.PI / 180)) }))
            .filter(o => o.x.name.split('-').pop() === p[2] && o.d < toleranceNm).sort((a, b) => a.d - b.d)[0];
        if (!v) continue;
        p[0] = Math.round(v.x.lat * 1e5) / 1e5;
        p[1] = Math.round(v.x.lon * 1e5) / 1e5;
        p.length = 4;
        n++;
    }
    return n;
}
