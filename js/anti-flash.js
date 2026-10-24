try {
    if (localStorage.getItem('theme-mode') === 'light') {
        document.documentElement.classList.add('theme-light');
    }
} catch (e) {  }
