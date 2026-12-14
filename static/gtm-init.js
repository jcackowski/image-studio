// Loads Google Tag Manager, which sends the app's usage events (src/lib/client/analytics.ts) to Google Analytics.
// A file rather than Google's inline snippet, so the Content Security Policy keeps allowing only listed script
// files. Only on the live site: development, previews and the netlify.app address send nothing.
window.dataLayer = window.dataLayer || [];
if (location.hostname === 'imagestudio.jaycackowski.com') {
	window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
	var gtm = document.createElement('script');
	gtm.async = true;
	gtm.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-NLXXN8MT';
	document.head.appendChild(gtm);
}
