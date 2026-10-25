try {
    if (!(localStorage.getItem('theme-chosen') === '1' && localStorage.getItem('theme-mode') === 'dark')) {
        document.documentElement.classList.add('theme-light');
    }
} catch (e) { document.documentElement.classList.add('theme-light'); }
