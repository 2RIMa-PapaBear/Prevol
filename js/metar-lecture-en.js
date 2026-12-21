const milliers = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
const signe = (n) => String(n).replace('-', '−');
const trois = (n) => String(n).padStart(3, '0');
const noeuds = (n) => `${n} knot${n === 1 ? '' : 's'}`;
const distance = (m) => m >= 10000 ? '10 km or more' : m >= 5000 && m % 1000 === 0 ? `${m / 1000} km` : `${milliers(m)} m`;

const PRECIPITATIONS = {
    RA: 'rain', SN: 'snow', DZ: 'drizzle', GR: 'hail', GS: 'small hail or snow pellets', SG: 'snow grains', PL: 'ice pellets',
    IC: 'ice crystals', UP: 'precipitation not identified by the automatic station',
};
const AUTRES = {
    BR: 'mist', FG: 'fog', HZ: 'haze', FU: 'smoke', VA: 'volcanic ash', DU: 'dust', SA: 'sand', SQ: 'squall', PO: 'dust whirls',
    FC: 'funnel cloud', SS: 'sandstorm', DS: 'dust storm',
};

function temps(prefixe, descripteur, codes) {
    if (prefixe === '+' && codes.join('') === 'FC') return 'tornado or waterspout';
    const noms = codes.filter(c => PRECIPITATIONS[c]).map(c => PRECIPITATIONS[c]).join(' and ');
    const autres = codes.filter(c => AUTRES[c]).map(c => AUTRES[c]);
    const force = prefixe === '-' ? 'light ' : prefixe === '+' ? 'heavy ' : prefixe ? '' : 'moderate ';
    let texte;
    if (descripteur === 'TS') texte = noms ? `thunderstorm with ${force}${noms}` : prefixe === 'VC' ? 'thunderstorm' : 'thunderstorm with no precipitation on the ground';
    else if (descripteur === 'SH') texte = noms ? `${force}showers of ${noms}` : 'showers';
    else if (descripteur === 'FZ') texte = codes.join('') === 'FG' ? 'freezing fog' : `${force}freezing ${noms}`;
    else if (descripteur === 'MI') texte = `shallow ${autres.join(' and ')}, close to the ground`;
    else if (descripteur === 'BC') texte = `patches of ${autres.join(' and ')}`;
    else if (descripteur === 'PR') texte = `${autres.join(' and ')} over part of the aerodrome`;
    else if (descripteur === 'DR' || descripteur === 'BL') texte = `${[noms, ...autres].filter(Boolean).join(' and ')} raised by the wind, ${descripteur === 'DR' ? 'less than 2 m above the ground' : '2 m above the ground or more'}`;
    else texte = [noms && force + noms, ...autres].filter(Boolean).join(', ');
    if ((descripteur === 'SH' || descripteur === 'TS') && autres.length) texte += `, ${autres.join(', ')}`;
    if (prefixe === 'VC') texte += ' in the vicinity, not at the aerodrome';
    if (prefixe === 'RE') texte = `since the last observation: ${texte} (ended or weakened)`;
    return texte;
}

const CAP = { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west' };

export const EN = {
    octas: { FEW: 'Few clouds (1 to 2 oktas)', SCT: 'Scattered clouds (3 to 4 oktas)', BKN: 'Broken clouds (5 to 7 oktas)', OVC: 'Overcast (8 oktas)' },
    fixes: {
        METAR: 'Regular observation message', SPECI: 'Special observation, issued between two METARs', COR: 'Corrected message',
        AUTO: 'Automatic observation, with no human input', NIL: 'Missing message: no observation at this time',
        CAVOK: 'Visibility 10 km or more, no cloud below 5,000 ft (or below the minimum sector altitude if higher), no cumulonimbus or towering cumulus, no significant weather',
        NSC: 'No significant cloud', NCD: 'No cloud detected by the automatic station', SKC: 'Sky clear', CLR: 'No cloud detected by the automatic station',
        NSW: 'End of the significant weather', NOSIG: 'No significant change expected in the next two hours',
        BECMG: 'Lasting change expected towards what follows', TEMPO: 'At times, for less than an hour each time',
        '//': 'Present weather not measured by the automatic station', '////': 'Visibility not measured', '//////': 'Cloud not measured',
        '/////KT': 'Wind not measured',
    },
    heure: (hhmm) => `${hhmm.slice(0, 2)}:${hhmm.slice(2)} UTC`,
    temps,
    baseInconnue: ', height not measured', baseRas: ' below 100 ft', base: (ft) => ` at ${milliers(ft)} ft`,
    cb: ', cumulonimbus: thunderstorm clouds', tcu: ', towering cumulus',
    vv: (ft) => `Sky obscured, vertical visibility ${ft == null ? 'not measured' : `${milliers(ft)} ft`}`,
    convectif: (cb) => `${cb ? 'Cumulonimbus' : 'Towering cumulus'} detected, amount and height not measured`,
    ventCalme: 'Calm wind',
    vent: (w) => `Wind ${w.variable ? 'of variable direction' : `from ${trois(w.dir)}°`} at ${noeuds(w.speed)}${w.gust != null ? `, gusting ${noeuds(w.gust)}` : ''}${w.varFrom != null ? `, direction varying between ${trois(w.varFrom)}° and ${trois(w.varTo)}°` : ''}`,
    rvr(r) {
        const une = r.minM === r.maxM;
        const seuil = une && r.lessThan ? 'less than ' : une && r.moreThan ? 'more than ' : '';
        const suite = { U: ', rising', D: ', falling', N: ', steady' }[r.trend] || '';
        return `Runway ${r.rwy} visual range: ${une ? seuil + milliers(r.minM) : `between ${milliers(r.minM)} and ${milliers(r.maxM)}`} m${suite}`;
    },
    observation: (jour, h) => `Observation on day ${jour} at ${h}`,
    visi: (m, ndv) => `Visibility ${m === 9999 ? '10 km or more' : m === 0 ? 'less than 50 m' : distance(m)}${ndv ? ', with no directional measurement' : ''}`,
    visiReduite: (m, dir) => `Visibility reduced to ${distance(m)} to the ${CAP[dir]}`,
    visiMilles: (m) => `Visibility about ${milliers(m)} m (given in statute miles)`,
    etatPiste: 'Runway condition (deposits and braking)',
    temperature: (t, rosee) => `Temperature ${signe(t)} °C, dew point ${rosee == null ? 'not measured' : `${signe(rosee)} °C`}`,
    qnh: (qnh, pouces) => `QNH ${qnh} hPa${pouces ? ` (${pouces} inches of mercury)` : ''}`,
    echeance: (code, h) => `${{ FM: 'From', TL: 'Until', AT: 'At' }[code]} ${h}`,
    cisaillement: (piste) => piste ? `Wind shear, runway ${piste}` : 'Wind shear on all runways',
    icao: 'ICAO code of the aerodrome', inconnu: 'Group not recognised by this decoder', remarques: 'National remarks, not decoded here',
    plafondInconnu: 'Ceiling: reported, height not measured', plafondCavok: 'Ceiling: no cloud below 5,000 ft',
    plafond: (ft) => `Ceiling: ${ft === 0 ? 'less than 100 ft' : `${milliers(ft)} ft`} above the aerodrome`,
    plafondAucun: 'Ceiling: no broken or overcast layer reported',
    ecart: (n) => `Gap between temperature and dew point: ${n} °C${n <= 3 ? ', the air is almost saturated' : ''}`,
};
