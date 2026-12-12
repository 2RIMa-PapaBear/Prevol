import test from 'node:test';
import { equal, ok, throws } from 'node:assert';
import {
    RADIONAV_BLUE, RADIONAV_KINDS, RADIONAV_KIND_LABEL,
    radionavSymbolSvg, radionavMapSize, radionavFreqText,
    radionavAnnotationHtml, radionavLeaderLine, radionavMarkerHtml,
} from '../js/oaci-radionav.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

test('radionavSymbolSvg : VOR = hexagone aux angles arrondis + point central, bleu OACI', () => {
    const svg = radionavSymbolSvg('vor');
    ok(svg.includes('viewBox="0 0 43 39"'), 'taille document 43×39');
    equal((svg.match(/<path/g) || []).length, 1, 'un seul hexagone (pas de cadre)');
    ok(svg.includes('<circle'), 'point central');
    ok(svg.includes(RADIONAV_BLUE), 'bleu OACI');
});

test('radionavSymbolSvg : VOR-DME = cadre aux coins arrondis + hexagone inscrit', () => {
    const svg = radionavSymbolSvg('vor-dme');
    equal((svg.match(/<path/g) || []).length, 2, 'cadre et hexagone');
    ok(/ A4 4 0 0 1 /.test(svg), 'coins arrondis');
    ok(svg.includes('viewBox="0 0 50 38"'), 'taille document 50×38');
});

test('radionavSymbolSvg : NDB = cercle central + 3 couronnes de points + point', () => {
    const svg = radionavSymbolSvg('ndb');
    equal((svg.match(/ r="1\.7"/g) || []).length, 14 + 19 + 25, '3 couronnes de 14, 19 et 25 points');
    ok(/r="10"/.test(svg), 'cercle central r10');
});

test('radionavSymbolSvg : DME ENR = cadre aux coins arrondis + point central', () => {
    const svg = radionavSymbolSvg('dme');
    equal((svg.match(/<path/g) || []).length, 1, 'cadre');
    ok(svg.includes('fill="' + RADIONAV_BLUE + '"'), 'point central');
});

test('radionavSymbolSvg : TACAN = hexagone fin et trois blocs pleins ; VOR-TACAN = hexagone épais et point central', () => {
    const tacan = radionavSymbolSvg('tacan'), vortac = radionavSymbolSvg('vor-tacan');
    equal((tacan.match(/<path[^>]*fill="#174294"/g) || []).length, 3, 'trois blocs');
    ok(tacan.includes('stroke-width="4"') && vortac.includes('stroke-width="9"'));
    ok(vortac.includes('<circle cx="50" cy="52" r="4" fill="#174294"/>'), 'point central du VOR-TACAN');
});
test('radionavSymbolSvg : kind inconnu → erreur', () => {
    throws(() => radionavSymbolSvg('navaid-x'), /kind inconnu/);
});
test('radionavFreqText : TACAN entre parenthèses (légende « (D) LDV (115.150) »)', () => {
    equal(radionavFreqText(115.15, 'tacan'), '(115.150)');
    equal(radionavFreqText(116.2, 'tacan'), '(116.200)');
});

test('radionavMapSize : tailles relatives du document, NDB −30 %', () => {
    deepEqualish(radionavMapSize('vor'), [24, 21], 'VOR ≈ 24 px');
    deepEqualish(radionavMapSize('vor-dme'), [28, 21], 'VOR-DME ≈ 28 px');
    deepEqualish(radionavMapSize('ndb'), [30, 30], 'NDB ≈ 30 px (78×0,385)');
    deepEqualish(radionavMapSize('dme'), [29, 21], 'DME ≈ 29 px');
});

function deepEqualish(a, b, msg) {
    equal(a[0], b[0], msg + ' — largeur');
    equal(a[1], b[1], msg + ' — hauteur');
}

