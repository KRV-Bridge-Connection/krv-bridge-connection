import { EVENT_TYPES, NAV_EVENT, init as initRouter } from '@aegisjsproject/router';
import { observeEvents } from '@aegisjsproject/callback-registry/events.js';
import { registerRootCommand, initRootCommands } from '@aegisjsproject/commands';
import { createPolicy } from '@shgysk8zer0/kazoo/trust.js';
import { logEvent, EVENTS, init as initAnalytics } from './firebase/analytics.js';
import '@shgysk8zer0/components/weather/current.js';
import '@kernvalley/components/events.js';
import '@shgysk8zer0/components/github/user.js';
import '@shgysk8zer0/components/notification/html-notification.js';
import '@aegisjsproject/pwa-prompt';
import '@shgysk8zer0/components/scroll-snap.js';
import '@shgysk8zer0/components/youtube/player.js';
import '@aegisjsproject/button/share.js';

initRouter(document.scripts.namedItem('aegis-routes'), {
	rootEl: document.getElementById('main'),
	notFound: '/js/routes/404.js',
	observePreloads: true,
});

observeEvents(document.getElementById('main'));
initRootCommands();

document.documentElement.classList.add('js');
document.documentElement.classList.remove('no-js');

Promise.all([
	fetch('/firebase.json', { referrerPolicy: 'origin', headers: { Accept: 'application/json' } })
		.then(resp => resp.json()),
	import('@aegisjsproject/firebase-account-routes/auth.js'),
]).then(([config, { initializeFirebaseApp, logout }]) => {
	initializeFirebaseApp(config);

	registerRootCommand('--logout', async ({ source }) => {
		if (source instanceof HTMLButtonElement) {
			source.disabled = true;
		}

		fetch('/api/logout').then(resp => {
			if (resp.ok) {
				localStorage.setItem('token:expires', 0);
			}
		});

		logout();
	});
}).catch(reportError);

const policy = createPolicy('sw#script-url', {
	createScriptURL(input) {
		const url = new URL(input, document.baseURI);

		if (url.origin === location.origin) {
			return url.href;
		} else {
			throw new TypeError(`${input} is not an allowed script URL.`);
		}
	}
});

if (typeof navigator.serviceWorker?.register === 'function') {
	await navigator.serviceWorker.register(policy.createScriptURL(document.documentElement.dataset.serviceWorker), {
		type: 'module',
	});

	Promise.all([
		navigator.serviceWorker.ready,
		customElements.whenDefined('html-notification')
	]).then(async ([reg, HTMLNotificationElement]) => {
		reg.addEventListener('updatefound', async ({ target }) => {
			target.update();

			// const HTMLNotificationElement = await customElements.whenDefined('html-notification');
			const notification = new HTMLNotificationElement('Update available', {
				body: 'App updated in background. Would you like to reload to see updates?',
				requireInteraction: true,
				actions: [{
					title: 'Reload',
					action: 'reload',
				}, {
					title: 'Dismiss',
					action: 'dismiss',
				}]
			});

			notification.addEventListener('notificationclick', ({ target, action }) => {
				switch(action) {
					case 'dismiss':
						target.close();
						break;

					case 'reload':
						target.close();
						location.reload();
						break;
				}
			});
		});

		if ('periodicSync' in reg) {
			const status = await navigator.permissions.query({
				name: 'periodic-background-sync',
			}).catch(() => ({ state: 'denied' }));

			if (status.state === 'granted') {
				try {
					const tags = await reg.periodicSync.getTags();

					if (! tags.includes('partners-sync')) {
						await reg.periodicSync.register('partners-sync', {
							minInterval: 24 * 60 * 60 * 1000, // 24 hours
						});
					}
				} catch (error) {
					console.error('Periodic sync registration failed:', error);
				}
			};
		}
	});
}

// function logEventx(type = 'load', {
// 	timestamp = Date.now(),
// 	data,
// } = {}) {
// 	const body = new FormData();
// 	const url = new URL(location.href);

// 	body.set('type', type);
// 	body.set('id', crypto.randomUUID());
// 	body.set('timestamp', timestamp);

// 	// Detects WebView on iOS
// 	if (typeof globalThis.webkit?.messageHandlers === 'object') {
// 		body.set('displayMode', 'webview');
// 	} else {
// 		body.set(
// 			'displayMode',
// 			['browser', 'standalone', 'minimal-ui', 'fullscreen', 'window-controls-overlay']
// 				.find(mode => matchMedia(`(display-mode: ${mode})`).matches) ?? 'browser'
// 		);
// 	}


// 	// Facebook is odd...
// 	if (URL.canParse(document.referrer)) {
// 		body.set('referrer', document.referrer);
// 	} else if (url.searchParams.has('fbclid')) {
// 		body.set('referrer', 'https://facebook.com/');
// 	}

// 	if (typeof data === 'string' && data.length !== 0) {
// 		body.set('data', data);
// 	}

// 	const result = navigator.sendBeacon('/api/analytics', body);
// 	// Wait for send to preserve UTM params
// 	setTimeout(() => {
// 		if (url.searchParams.has('utm_source') || url.searchParams.has('utm_medium')) {
// 			url.searchParams.delete('utm_source');
// 			url.searchParams.delete('utm_medium');
// 			url.searchParams.delete('utm_campaign');
// 			url.searchParams.delete('utm_term');
// 			url.searchParams.delete('utm_content');
// 			url.searchParams.delete('fbclid');
// 			history.replaceState(history.state, '', url.href);
// 		} else if (url.searchParams.has('fbclid')) {
// 			url.searchParams.delete('fbclid');
// 			history.replaceState(history.state, '', url.href);
// 		}
// 	}, 300);

// 	return result;
// };

document.addEventListener('click', event => {
	const link = event.target.closest('a[href]');

	if (link instanceof HTMLAnchorElement && link.origin !== location.origin) {
		switch(link.protocol) {
			case 'https:':
				logEvent(EVENTS.CLICK, { data: link.origin });
				break;

			case 'tel:':
				logEvent(EVENTS.CALL, { data: link.pathname });
				break;

			case 'mailto:':
				logEvent(EVENTS.EMAIL, { data: link.pathname });
				break;
		}
	}
}, { passive: true });

document.addEventListener('submit', ({ target }) => {
	logEvent(EVENTS.SUBMIT, { data: target.id ?? target.name });
}, { passive: true });

globalThis.addEventListener('afterprint', () => logEvent(EVENTS.PRINT, { data: location.pathname }), { passive: true });

document.addEventListener(NAV_EVENT, event => {
	event.waitUntil(async () => {
		if (event.reason === EVENT_TYPES.load) {
			const oldLink = document.querySelector('#nav a.active');
			const newLink = [...document.querySelectorAll('#nav a:not(.active)')].find(a => a.href === location.href);
			logEvent(EVENTS.PAGE_VIEW, { data: location.pathname });

			if (oldLink instanceof HTMLElement) {
				oldLink.inert = false;
				oldLink.tabIndex = 0;
				oldLink.classList.remove('active', 'no-pointer-events');
			}

			if (newLink instanceof HTMLElement) {
				newLink.inert = true;
				newLink.classList.add('active', 'no-pointer-events');
			}
		}
	});
});

initAnalytics();
logEvent(EVENTS.PAGE_VIEW);
