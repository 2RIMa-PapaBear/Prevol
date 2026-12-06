const VAC_PROVIDERS = [
    {

        match: /^LF[A-Z]{2}$/,
        country: 'France',
        url: () => 'https://www.sia.aviation-civile.gouv.fr/vaip',
        label: { fr: 'eAIP officiel (SIA)', en: 'Official eAIP (SIA)' },
    },
    {

        match: /^EG[A-Z]{2}$/,
        country: 'United Kingdom',
        url: () => 'https://nats-uk.ead-it.com/cms-nats/opencms/en/Publications/AIP/',
        label: { fr: 'eAIP (NATS)', en: 'eAIP (NATS)' },
    },
    {
        match: /^(K[A-Z]{3}|PA[A-Z]{2}|PH[A-Z]{2}|PG[A-Z]{2}|TJ[A-Z]{2})$/,
        country: 'USA',
        url: () => 'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/vfr/',
        label: { fr: 'VFR Charts (FAA)', en: 'VFR Charts (FAA)' },
    },
    {

        match: /^ED[A-Z]{2}$/,
        country: 'Germany',
        // Liens vérifiés le 06/12/2026 (audit) : l'ancienne page DFS et l'ancienne page ENAIRE répondaient 404.
        url: () => 'https://aip.dfs.de/basicVFR/',
        label: { fr: 'AIP VFR (DFS)', en: 'AIP VFR (DFS)' },
    },
    {

        match: /^LE[A-Z]{2}$/,
        country: 'Spain',
        url: () => 'https://aip.enaire.es/AIP/',
        label: { fr: 'eAIP (ENAIRE)', en: 'eAIP (ENAIRE)' },
    },
    {

        match: /^LI[A-Z]{2}$/,
        country: 'Italy',
        url: () => 'https://www.enav.it/',
        label: { fr: 'eAIP (ENAV)', en: 'eAIP (ENAV)' },
    },
    {

        match: /^LS[A-Z]{2}$/,
        country: 'Switzerland',
        url: () => 'https://www.skyguide.ch/',
        label: { fr: 'eAIP (Skyguide)', en: 'eAIP (Skyguide)' },
    },
    {

        match: /^EB[A-Z]{2}$/,
        country: 'Belgium',
        url: () => 'https://ops.skeyes.be/',
        label: { fr: 'eAIP (skeyes)', en: 'eAIP (skeyes)' },
    },
    {
        // Luxembourg : publié dans l'AIP « Belgium and Luxembourg » de skeyes.
        match: /^EL[A-Z]{2}$/,
        country: 'Luxembourg',
        url: () => 'https://ops.skeyes.be/',
        label: { fr: 'eAIP (skeyes)', en: 'eAIP (skeyes)' },
    },
];

export function getVacLink(icao) {
    const code = (icao || '').toUpperCase();
    for (const p of VAC_PROVIDERS) {
        if (p.match.test(code)) {
            return {
                url: p.url(code),
                labelFr: p.label.fr,
                labelEn: p.label.en,
                country: p.country,
            };
        }
    }
    return null;
}