test('radionavFreqText : NDB kHz entiers, VOR/DME MHz sans unité (carte papier)', () => {
    equal(radionavFreqText(413, 'ndb'), '413');
    equal(radionavFreqText(110.4, 'vor'), '110.400');
    equal(radionavFreqText(114.85, 'dme'), '114.850');
    equal(radionavFreqText(110.4, 'vor-dme'), '110.400');
    equal(radionavFreqText(null, 'vor'), '');
});

test('radionavAnnotationHtml : (D) pour VOR-DME et DME, nom posé sur le cadre, pas de type', () => {
    const roa = radionavAnnotationHtml('vor-dme', { ident: 'ROA', freq: 110.4, officialName: 'ROANNE' }, { esc });
    ok(roa.includes('(D) ROA 110.400'), 'préfixe (D) + ident + fréquence');
    ok(roa.includes('class="rn-name">ROANNE<'), 'nom sur le cadre');
    ok(!roa.includes('VOR-DME</'), 'pas de mot-type sous l encadré');

    const bne = radionavAnnotationHtml('vor', { ident: 'BNE', freq: 113.8, officialName: 'BOULOGNE' }, { esc });
    ok(bne.includes('BNE 113.800'), 'VOR simple sans préfixe');
    ok(!bne.includes('(D)'), 'pas de (D) sur un VOR simple');

    const alm = radionavAnnotationHtml('ndb', { ident: 'ALM', freq: 413, officialName: null }, { esc });
    ok(alm.includes('ALM 413'), 'NDB sans nom : encadré seul');
    ok(!alm.includes('rn-name'), 'pas de span nom');

    const bsn = radionavAnnotationHtml('dme', { ident: 'BSN', freq: 114.85, officialName: null }, { esc });
    ok(bsn.includes('(D) BSN 114.850'), 'DME ENR avec (D) (légende)');
});

test('radionavAnnotationHtml : ident échappé (XSS)', () => {
    const h = radionavAnnotationHtml('vor', { ident: '<b>X</b>', freq: null, officialName: null }, { esc });
    ok(!h.includes('<b>X</b>'), 'ident échappé');
});

test('radionavLeaderLine : vise le centre, s accroche AU-DELÀ du bord du symbole', () => {
    for (const kind of RADIONAV_KINDS) {
        const [w, h] = radionavMapSize(kind);
        const [x1, y1, x2, y2] = radionavLeaderLine(kind);
        equal(x2, w + 14, kind + ' : aboutit au milieu gauche du cadre');
        const cx = w / 2, cy = h / 2;
        const nx = (x1 - cx) / (w / 2 - 1), ny = (y1 - cy) / (h / 2 - 1);
        ok(Math.abs(nx * nx + ny * ny - 1) < 1e-6, kind + ' : posé sur le bord');
        const cross = (x2 - x1) * (cy - y1) - (y2 - y1) * (cx - x1);
        ok(Math.abs(cross) < 1e-6, kind + ' : ligne alignée sur le centre');
    }
});

test('radionavMarkerHtml : symbole seul sans étiquette, composé avec', () => {
    const bare = radionavMarkerHtml('vor', { ident: 'BNE', freq: 113.8, officialName: null }, { esc });
    ok(!bare.includes('rn-ann'), 'sans étiquette : pas d annotation');
    ok(!bare.includes('rn-lead'), 'sans étiquette : pas de trait de rappel');
    const full = radionavMarkerHtml('vor', { ident: 'BNE', freq: 113.8, officialName: 'BOULOGNE' }, { withLabel: true, esc });
    ok(full.includes('rn-ann'), 'avec étiquette : annotation');
    ok(full.includes('class="rn-lead"'), 'trait de rappel présent');
    ok(full.includes('BOULOGNE'), 'nom rendu');
});

test('RADIONAV_KIND_LABEL : libellés waypoints/popups', () => {
    equal(RADIONAV_KIND_LABEL['vor-dme'], 'VOR-DME');
    equal(RADIONAV_KIND_LABEL.dme, 'DME');
    equal(RADIONAV_KIND_LABEL.ndb, 'NDB');
});
