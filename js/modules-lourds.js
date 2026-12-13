import { chargerModule } from './bandeaux.js';

const CHEMINS = {
    goNogo: './go-nogo.js',
    carte: './regional-map.js',
    degagements: './alternates.js',
    decollage: './takeoff-ui.js',
    dossier: './flight-file.js',
    centrage: './wb-ui.js',
    frequences: './frequencies-ui.js',
    planif: './flight-planner-ui.js',
    profil: './elevation-chart.js',
};

let _modules = null;
let _promesse = null;

export function modulesLourdsCharges() { return !!_modules; }

export function chargerModulesLourds() {
    if (!_promesse) {
        const noms = Object.keys(CHEMINS);
        _promesse = Promise.all(noms.map(n => chargerModule(CHEMINS[n]))).then((mods) => {
            const m = {};
            noms.forEach((n, i) => { m[n] = mods[i]; });
            _modules = m;
            return m;
        });
        _promesse.catch(() => { _promesse = null; });
    }
    return _promesse;
}

export function prechargerModulesLourds() {
    const lancer = () => { chargerModulesLourds().catch(() => {}); };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(lancer, { timeout: 1500 });
    else setTimeout(lancer, 200);
}

function differe(module, fonction) {
    return (...args) => {
        if (_modules) return _modules[module][fonction](...args);
        return chargerModulesLourds()
            .then(m => m[module][fonction](...args))
            .catch((err) => { console.error(`${CHEMINS[module]} ${fonction}`, err); });
    };
}

export const renderGoNoGo = differe('goNogo', 'renderGoNoGo');
export const refreshPressureTrend = differe('goNogo', 'refreshPressureTrend');
export const refreshSigmet = differe('goNogo', 'refreshSigmet');
export const refreshFreezingLevel = differe('goNogo', 'refreshFreezingLevel');
export const refreshAirspaceCtx = differe('goNogo', 'refreshAirspaceCtx');
export const toggleRegionalMap = differe('carte', 'toggleRegionalMap');
export const showRegionalMapFor = differe('carte', 'showRegionalMapFor');
export const openRegionalMap = differe('carte', 'openRegionalMap');
export const showAlternates = differe('degagements', 'showAlternates');
export const showTakeoffWidget = differe('decollage', 'showTakeoffWidget');
export const showFlightFile = differe('dossier', 'showFlightFile');
export const refreshWbWidget = differe('centrage', 'refreshWbWidget');
export const showFrequenciesWidget = differe('frequences', 'showFrequenciesWidget');
export const showFlightPlanner = differe('planif', 'showFlightPlanner');
export const majBoutonRetour = differe('planif', 'majBoutonRetour');
export const changerEscale = differe('planif', 'changerEscale');
export const clearElevationChart = differe('profil', 'clearElevationChart');
export const refreshElevationChart = differe('profil', 'refreshElevationChart');
