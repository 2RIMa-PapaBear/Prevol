import test from 'node:test';
import assert from 'node:assert/strict';
import { extraireVoltige } from '../scripts/fetch-parachutage.mjs';

// Export SIA du 2026-11-26 : le point publié (<Geometrie>) de Vol 6105 est Vatry, mais le centre du cercle de
// rayon nul (grc) est à Lille, à 122 NM. Le point publié fait foi.
const xml = `
<Espace pk="1" lk="[LF][Vol 6105]">
    <TypeEspace>Vol</TypeEspace>
    <Nom>6105</Nom>
    <AdAssocie pk="2" lk="[LF][OK]"/>
</Espace>
<Partie pk="3" lk="[LF][Vol 6105][.]">
    <Espace pk="1" lk="[LF][Vol 6105]"/>
    <NomUsuel>CHALONS VATRY AERODROME (LFOK)</NomUsuel>
    <Contour>1000010,Cloture=5315,48.776389 4.183333,grc(50.687222 3.075556:0m:=)	oui	Axe RWY 08/26</Contour>
    <Geometrie>48.776389,4.183333</Geometrie>
</Partie>
<Volume pk="4" lk="[LF][Vol 6105][.][1]">
    <Partie pk="3" lk="[LF][Vol 6105][.]"/>
    <Plancher>0</Plancher><PlancherRefUnite>SFC</PlancherRefUnite>
    <Plafond>3000</Plafond><PlafondRefUnite>ft AMSL</PlafondRefUnite>
</Volume>`;

test('Vol 6105 Vatry : la position vient du point publié, pas du centre du cercle', () => {
    const [site] = extraireVoltige(xml);
    assert.equal(site.ref, '6105');
    assert.deepEqual([site.lat, site.lon], [48.77639, 4.18333]);
});

test('Cercle sans point unique publié : le centre du cercle sert de position', () => {
    const cercle = xml.replace('<Geometrie>48.776389,4.183333</Geometrie>', '<Geometrie>48.1,4.1\n48.2,4.2</Geometrie>');
    const [site] = extraireVoltige(cercle);
    assert.deepEqual([site.lat, site.lon], [50.68722, 3.07556]);
});
