import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const sha256 = (donnees) => crypto.createHash('sha256').update(donnees).digest('hex');
const hmac = (cle, texte) => crypto.createHmac('sha256', cle).update(texte).digest();
const encoder = (s) => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
export const VIDE = sha256('');

export function signerV4({ methode, url, entetes = {}, empreinteCorps = VIDE, cle, secret, region = 'auto', service = 's3', date = new Date() }) {
    const u = new URL(url);
    const amzDate = date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const jour = amzDate.slice(0, 8);
    const tous = { ...Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), String(v).trim()])),
        host: u.host, 'x-amz-content-sha256': empreinteCorps, 'x-amz-date': amzDate };
    const noms = Object.keys(tous).sort();
    const requeteCanonique = [...u.searchParams].map(([k, v]) => [encoder(k), encoder(v)])
        .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
        .map(([k, v]) => `${k}=${v}`).join('&');
    const chemin = u.pathname.split('/').map(s => encoder(decodeURIComponent(s))).join('/');
    const canonique = [methode, chemin, requeteCanonique, noms.map(n => `${n}:${tous[n]}\n`).join(''), noms.join(';'), empreinteCorps].join('\n');
    const portee = `${jour}/${region}/${service}/aws4_request`;
    const aSigner = ['AWS4-HMAC-SHA256', amzDate, portee, sha256(canonique)].join('\n');
    const kSign = hmac(hmac(hmac(hmac('AWS4' + secret, jour), region), service), 'aws4_request');
    const signature = crypto.createHmac('sha256', kSign).update(aSigner).digest('hex');
    return {
        ...tous,
        authorization: `AWS4-HMAC-SHA256 Credential=${cle}/${portee}, SignedHeaders=${noms.join(';')}, Signature=${signature}`,
    };
}

export function typeContenu(nom) {
    if (nom.endsWith('.json')) return 'application/json; charset=utf-8';
    if (nom.endsWith('.gz')) return 'application/gzip';
    if (nom.endsWith('.pdf')) return 'application/pdf';
    if (nom.endsWith('.png')) return 'image/png';
    return 'application/octet-stream';
}

export function cacheControl(cle) {
    if (/\/empreintes\.json$|\/index\.json$|cells-vides\.json$|renvois\.json(\.gz)?$/.test(cle)) return 'no-cache';
    return 'public, max-age=86400';
}

export function lireConfigR2(root, env = process.env) {
    const cfgPath = path.join(root, 'deploy.config.json');
    let c = {};
    if (fs.existsSync(cfgPath)) c = JSON.parse(fs.readFileSync(cfgPath, 'utf8')).r2 ?? {};
    const r = {
        compte: c.compte ?? env.R2_ACCOUNT_ID,
        cle: c.cle ?? env.R2_ACCESS_KEY_ID,
        secret: c.secret ?? env.R2_SECRET_ACCESS_KEY,
        bucket: c.bucket ?? env.R2_BUCKET ?? 'prevol-donnees',
    };
    return r.compte && r.cle && r.secret ? r : null;
}

export function lireListe(xml) {
    const objets = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map(([, bloc]) => ({
        cle: decoderXml(bloc.match(/<Key>([\s\S]*?)<\/Key>/)?.[1] ?? ''),
        taille: Number(bloc.match(/<Size>(\d+)<\/Size>/)?.[1] ?? 0),
    }));
    const suite = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? decoderXml(xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1] ?? '') : null;
    return { objets, suite: suite || null };
}
const decoderXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function creerR2({ compte, cle, secret, bucket }, fetchFn = fetch) {
    const base = `https://${compte}.r2.cloudflarestorage.com/${bucket}`;
    const appeler = async (methode, chemin, { corps, entetes = {}, requete = '' } = {}) => {
        const url = `${chemin ? `${base}/${chemin.split('/').map(encoder).join('/')}` : base}${requete}`;
        const signes = signerV4({ methode, url, entetes, empreinteCorps: corps ? sha256(corps) : VIDE, cle, secret });
        const { host, ...envoyes } = signes;
        return fetchFn(url, { method: methode, headers: envoyes, body: corps });
    };
    const verifier = async (res, quoi) => {
        if (res.ok) return res;
        const texte = await res.text().catch(() => '');
        throw new Error(`R2 ${quoi} : HTTP ${res.status} ${texte.match(/<Code>([^<]+)/)?.[1] ?? ''}`.trim());
    };
    return {
        async envoyer(cleObjet, corps) {
            await verifier(await appeler('PUT', cleObjet, {
                corps, entetes: { 'content-type': typeContenu(cleObjet), 'cache-control': cacheControl(cleObjet) },
            }), `envoi ${cleObjet}`);
        },
        async lire(cleObjet) {
            const res = await appeler('GET', cleObjet);
            if (res.status === 404) return null;
            return Buffer.from(await (await verifier(res, `lecture ${cleObjet}`)).arrayBuffer());
        },
        async effacer(cleObjet) {
            const res = await appeler('DELETE', cleObjet);
            if (res.status !== 404) await verifier(res, `effacement ${cleObjet}`);
        },
        async lister(prefixe) {
            const tous = [];
            let suite = null;
            do {
                const p = new URLSearchParams({ 'list-type': '2', prefix: prefixe });
                if (suite) p.set('continuation-token', suite);
                const res = await verifier(await appeler('GET', '', { requete: `?${p.toString().replace(/\+/g, '%20')}` }), `liste ${prefixe}`);
                const page = lireListe(await res.text());
                tous.push(...page.objets);
                suite = page.suite;
            } while (suite);
            return tous;
        },
    };
}

export function clientFtpR2(r2, { pause = () => {} } = {}) {
    let dossier = '';
    const cleDe = (nom) => (dossier ? `${dossier}/${nom}` : nom);
    const joindre = (d) => (d.startsWith('/') ? d.slice(1) : [dossier, d].filter(Boolean).join('/')).replace(/\/+$/, '');
    return {
        async access() {},
        close() {},
        async cd(d) { dossier = d === '/' ? '' : joindre(d); },
        async ensureDir(d) { dossier = joindre(d); },
        async list() {
            const prefixe = dossier ? `${dossier}/` : '';
            return (await r2.lister(prefixe))
                .filter(o => !o.cle.slice(prefixe.length).includes('/'))
                .map(o => ({ type: 1, name: o.cle.slice(prefixe.length), size: o.taille }));
        },
        async downloadTo(flux, nom) {
            const octets = await r2.lire(cleDe(nom));
            if (!octets) throw new Error(`absent : ${nom}`);
            await new Promise((ok, ko) => flux.write(octets, (e) => (e ? ko(e) : ok())));
        },
        async uploadFrom(source, nom) {
            await r2.envoyer(cleDe(nom), fs.readFileSync(source));
            await pause();
        },
        async remove(nom) { await r2.effacer(cleDe(nom)); },
    };
}
