const IS_TEST_CHANNEL = typeof location !== 'undefined'
    && /^\/test\//.test(location.pathname);
export function bigDataUrl(path) {
    return IS_TEST_CHANNEL ? '/' + String(path).replace(/^\//, '') : path;
}
