// Loads Google Tag Manager, which sends the app's usage events (src/lib/client/analytics.ts) to Google Analytics.
// A file rather than Google's inline snippet, so the Content Security Policy keeps allowing only listed script
// files. Only on the live site: development, previews and the workers.dev address send nothing.
window.dataLayer = window.dataLayer || [];
if (location.hostname === 'imagestudio.jaycackowski.com') {
	// Before the container starts: Analytics' own automatic page view would carry the real address (session ids,
	// sign-in codes), so it's turned off and the default address is the site root. The app sends its own page views.
	// Pushed the way Google's gtag snippet does, as an `arguments` object.
	var gtag = function () {
		window.dataLayer.push(arguments);
	};
	gtag('set', { page_location: location.origin + '/', send_page_view: false });
	window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
	var gtm = document.createElement('script');
	gtm.async = true;
	gtm.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-NLXXN8MT';
	document.head.appendChild(gtm);
}
