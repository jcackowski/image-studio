// Applies a pinned theme before first paint so the page doesn't flash. A file rather than an
// inline script, so the Content Security Policy can allow scripts from this site only.
try {
	var t = localStorage.getItem('theme');
	if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch (e) {}
