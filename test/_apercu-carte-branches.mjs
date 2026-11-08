import fs from 'node:fs';
globalThis.self = globalThis;
globalThis.window = globalThis;
const jspdfMod = await import('../vendor/jspdf.umd.min.js');
const jsPDF = jspdfMod.default?.jsPDF || globalThis.jspdf?.jsPDF;
const { computeMapBounds, drawFlightMapPage, mapArea } = await import('../js/flight-map-pdf.js');
const route = [
    { lat: 47.7192, lon: -2.7233, code: 'LFRV', name: 'Vannes', role: 'dep' },
    { lat: 47.30, lon: -2.30, code: 'LFRE', name: 'La Baule', role: 'wp', legInfo: '147° · 34 NM · 23 min · 2 500 ft' },
    { lat: 46.9360, lon: -1.7890, code: 'LFOO', name: 'Les Sables', role: 'dest', legInfo: '139° · 28 NM · 19 min · 2 500 ft' },
];
const bounds = computeMapBounds(route, [], { aspect: mapArea().w / mapArea().h });
const doc = new jsPDF({ unit: 'pt', format: 'a5' });
drawFlightMapPage(doc, { isFr: true, bounds, route, alternates: [], zones: [], legend: [], navaids: [], routeLabel: 'LFRV - LFOO', generatedLabel: 'test' });
fs.writeFileSync(process.argv[2], Buffer.from(doc.output('arraybuffer')));
