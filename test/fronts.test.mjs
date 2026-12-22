import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontsLayers, parseFrontsDwd } from '../worker/index.js';
import { noteFronts, LISTE_PERIMEE_MS as FRONTS_PERIMES_MS } from '../js/fronts.js';
import { listeEncoreValable, LISTE_PERIMEE_MS as TEMSI_PERIMES_MS } from '../js/temsi.js';
const CAPTURE = `
<td onclick='stop_anim_demande=true;vu_image_anim(0);'>jeu. 17<br>sept. 06:00<img onclick="return newwindow('affiche_image.php?type=front/europeouest&date=20260917060000&mode=pdf&comment=');" ></td>
<td onclick='vu_image_anim(1);'>12:00<img onclick="return newwindow('affiche_image.php?type=front/europeouest&date=20260917120000&mode=pdf&comment=');" ></td>
<script>
tab[0] = 'affiche_image.php?time=1789672768&type=front/europeouest&date=20260917060000&mode=img&comment=';
tab[1] = 'affiche_image.php?time=1789672768&type=front/europeouest&date=20260917120000&mode=img&comment=';
tab[2] = 'affiche_image.php?time=1789672768&type=front/europeouest&date=20260917180000&mode=img&comment=';
tab[3] = 'affiche_image.php?time=1789672768&type=front/europeouest&date=20260918000000&mode=img&comment=';
tab[4] = 'affiche_image.php?time=1789672768&type=front/europeouest&date=20260918120000&mode=img&comment=';
tab[5] = 'affiche_image.php?time=1789672768&type=front/europeouest&date=20260919000000&mode=img&comment=';
tab[6] = 'affiche_image.php?time=1789672768&type=front/europeouest&date=20260919120000&mode=img&comment=';
tab[7] = 'affiche_image.php?time=1789672768&type=front/europeouest&date=20260920000000&mode=img&comment=';
// sens retour de l'animation (duplicatas) :
rev[0] = 'affiche_image.php?time=1789672768&type=front/europeouest&date=20260920000000&mode=img&comment=';
rev[7] = 'affiche_image.php?time=1789672768&type=front/europeouest&date=20260917060000&mode=img&comment=';
</script>`;

describe('parseFrontsLayers (page d\'animation des fronts)', () => {
    test('capture réelle : une couche, échéances dédoublonnées et triées', () => {
        const layers = parseFrontsLayers(CAPTURE);
        assert.equal(layers.length, 1);
        const l = layers[0];
        assert.equal(l.key, 'fronts');
        assert.equal(l.type, 'front/europeouest');
        assert.equal(l.label, 'Europe ouest');
        assert.equal(l.echeances.length, 8, 'dédoublonnage des allers/retours');
        assert.deepEqual(l.echeances.map(e => e.utc.slice(8, 10) + 'h UTC'),
            ['06h UTC', '12h UTC', '18h UTC', '00h UTC', '12h UTC', '00h UTC', '12h UTC', '00h UTC']);
        assert.equal(l.echeances[0].utc, '20260917060000', 'tri croissant');
        assert.equal(l.echeances[7].utc, '20260920000000');
    });

    test('HTML inattendu → [] (page de login, erreur 500…)', () => {
        assert.deepEqual(parseFrontsLayers('<html>merci de vous reconnecter</html>'), []);
        assert.deepEqual(parseFrontsLayers(''), []);
    });

    test('type hors whitelist fronts rejeté (sigwx/wintemp restent TEMSI)', () => {
        const out = parseFrontsLayers("x='affiche_image.php?type=sigwx/fr/france&date=20260917120000&mode=img&comment=';");
        assert.deepEqual(out, []);
    });
});

describe('fronts de secours (DWD)', () => {
    const page = (...d) => d.map(x => `<a href="Z__C_EDZW_LATEST_tka01%2Cana_bwkman_dwdna_O_000000_000000_${x}_WV12SW.png_LATEST_WV12SW.png">`).join('');
    test('Décision pilote 22/12/2026 [R160] : la dernière analyse seule, de moins de 24 h ; liste gardée 6 h (TEMSI) ou 24 h (fronts)', () => {
        const html = page('202612220600', '202612211800', '202612220000');
        const l = parseFrontsDwd(html, Date.UTC(2026, 11, 22, 9));
        assert.equal(l.length, 1);
        assert.equal(l[0].type, 'dwd/atlantique');
        assert.deepEqual(l[0].echeances, [{ utc: '20261222060000', label: '06h UTC' }]);
        assert.equal(parseFrontsDwd(html, Date.UTC(2026, 11, 23, 6)).length, 1);
        assert.deepEqual(parseFrontsDwd(html, Date.UTC(2026, 11, 23, 6, 1)), []);
        assert.deepEqual(parseFrontsDwd(html, Date.UTC(2026, 11, 23, 7)), []);
        assert.deepEqual(parseFrontsDwd('<html>panne</html>'), []);
        const gardee = { layers: [{ echeances: [{ utc: '20261222090000' }] }] };
        assert.deepEqual(listeEncoreValable(gardee, TEMSI_PERIMES_MS, Date.UTC(2026, 11, 22, 15)), gardee);
        assert.equal(listeEncoreValable(gardee, TEMSI_PERIMES_MS, Date.UTC(2026, 11, 22, 15, 1)), null);
        assert.deepEqual(listeEncoreValable(gardee, FRONTS_PERIMES_MS, Date.UTC(2026, 11, 23, 9)), gardee);
        assert.equal(listeEncoreValable(gardee, FRONTS_PERIMES_MS, Date.UTC(2026, 11, 23, 9, 1)), null);
    });
    test('la source affichée suit la carte', () => {
        assert.match(noteFronts('DWD', true), /Deutscher Wetterdienst.*CC BY 4\.0.*sans prévision/);
        assert.match(noteFronts('DWD', false), /no forecast/);
        assert.match(noteFronts(undefined, true), /Météo-France/);
    });
});
