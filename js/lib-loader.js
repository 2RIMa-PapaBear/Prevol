window.__libPromises = {};
window.__chargerLib = function (urls) {
    return Promise.all((Array.isArray(urls) ? urls : [urls]).map(function (u) {
        if (!window.__libPromises[u]) {
            window.__libPromises[u] = new Promise(function (resolve, reject) {
                var el;
                if (u.endsWith('.css')) {
                    el = document.createElement('link');
                    el.rel = 'stylesheet'; el.href = u;
                } else {
                    el = document.createElement('script');
                    el.src = u; el.async = false;
                }
                el.onload = function () { resolve(u); };
                el.onerror = function () { delete window.__libPromises[u]; reject(new Error('chargement impossible : ' + u)); };
                document.head.appendChild(el);
            });
        }
        return window.__libPromises[u];
    }));
};
(function () {
    var btn = document.getElementById('btn-notice');
    if (btn) btn.addEventListener('click', function () {
        window.location.href = document.documentElement.lang === 'en' ? 'notice-en.html' : 'notice-fr.html';
    });
})();
