// Applies a pinned theme before first paint so the page doesn't flash. A file rather than an
// inline script, so the Content Security Policy can allow scripts from this site only.
try {
	var t = localStorage.getItem('theme');
	if (t === 'light' || t === 'dark') {
		document.documentElement.dataset.theme = t;
		// Same as applyThemeColor in src/lib/client/theme.ts: only the pinned scheme's theme-color applies.
		document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) {
			m.media = m.dataset.scheme === t ? 'all' : 'not all';
		});
	}
} catch (e) {}
