import { state } from './core.js';
export async function captureTafChart(rawTaf) {
    // Le graphique se redessine par le rappel posé par app.js. Importer './app.js' ici en chargerait
    // une seconde copie : la page le charge avec « ?v= », donc sous une autre adresse de module.
    const generer = state.refreshCallback;
    if (typeof generer !== 'function') return null;

    const input = document.getElementById('tafInput');
    const canvas = document.getElementById('tafCanvas');
    if (!input || !canvas || !String(rawTaf || '').trim()) return null;

    const html = document.documentElement;
    const wasLight = html.classList.contains('theme-light');
    const savedDpr = window.devicePixelRatio;
    const dprPropre = Object.prototype.hasOwnProperty.call(window, 'devicePixelRatio');
    const savedVal = input.value;
    const savedW = state.chartRenderWidthOverride ?? null;
    const saved = {
        lastRenderState: state.lastRenderState,
        lastCacheKey: state.lastCacheKey,
        lastParsed: state.lastParsed,
        requestedIcao: state.requestedIcao,
        manualTargetHour: state.manualTargetHour,
        forcedRunway: state.forcedRunway,
        chartNoSunLayer: !!state.chartNoSunLayer,
    };

    try {
        html.classList.add('theme-light');
        window.devicePixelRatio = 2;
        state.chartRenderWidthOverride = 760;
        input.value = String(rawTaf);
        state.lastRenderState = null;
        state.lastCacheKey = null;
        state.manualTargetHour = -1;
        state.chartNoSunLayer = true;
        generer();
        await new Promise((r) => {
            let done = false;
            const fin = () => { if (!done) { done = true; clearTimeout(timer); r(); } };
            const timer = setTimeout(fin, 250);
            requestAnimationFrame(() => requestAnimationFrame(fin));
        });
        const imgData = canvas.toDataURL('image/jpeg', 0.92);
        const ratio = canvas.width > 0 ? canvas.height / canvas.width : 0.4;
        if (!imgData || imgData.length < 200 || ratio <= 0 || ratio > 2) return null;
        return { imgData, ratio, fmt: 'JPEG' };
    } catch (e) {
        console.warn('capture graphique TAF ignorée :', e.message);
        return null;
    } finally {
        try {
            // Affecter devicePixelRatio crée une propriété qui masque celle de l'écran : la retirer
            // pour que la valeur suive de nouveau le zoom et l'écran.
            if (dprPropre) window.devicePixelRatio = savedDpr;
            else delete window.devicePixelRatio;
            if (!wasLight) html.classList.remove('theme-light');
            input.value = savedVal;
            state.chartRenderWidthOverride = savedW;
            Object.assign(state, saved);
            state.lastRenderState = null;
            generer();
        } catch {   }
    }
}
