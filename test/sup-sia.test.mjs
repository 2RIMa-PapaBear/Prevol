import test from 'node:test';
import { ok, equal, deepEqual } from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { parseSupRows } = await import('../scripts/fetch-sup-sia.mjs');
const { supActiveOn, supMatches } = await import('../js/sup-sia.js');
const ROW_208 = `<tr class="tr_ligne_document ">
    <td class="td_icone_liste_document"><img title="PDF Icon" src="/pdf_icon.png"></td>
    <td class="td_lien_liste_document">
        <a target="_blank" class="lien_sup_aip" href="https://www.sia.aviation-civile.gouv.fr/documents/download/f/d/15082869/">
            <b>208/2026</b> <span>&lt;p&gt;Création de 10 zones réglementées temporaires (ZRT) pour l&rsquo;exercice BACCARAT 2026.&lt;/p&gt; <i></i></span>
        </a>
    </td>
    <td class="td_validite_liste_document"> Valide du 2026-09-28 au 2026-10-07 </td>
    <td><div class="state-selected">
        <span><input type="checkbox" name="IFR" value="IFR" checked /><label>IFR</label></span>
        <span><input type="checkbox" name="VFR" value="VFR" checked /><label>VFR</label></span>
        <span><input type="checkbox" name="AIRAC" value="AIRAC" /><label>AIRAC</label></span>
    </div></td>
</tr>`;
const ROW_LFMK = ROW_208
    .replace('208/2026', '206/2026')
    .replace('15082869', '15082865')
    .replace(/Valide du [^<]*/, 'Valide du 2026-09-12 au 2026-09-17')
    .replace('Création de 10 zones réglementées temporaires (ZRT) pour l&rsquo;exercice BACCARAT 2026.',
        'Création de trois Zones Réglementées Temporaires (ZRT) pour une manifestation aérienne à Carcassonne – Salvaza (LFMK)');
const ROW_TRAP = ROW_208
    .replace('208/2026', '206/2026')
    .replace('15082869', '15082865')
    .replace(/Valide du [^<]*/, 'Valide du 2026-09-24 au 2026-10-17')
    .replace('Création de 10 zones réglementées temporaires (ZRT) pour l&rsquo;exercice BACCARAT 2026.',
        'manifestation aérienne du 2026-09-10 au 2026-09-17 à Carcassonne – Salvaza (LFMK), reprise du 24 septembre');

