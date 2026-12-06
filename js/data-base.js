const IS_TEST_CHANNEL = typeof location !== 'undefined'
    && /^\/test(\/|$)/.test(location.pathname); // même test que canal-test.js (audit du 06/12/2026)
export function bigDataUrl(path) {
    return IS_TEST_CHANNEL ? '/' + String(path).replace(/^\//, '') : path;
}
