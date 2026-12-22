import { DEFAULT_STATION_MAX_KG, capaciteAuxiliaireL } from './wb-core.js';
import { AIRCRAFT_DB } from './aircraft-database.js';

const LS_FLEET = 'ac-fleet';
const LS_ACTIVE = 'ac-active-id';
const LS_WT9_POH2021 = 'ac-wt9-poh2021';
const LS_WT9_ATTERRISSAGE = 'ac-wt9-atterrissage-poh2021';
const LS_FICHES_IGNOREES = 'ac-fiches-ignorees';
const DEFAULT_AIRCRAFT = (() => {
    const card = AIRCRAFT_DB.find(a => a.type === 'DR400-120');
    const def = { registration: '', ...card };
    if (def.wb) def.wb = structuredClone(def.wb);
    return def;
})();
function _uid() {
    return 'ac_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}
// Identifiant d'avion sûr à placer dans un attribut HTML (data-id) ou une clé de stockage.
const _idValide = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);
export function getFleet() {
    // Clé abîmée (valeur brute écrite par la synchro, édition à la main) : on garde les seuls avions lisibles.
    const lu = _readLs(LS_FLEET, []);
    let fleet = Array.isArray(lu) ? lu.filter(a => a && typeof a === 'object' && !Array.isArray(a)) : [];
    if (!Array.isArray(lu) || fleet.length !== lu.length) {
        if (fleet.length) _writeLs(LS_FLEET, fleet);
    }
    if (fleet.length === 0) {
        const oldRef = _readLs('ac-takeoff-ref', null);
        if (oldRef && typeof oldRef.groundRoll === 'number') {
            const migrated = {
                id: _uid(),
                ...DEFAULT_AIRCRAFT,
                name: 'Mon avion',
                groundRoll: oldRef.groundRoll,
                fiftyFt: oldRef.fiftyFt,
                safetyMargin: 20,
            };
            fleet = [migrated];
            _writeLs(LS_FLEET, fleet);
            _writeLs(LS_ACTIVE, migrated.id);
        }
    }
    if (fleet.length === 0) {
        const def = { id: _uid(), ...structuredClone(DEFAULT_AIRCRAFT) };
        fleet = [def];
        _writeLs(LS_FLEET, fleet);
        _writeLs(LS_ACTIVE, def.id);
    }
    let firstRepaired = null;
    for (const a of fleet) {
        if (!_idValide(a.id)) {
            a.id = _uid();
            if (!firstRepaired) firstRepaired = a;
        }
    }
    if (firstRepaired) {
        _writeLs(LS_FLEET, fleet);
        const activeId = _readLs(LS_ACTIVE, null);
        if (!fleet.some(a => a.id === activeId)) _writeLs(LS_ACTIVE, firstRepaired.id);
    }
    let fuelMigrated = false;
    for (const a of fleet) {
        if (a.usableFuelL == null) continue;
        if (!(a.unusableFuelL > 0)) {
            const cap = _fuelStationCapacityL(a.wb);
            if (cap > a.usableFuelL) {
                a.unusableFuelL = Math.round((cap - a.usableFuelL) * 10) / 10;
            }
        }
        delete a.usableFuelL;
        fuelMigrated = true;
    }
    if (fuelMigrated) _writeLs(LS_FLEET, fleet);
    let wbMigrated = false;
    for (const a of fleet) {
        const sts = a?.wb?.stations;
        if (Array.isArray(sts) && sts.length) {
            const before = sts.map(s => s?.name).join('|');
            _dedupeStationNames(sts);
            if (sts.map(s => s?.name).join('|') !== before) wbMigrated = true;
        }
    }
    if (wbMigrated) _writeLs(LS_FLEET, fleet);
    // Masse de référence manquante sur un avion créé depuis une fiche intégrée qui l'a reçue depuis : reprise
    // de la fiche, seulement si la MTOW est restée celle de la fiche (centrage non retouché sur ce point).
    let refMigrated = false;
    for (const a of fleet) {
        if (!a?.wb || a.wb.refMassKg > 0) continue;
        const fiche = AIRCRAFT_DB.find(c => c.type && c.type === a.type);
        if (fiche?.wb?.refMassKg > 0 && fiche.wb.mtowKg === a.wb.mtowKg) {
            a.wb.refMassKg = fiche.wb.refMassKg;
            refMigrated = true;
        }
    }
    if (refMigrated) _writeLs(LS_FLEET, fleet);
    // WT9 LSA créé depuis l'ancienne fiche (manuel 2013) : passage aux chiffres du POH AS-POH-01-000 R6 (2021),
    // seulement pour les valeurs restées celles de l'ancienne fiche. Une seule fois : une valeur remise ensuite
    // à la main par le pilote est conservée.
    let wt9Migrated = false;
    const fWt9 = _readLs(LS_WT9_POH2021, null) ? null : AIRCRAFT_DB.find(c => c.type === 'WT9-LSA');
    if (fWt9) _writeLs(LS_WT9_POH2021, true);
    for (const a of fleet) {
        if (a?.type !== 'WT9-LSA' || !fWt9) continue;
        const sig = (a.wb?.stations || []).map(s => `${s.name}/${s.armMm}/${s.maxKg ?? s.capacityL}`).join('|');
        if (sig === 'Pilote/3130/115|Passager 1/3130/115|Bagages/3795/40|Carburant/2580/126') {
            a.wb.stations = fWt9.wb.stations.map(s => ({ ...s }));
            if (!(a.wb.minPilotKg > 0)) a.wb.minPilotKg = fWt9.wb.minPilotKg;
            wt9Migrated = true;
        }
        if (a.unusableFuelL === 6) { a.unusableFuelL = fWt9.unusableFuelL; wt9Migrated = true; }
    }
    if (wt9Migrated) _writeLs(LS_FLEET, fleet);
    const fWt9Ldg = _readLs(LS_WT9_ATTERRISSAGE, null) ? null : AIRCRAFT_DB.find(c => c.type === 'WT9-LSA');
    if (fWt9Ldg) {
        _writeLs(LS_WT9_ATTERRISSAGE, true);
        let ldgMigrated = false;
        for (const a of fleet) {
            if (a?.type !== 'WT9-LSA') continue;
            if (a.ldgRoll === 246) { a.ldgRoll = fWt9Ldg.ldgRoll; ldgMigrated = true; }
            if (a.ldgFifty === 863) { a.ldgFifty = fWt9Ldg.ldgFifty; ldgMigrated = true; }
        }
        if (ldgMigrated) _writeLs(LS_FLEET, fleet);
    }

    return fleet;
}
export function getActiveAircraft() {
    const fleet = getFleet();
    const activeId = _readLs(LS_ACTIVE, null);
    let active = activeId ? fleet.find(a => a.id === activeId) : null;
    if (!active) {
        active = fleet[0];
        _writeLs(LS_ACTIVE, active.id);
    }
    return active;
}
export function getActiveAircraftId() {
    return _readLs(LS_ACTIVE, null) || getFleet()[0]?.id || null;
}
function _notifyFleetChanged() {
    if (typeof document !== 'undefined') {
        document.dispatchEvent(new CustomEvent('fleet-changed'));
    }
}
export function setActiveAircraft(id) {
    const fleet = getFleet();
    if (fleet.some(a => a.id === id)) {
        if (getActiveAircraftId() !== id) {
            _writeLs(LS_ACTIVE, id);
            _notifyFleetChanged();
        }
    }
}
export function addAircraft(data) {
    const fleet = getFleet();
    const aircraft = { id: _uid(), ..._sanitize(data) };
    fleet.push(aircraft);
    _writeLs(LS_FLEET, fleet);
    _notifyFleetChanged();
    return aircraft;
}
export function updateAircraft(id, data) {
    const fleet = getFleet();
    const idx = fleet.findIndex(a => a.id === id);
    if (idx === -1) return null;
    const merged = _sanitize({ ...fleet[idx], ...data, id });
    if (JSON.stringify(merged) === JSON.stringify(fleet[idx])) return fleet[idx];
    fleet[idx] = merged;
    _writeLs(LS_FLEET, fleet);
    _notifyFleetChanged();
    return fleet[idx];
}
// Mise à jour proposée depuis la base des avions. Seules les données du manuel de vol sont comparées :
// la masse et le bras à vide (pesée de l'avion), l'immatriculation, les unités et les réglages personnels
// (vitesse, consommation, marges, réserve perso) restent ceux du pilote.
const _CHAMPS_FICHE = [
    ['groundRoll', 'roulage au décollage', 'take-off roll'],
    ['fiftyFt', 'décollage 15 m', 'take-off over 50 ft'],
    ['ldgRoll', 'roulage à l’atterrissage', 'landing roll'],
    ['ldgFifty', 'atterrissage 15 m', 'landing over 50 ft'],
    ['unusableFuelL', 'carburant inutilisable', 'unusable fuel'],
    ['xwindLimitKt', 'vent traversier démontré', 'demonstrated crosswind'],
    ['vfrDayOnly', 'VFR de jour seulement', 'day VFR only'],
    ['approachSpeedKt', 'vitesse d’approche', 'approach speed'],
];
// Champs que la base ne renseigne pas pour tous les modèles : sans valeur dans la base, la saisie du pilote
// n'est ni signalée comme écart ni effacée par une mise à jour.
const _CHAMPS_FACULTATIFS = new Set(['approachSpeedKt']);
const _CHAMPS_CENTRAGE = [
    ['mtowKg', 'masse maximale', 'maximum mass'],
    ['refMassKg', 'masse de référence', 'reference mass'],
    ['minPilotKg', 'masse minimale du pilote', 'minimum pilot mass'],
    ['fuelDensity', 'densité du carburant', 'fuel density'],
    ['envelope', 'enveloppe de centrage', 'CG envelope'],
    ['stations', 'postes de chargement', 'loading stations'],
    ['groupMax', 'maximum commun à plusieurs postes', 'shared maximum for several stations'],
];
function _ficheDe(a) {
    const f = a?.type ? AIRCRAFT_DB.find(c => c.type === a.type) : null;
    return f?.wb ? f : null;
}
function _valeursFiche(fiche) {
    const ref = _sanitize({ ...fiche, wb: { ...fiche.wb, emptyMassKg: fiche.wb.emptyMassKg ?? 1, emptyArmMm: fiche.wb.emptyArmMm ?? 0 } });
    const v = {};
    const absent = (o, k) => !!fiche.source && o[k] == null;
    for (const [k] of _CHAMPS_FICHE) if (!(_CHAMPS_FACULTATIFS.has(k) && ref[k] == null) && !absent(fiche, k)) v[k] = ref[k];
    v.wb = {};
    for (const [k] of _CHAMPS_CENTRAGE) if (!absent(fiche.wb, k)) v.wb[k] = ref.wb[k];
    return v;
}
const _egal = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
// Avions de la flotte dont la fiche de la base diffère, avec la liste des écarts. Un avion sans centrage n'est
// pas concerné ; une proposition écartée ne revient qu'à la prochaine évolution de la fiche.
export function fleetDbUpdates() {
    const ignorees = _readLs(LS_FICHES_IGNOREES, {}) || {};
    const out = [];
    for (const a of getFleet()) {
        const fiche = _ficheDe(a);
        if (!fiche || !a.wb) continue;
        const v = _valeursFiche(fiche);
        const sig = JSON.stringify(v);
        if (ignorees[a.id] === sig) continue;
        // Les deux côtés passent par la même normalisation : un avion créé depuis la fiche ne diffère pas d'elle.
        const n = _sanitize(a);
        const changes = [];
        for (const [k, fr, en] of _CHAMPS_FICHE) if (k in v && !_egal(n[k], v[k])) changes.push({ key: k, fr, en });
        for (const [k, fr, en] of _CHAMPS_CENTRAGE) if (k in v.wb && !_egal(n.wb?.[k], v.wb[k])) changes.push({ key: `wb.${k}`, fr, en });
        if (changes.length) out.push({ id: a.id, label: a.registration || a.name, ficheName: fiche.name, changes, sig });
    }
    return out;
}
export function applyDbUpdate(id) {
    const a = getFleet().find(x => x.id === id);
    const fiche = _ficheDe(a);
    if (!a || !fiche || !a.wb) return null;
    const v = _valeursFiche(fiche);
    return updateAircraft(id, { ...v, wb: { ...a.wb, ...v.wb } });
}
export function dismissDbUpdate(id) {
    const a = getFleet().find(x => x.id === id);
    const fiche = _ficheDe(a);
    if (!fiche) return;
    const ignorees = _readLs(LS_FICHES_IGNOREES, {}) || {};
    ignorees[id] = JSON.stringify(_valeursFiche(fiche));
    _writeLs(LS_FICHES_IGNOREES, ignorees);
}
export function deleteAircraft(id) {
    const fleet = getFleet();
    if (fleet.length <= 1) return false;
    const idx = fleet.findIndex(a => a.id === id);
    if (idx === -1) return false;
    fleet.splice(idx, 1);
    _writeLs(LS_FLEET, fleet);
    if (getActiveAircraftId() === id) {
        _writeLs(LS_ACTIVE, fleet[0].id);
    }
    _notifyFleetChanged();
    return true;
}
export function exportFleetData() {
    return {
        app: 'metar-taf-pwa', kind: 'fleet', version: 1,
        exportedAt: new Date().toISOString(),
        fleet: getFleet(),
        activeId: getActiveAircraftId(),
    };
}
export function normalizeFleetImport(data) {
    if (!data || typeof data !== 'object' || data.kind === 'plan') return null;
    const list = Array.isArray(data.fleet) ? data.fleet : null;
    if (!list || list.length === 0 || list.length > 30) return null;
    const fleet = [];
    for (const a of list) {
        if (!a || typeof a !== 'object') return null;
        const ac = _sanitize(a);
        if (!_idValide(ac.id)) ac.id = _uid();
        fleet.push(ac);
    }
    const activeId = fleet.some(a => a.id === data.activeId) ? data.activeId : fleet[0].id;
    return { fleet, activeId };
}
export function importFleetData(data) {
    const norm = normalizeFleetImport(data);
    if (!norm) return false;
    _writeLs(LS_FLEET, norm.fleet);
    _writeLs(LS_ACTIVE, norm.activeId);
    _notifyFleetChanged();
    return true;
}
// Ajoute à la flotte les avions d'un fichier exporté (un avion ou une flotte), sans rien effacer.
// Un avion identique à un avion déjà présent (mêmes données, identifiant mis à part) n'est pas recopié ;
// un identifiant déjà pris est renouvelé. Renvoie { ajoutes, dejaPresents } ou null si le fichier est invalide.
// Comparaison sur la forme nettoyée : l'avion enregistré et celui du fichier passent par le même _sanitize.
function _empreinte(a) { const { id, ...reste } = _sanitize(a); return JSON.stringify(reste); }
// Avions du fichier déjà présents à l'identique dans la flotte (pour annoncer l'import avant de le faire).
export function aircraftAlreadyInFleet(data) {
    const norm = normalizeFleetImport(data);
    if (!norm) return [];
    const connues = new Set(getFleet().map(_empreinte));
    return norm.fleet.filter(ac => connues.has(_empreinte(ac)));
}
export function addFleetData(data) {
    const norm = normalizeFleetImport(data);
    if (!norm) return null;
    const fleet = getFleet();
    const empreinte = _empreinte;
    const connues = new Set(fleet.map(empreinte));
    const ids = new Set(fleet.map(a => a.id));
    let ajoutes = 0, dejaPresents = 0;
    for (const ac of norm.fleet) {
        const e = empreinte(ac);
        if (connues.has(e)) { dejaPresents++; continue; }
        const nouvel = { ...ac, id: ids.has(ac.id) ? _uid() : ac.id };
        fleet.push(nouvel);
        connues.add(e); ids.add(nouvel.id);
        ajoutes++;
    }
    if (ajoutes) {
        _writeLs(LS_FLEET, fleet);
        _notifyFleetChanged();
    }
    return { ajoutes, dejaPresents };
}
export function exportAircraftData(id) {
    const ac = getFleet().find(a => a.id === id);
    if (!ac) return null;
    return {
        app: 'metar-taf-pwa', kind: 'fleet', version: 1, single: true,
        exportedAt: new Date().toISOString(),
        fleet: [ac], activeId: ac.id,
    };
}
export function importAircraftData(id, data) {
    const list = data && typeof data === 'object' && Array.isArray(data.fleet) ? data.fleet : null;
    if (!list || list.length !== 1 || !list[0] || typeof list[0] !== 'object') {
        return { ok: false, reason: 'not-single' };
    }
    const updated = updateAircraft(id, _sanitize(list[0]));
    return updated ? { ok: true } : { ok: false, reason: 'not-found' };
}
const WB_MASS_UNITS = ['kg', 'lbs'];
const WB_ARM_UNITS = ['mm', 'm', 'ft', 'in'];
function _dedupeStationNames(stations) {
    const seen = new Set();
    for (const st of stations) {
        if (!st || typeof st !== 'object' || !st.name) continue;
        let name = String(st.name).trim();
        if (seen.has(name.toLowerCase())) {
            let n = 2;
            while (seen.has(`${name} ${n}`.toLowerCase())) n++;
            name = `${name} ${n}`.slice(0, 24);
        }
        seen.add(name.toLowerCase());
        st.name = name;
    }
    return stations;
}
function _sanitizeWb(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const num = (v) => (typeof v === 'number' && isFinite(v) ? v : NaN);
    const emptyMassKg = num(raw.emptyMassKg);
    const emptyArmMm = num(raw.emptyArmMm);
    if (!(emptyMassKg > 0) || !isFinite(emptyArmMm)) return null;
    // Enveloppe gardée dans l'ordre saisi, périmètre certifié du manuel : la réordonner élargirait une
    // enveloppe concave (fiche 16). Un tracé qui se croise est signalé à la saisie, jamais réparé.
    const envelope = (Array.isArray(raw.envelope) ? raw.envelope : [])
        .map(p => (Array.isArray(p) ? [num(p[0]), num(p[1])] : [NaN, NaN]))
        .filter(p => p[0] > 0 && isFinite(p[1]))
        .slice(0, 16);
    if (envelope.length < 3) return null;
    const stations = [];
    let fuelSeen = false;
    for (const s of (Array.isArray(raw.stations) ? raw.stations : []).slice(0, 12)) {
        if (!s || typeof s !== 'object') continue;
        const armMm = num(s.armMm);
        const fuel = s.fuel === true && !fuelSeen;
        if (s.fuel === true) fuelSeen = true;
        const maxKg = num(s.maxKg);
        const name = String(s.name || '').slice(0, 24).trim() || 'Poste';
        if (fuel) {
            const capL = num(s.capacityL) > 0 ? num(s.capacityL) : maxKg;
            stations.push({ name, armMm: isFinite(armMm) ? armMm : null, maxKg: null, capacityL: capL > 0 ? capL : null, fuel });
            continue;
        }
        stations.push({
            name,
            armMm: isFinite(armMm) ? armMm : null,
            maxKg: maxKg > 0 ? maxKg : (DEFAULT_STATION_MAX_KG[name.toLowerCase()] ?? null),
            fuel,
            ...(s.reservoir === true ? { reservoir: true } : {}),
        });
    }
    _dedupeStationNames(stations);

    const mtowKg = num(raw.mtowKg);
    const minPilotKg = num(raw.minPilotKg);
    const density = num(raw.fuelDensity);
    const refMass = num(raw.refMassKg);
    const groupMax = (Array.isArray(raw.groupMax) ? raw.groupMax : [])
        .filter(g => g && Array.isArray(g.names) && num(g.maxKg) > 0)
        .map(g => ({ names: g.names.map(n => String(n).slice(0, 24).trim()), maxKg: num(g.maxKg) }))
        .filter(g => g.names.length > 1 && g.names.every(n => stations.some(s => s.name === n)))
        .slice(0, 4);
    return {
        units: {
            mass: WB_MASS_UNITS.includes(raw.units?.mass) ? raw.units.mass : 'kg',
            arm: WB_ARM_UNITS.includes(raw.units?.arm) ? raw.units.arm : 'mm',
        },
        emptyMassKg,
        emptyArmMm,
        mtowKg: mtowKg > 0 ? mtowKg : null,
        minPilotKg: minPilotKg > 0 ? minPilotKg : null,
        refMassKg: refMass > 0 ? refMass : null,
        fuelDensity: density > 0.5 && density < 1.2 ? density : 0.72,
        envelope,
        stations,
        // Absent quand la fiche n'en a pas : une flotte enregistrée sans maximum commun reste identique.
        ...(groupMax.length ? { groupMax } : {}),
    };
}
function _fuelStationCapacityL(wb) {
    if (!wb || typeof wb !== 'object' || !Array.isArray(wb.stations)) return null;
    const st = wb.stations.find(s => s && s.fuel === true);
    const cap = Number(st?.capacityL ?? st?.maxKg);
    return (isFinite(cap) && cap > 0) ? cap : null;
}
export function fuelCapacityOf(ac) {
    return _fuelStationCapacityL(ac?.wb);
}
export function usableFuelOf(ac) {
    const cap = _fuelStationCapacityL(ac?.wb);
    if (cap == null) return null;
    const un = (ac?.unusableFuelL > 0) ? ac.unusableFuelL : 0;
    const usable = Math.round((cap + capaciteAuxiliaireL(ac.wb) - un) * 10) / 10;
    return usable > 0 ? usable : null;
}
function _sanitize(data) {
    const gr = parseInt(data.groundRoll, 10);
    const ft = parseInt(data.fiftyFt, 10);
    const sm = parseInt(data.safetyMargin, 10);
    const cs = parseInt(data.cruiseSpeedKt, 10);
    const fb = parseFloat(data.fuelBurnLph);
    const xw = parseInt(data.xwindLimitKt, 10);
    const rem = parseInt(data.reserveExtraMin, 10);
    const lr = parseInt(data.ldgRoll, 10);
    const lf = parseInt(data.ldgFifty, 10);
    const vapp = parseInt(data.approachSpeedKt, 10);
    const cfpm = parseInt(data.climbFpm, 10);
    const cburn = parseFloat(data.climbBurnLph);
    let uf = parseFloat(data.unusableFuelL);
    if (isNaN(uf) || uf <= 0) {
        const legacy = parseInt(data.usableFuelL, 10);
        const cap = _fuelStationCapacityL(data.wb);
        if (!isNaN(legacy) && legacy > 0 && cap > legacy) {
            uf = Math.round((cap - legacy) * 10) / 10;
        }
    }
    const out = {
        name: String(data.name || 'Avion').slice(0, 40),
        registration: String(data.registration || '').slice(0, 12).toUpperCase(),
        type: String(data.type || '').slice(0, 20),
        groundRoll: isNaN(gr) || gr <= 0 ? DEFAULT_AIRCRAFT.groundRoll : gr,
        fiftyFt: isNaN(ft) || ft <= 0 ? DEFAULT_AIRCRAFT.fiftyFt : ft,
        safetyMargin: isNaN(sm) ? 20 : Math.max(0, Math.min(50, sm)),
        cruiseSpeedKt: isNaN(cs) || cs <= 0 ? null : cs,
        fuelBurnLph: isNaN(fb) || fb <= 0 ? null : fb,
        climbFpm: isNaN(cfpm) || cfpm <= 0 || cfpm > 3000 ? null : cfpm,
        climbBurnLph: isNaN(cburn) || cburn <= 0 || cburn > 500 ? null : cburn,
        // Carburant inutilisable du manuel : jamais consommable, il s'ajoute au total requis des devis.
        unusableFuelL: isNaN(uf) || uf <= 0 || uf > 99 ? null : uf,
        // Vent traversier démontré (manuel) : sans lui, le GO/NO-GO garde ses seuils génériques.
        xwindLimitKt: isNaN(xw) || xw <= 0 || xw > 40 ? null : xw,
        // Majoration personnelle, ajoutée à la réserve réglementaire, jamais retranchée.
        reserveExtraMin: isNaN(rem) ? 0 : Math.max(0, Math.min(60, rem)),
        // ULM : réserve de jour de 15 min (arrêté du 17/02/2025, art. 4.1.4).
        isULM: data.isULM === true || data.isULM === 'true' || data.isULM === 1,
        isMultiTurbine: data.isMultiTurbine === true || data.isMultiTurbine === 'true' || data.isMultiTurbine === 1,
        // Avion limité au VFR de jour par son manuel de vol (ex. WT9 LSA, § 2.12) : une nav de nuit est signalée en rouge
        vfrDayOnly: data.vfrDayOnly === true || data.vfrDayOnly === 'true' || data.vfrDayOnly === 1,
        ldgRoll: isNaN(lr) || lr <= 0 ? null : lr,
        ldgFifty: isNaN(lf) || lf <= 0 ? null : lf,
        // Vitesse d'approche du manuel (IAS, kt) : majoration du vent arrière à l'atterrissage (Safety Sense 7).
        approachSpeedKt: isNaN(vapp) || vapp < 30 || vapp > 150 ? null : vapp,
        wb: _sanitizeWb(data.wb),
    };
    // Distances absentes remplacées par celles du DR400-120 : la fiche le garde, la Flotte l'affiche
    // jusqu'à ce que le pilote les saisisse (audit du 06/12/2026).
    if (isNaN(gr) || gr <= 0 || isNaN(ft) || ft <= 0) out.distancesParDefaut = true;
    if (_idValide(data.id)) out.id = data.id;
    return out;
}
// Valeurs que le stockage a refusées (plein, navigation privée), gardées en texte JSON et relues à leur place
// pendant la séance, comme les chargements du centrage (wb-core.js). Sinon une fiche modifiée disparaissait dès
// l'enregistrement, et l'avion par défaut changeait d'identifiant à chaque lecture.
const _nonEnregistre = new Map();
export function flotteNonEnregistree() {
    return _nonEnregistre.size > 0;
}
function _readLs(key, fallback) {
    try {
        const raw = _nonEnregistre.has(key) ? _nonEnregistre.get(key) : localStorage.getItem(key);
        if (raw == null) return fallback;
        return JSON.parse(raw);
    } catch {
        return fallback;
    }
}

function _writeLs(key, value) {
    const raw = JSON.stringify(value);
    try {
        localStorage.setItem(key, raw);
        _nonEnregistre.delete(key);
    } catch {
        _nonEnregistre.set(key, raw);
    }
}