test('parseSupRows : numéro, objet nettoyé, validité, tags cochés, PDF', () => {
    const items = parseSupRows(ROW_208 + ROW_LFMK);
    equal(items.length, 2);
    const a = items.find(i => i.num === '208/2026');
    equal(a.docId, '15082869');
    ok(a.url.includes('documents/download/f/d/15082869'));
    equal(a.start, '2026-09-28');
    equal(a.end, '2026-10-07');
    equal(a.vfr, true); equal(a.ifr, true); equal(a.airac, false);
    ok(/BACCARAT/.test(a.subject) && !/&lt;|&#|<p>/.test(a.subject), 'objet décodé : ' + a.subject);
    equal(items[0].num, '208/2026');
});

test('parseSupRows : page inattendue → [] ; rangée sans PDF ignorée', () => {
    deepEqual(parseSupRows('<html>portail</html>'), []);
    deepEqual(parseSupRows('<tr class="tr_ligne_document "><td>sans lien</td></tr>'), []);
});

test('supActiveOn : bornes incluses, champs absents tolérés', () => {
    const s = { start: '2026-09-10', end: '2026-09-20' };
    equal(supActiveOn(s, '2026-09-10'), true);
    equal(supActiveOn(s, '2026-09-20'), true);
    equal(supActiveOn(s, '2026-09-21'), false);
    equal(supActiveOn(s, '2026-09-09'), false);
    equal(supActiveOn({ start: null, end: null }, '2026-01-01'), true, 'sans bornes = toujours');
});

test('parseSupRows : dates ISO citées dans l OBJET ne volent plus la fin (206/2026, 16/09)', () => {
    const items = parseSupRows(ROW_TRAP);
    equal(items.length, 1);
    const a = items[0];
    equal(a.start, '2026-09-24', 'début pris sur l ancre « Valide du »');
    equal(a.end, '2026-10-17', 'fin prise DANS la phrase de validité — pas le premier « au » libre');
});

test('supActiveOn : bornes inversées → Sup JAMAIS masquée (blindage 206/2026)', () => {
    const inverse = { start: '2026-09-24', end: '2026-09-17' };
    equal(supActiveOn(inverse, '2026-09-18'), true, 'jour entre les bornes inversées');
    equal(supActiveOn(inverse, '2026-12-31'), true, 'après : visible aussi — ZRT vue trop longtemps < ZRT oubliée');
    equal(supActiveOn(inverse, '2026-01-01'), true, 'avant : visible aussi');
});

test('supMatches : ICAO du plan cités dans l objet (mise en avant « votre vol »)', () => {
    const s = { subject: 'manifestation aérienne à Carcassonne – Salvaza (LFMK)' };
    deepEqual(supMatches(s, ['LFRV', 'LFOO']), [], 'rien si le terrain du plan n est pas cité');
    deepEqual(supMatches(s, ['LFRV', 'LFMK']), ['LFMK']);
    deepEqual(supMatches({ subject: 'ZRT France entière' }, ['LFRV']), []);
});

test('supMatchesNames : nom du terrain cité sans code OACI (ex. « région de FIGARI (2A) »)', async () => {
    const m = await import('../js/sup-sia.js');
    const sup = { subject: 'Création de deux zones réglementées temporaires dans la région de FIGARI (2A)' };
    const candidats = [
        { icao: 'LFKF', name: 'Figari Sud Corse' },
        { icao: 'LFRV', name: 'Vannes/Meucon' },
    ];
    deepEqual(m.supMatchesNames(sup, candidats), ['LFKF'], 'FIGARI cité → LFKF');
    deepEqual(m.supMatchesNames({ subject: 'zone au SUD de la zone' }, candidats), [],
        'mot court ignoré');
    deepEqual(m.supMatchesNames(
        { subject: 'ZRT à proximité de Lann Bihoué' },
        [{ icao: 'LFRH', name: 'Lann Bihoué' }]), ['LFRH']);
    deepEqual(m.supMatchesNames(sup, []), [], 'aucun candidat → aucun match');
    deepEqual(m.supMatchesNames(
        { subject: 'création de zones réglementées à Saint-Dizier (LFSI)' },
        [{ icao: 'LFRZ', name: 'Saint-Nazaire Montoir' }]), []);
    deepEqual(m.supMatchesNames(
        { subject: 'travaux sur l AD Lyon Saint-Exupéry (LFLL)' },
        [{ icao: 'LFRZ', name: 'Saint-Nazaire Montoir' }]), []);
    deepEqual(m.supMatchesNames(
        { subject: 'manœuvres autour de Saint-Nazaire Montoir' },
        [{ icao: 'LFRZ', name: 'Saint-Nazaire Montoir' }]), ['LFRZ']);
});

test('capture réelle : la base générée est conforme (si présente)', () => {
    const p = path.join(root, 'data', 'sup-sia.json');
    if (!fs.existsSync(p)) return;
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    ok(j.count >= 20, `${j.count} Sup`);
    ok(j.items.every(i => /^\d{2,4}\/\d{4}$/.test(i.num)), 'numéros bien formés');
    ok(j.items.every(i => i.url && i.docId), 'PDF liés');
    ok(j.items.filter(i => !i.start || !i.end).length <= 2, 'dates quasi exhaustives');
});

test('régions & pertinence trajet : ICAO + régions citées + alias cardinaux', async () => {
    const m = await import('../js/sup-sia.js');
    ok(m.regionsForPoint(47.66, -2.76).includes('Bretagne'), 'Vannes → Bretagne');
    ok(m.regionsForPoint(43.21, 2.30).includes('Occitanie'), 'LFMK → Occitanie');
    equal(m.regionsForPoint(0, 0).length, 0, 'hors France → aucune');
    const sudEst = m.supRelevance({ subject: "exercice PERSEE dans la région Sud-Est" }, ['Occitanie']);
    deepEqual(sudEst.regions, ['Sud-Est'], 'alias Sud-Est');
    deepEqual(m.supRelevance({ subject: 'région de Nîmes' }, ['Bretagne']).regions, []);
    deepEqual(m.supRelevance({ subject: 'parachutage en Bretagne' }, ['Bretagne']).regions, ['Bretagne']);
});

test('supMatchesNames : accents ignorés (« Chateaudun » base terrains / « Châteaudun » SIA, 146/2026)', async () => {
    const m = await import('../js/sup-sia.js');
    const sup = { subject: "Création de 12 ZRT dans la région des aérodromes de Châteaudun et d'Orléans-Bricy" };
    deepEqual(m.supMatchesNames(sup, [{ icao: 'LFOC', name: 'Chateaudun' }, { icao: 'LFOJ', name: 'Orleans Bricy' }]), ['LFOC', 'LFOJ']);
    equal(m.sansAccents('Châteaudun Orléans Bihoué'), 'CHATEAUDUN ORLEANS BIHOUE');
});

test('supMatches : aérodromes de la ligne « Lieu » du PDF comptent comme cités', () => {
    const s = { subject: 'Travaux de réhabilitation d une partie des taxiways A et B', ad: ['LFPG'] };
    deepEqual(supMatches(s, ['LFPG', 'LFPB']), ['LFPG']);
    deepEqual(supMatches({ subject: 'idem' }, ['LFPG']), [], 'sans champ ad : objet seul');
});

test('parseSupGeo : couples sur une ligne, colonnes sur deux lignes, ligne Lieu sans les FIR', async () => {
    const { parseSupGeo } = await import('../scripts/fetch-sup-sia.mjs');
    const ligne = parseSupGeo(`Lieu : FIR : Paris LFFF - AD : Chateaudun LFOC
        45°46'46'' N, 001°58'15'' E
arc horaire de 5nm de rayon centré sur 45°42’21’’N, 002°01’32’’E`,
    new Map([['LFOC', { lat: 48.058, lon: 1.376 }]]));
    deepEqual(ligne.ad, ['LFOC'], 'LFFF (FIR) exclu');
    deepEqual(ligne.pts, [[45.779, 1.971], [45.706, 2.026], [48.058, 1.376]]);
    const colonnes = parseSupGeo(`      43°31'30.00''          43°32'10.00''
                          N,006°32'28.00'' E
   N,006°30'29.00'' E`);
    deepEqual(colonnes.pts, [[43.525, 6.508], [43.536, 6.541]], 'chaque latitude prend la longitude de sa colonne');
    const centres = parseSupGeo(`CENTRE SUR 42°15′36.6″ N   CENTRE SUR 42°30′57.9″ N,
009°32′27.9″ E             003°07′59.4″ E`);
    deepEqual(centres.pts, [[42.26, 9.541], [42.516, 3.133]]);
    deepEqual(parseSupGeo('12°00\'00" N, 100°00\'00" E').pts, [], 'hors métropole ignoré');
});

test('supDistanceNm : terrain, route, zone traversée, Sup non située', async () => {
    const m = await import('../js/sup-sia.js');
    const zone = { pts: [[48.0, 1.0], [48.0, 1.2], [48.1, 1.2], [48.1, 1.0]] };
    ok(Math.abs(m.supDistanceNm(zone, [[48.2, 1.0]]) - 6) < 0.2, 'à 6 NM au nord d un sommet');
    equal(m.supDistanceNm(zone, [[48.05, 0.5], [48.05, 1.7]]), 0, 'route qui traverse la zone sans frôler de sommet');
    ok(m.supDistanceNm(zone, [[47.0, 0.5], [47.0, 1.7]]) > 55, 'route 60 NM plus au sud');
    equal(m.supDistanceNm({ subject: 'x' }, [[48, 1]]), Infinity, 'Sup sans géographie');
    equal(m.supDistanceNm(zone, []), Infinity, 'vol inconnu');
});

test('capture réelle : la géographie des Sup est extraite (si présente)', () => {
    const p = path.join(root, 'data', 'sup-sia.json');
    if (!fs.existsSync(p)) return;
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    const situees = j.items.filter(i => i.pts?.length).length;
    ok(situees >= j.items.length * 0.8, `${situees}/${j.items.length} Sup situées`);
    ok(j.items.every(i => (i.pts || []).every(([la, lo]) => la > 41 && la < 51.6 && lo > -5.8 && lo < 10)), 'points en métropole');
});
