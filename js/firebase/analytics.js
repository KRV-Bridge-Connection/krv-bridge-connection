import { initializeAnalytics, logEvent as le } from 'firebase/analytics';
import { initializeApp } from 'firebase/app';

const GOOGLE_TAG_MANAGER = 'https://www.googletagmanager.com/gtag/js';
const UNSUPPORTED_SYMBOL = Symbol('TrustedTypes:Unsupported');
const { resolve: analyticsResolve, reject: analyticsReject, promise: analyticsPromise } = Promise.withResolvers();
let initialized = false;

export const EVENTS = Object.freeze({
	PAGE_VIEW: 'page_view',
	SHARE: 'share',
	PRINT: 'page_print',
	CALL: 'contact_phone',
	EMAIL: 'contact_email',
	SUBMIT: 'form_submit',
	SEARCH: 'view_search_results',
	EXTERNAL_LINK: 'outbound',
	CLICK: 'click',
});

/**
 * @typedef {(typeof EVENTS)[keyof typeof EVENTS]} AnalyticsEvent
 */


if (! Array.isArray(globalThis.dataLayer)) {
	globalThis.dataLayer = [];
}

export const gtag = typeof globalThis.gtag === 'function'
	? globalThis.gtag
	: function gtag() {
		globalThis.dataLayer.push(arguments);
	};

if (typeof globalThis.gtag !== 'function') {
	globalThis.gtag = gtag;
	gtag('js', new Date());
}

function getDisplayMode() {
	if (typeof globalThis.webkit?.messageHandlers === 'object') {
		return 'webview';
	} else if (navigator?.standalone === true) {
		return 'standalone';
	} else {
		return ['browser', 'standalone', 'minimal-ui', 'fullscreen', 'window-controls-overlay']
			.find(mode => matchMedia(`(display-mode: ${mode})`).matches) ?? 'browser';
	}
}

export function createScriptURL(input) {
	const url = URL.parse(input);

	if (url instanceof URL && url.origin === 'https://www.googletagmanager.com' && url.pathname === '/gtag/js') {
		return input;
	} else {
		throw new TypeError(`${input} is not a valid Google Analytics script.`);
	}
}

/**
 * @type {Map<string|Symbol, TrustedTypePolicy}
 */
const policies = new Map([[UNSUPPORTED_SYMBOL, Object.freeze({ createScriptURL })]]);
const display_mode = getDisplayMode();

export function createGAPolicy(name = 'ga#script-url') {
	if (policies.has(name)) {
		return policies.get(name);
	} else if (typeof globalThis?.trustedTypes?.createPolicy === 'function') {
		const policy = trustedTypes.createPolicy(name, { createScriptURL });
		policies.set(name, policy);
		return policy;
	} else {
		return policies.get(UNSUPPORTED_SYMBOL);
	}
}

/**
 *
 * @param {object} options
 * @param {string} [options.id]
 * @param {TrustedTypePolicy} [options.policy]
 * @param {string} [options.dataLayer="dataLayer"]
 * @param {boolean} [options.async=true]
 * @param {"use-credentials"|"anonymous"|""} [options.crossOrigin="anonymous"]
 * @param {ReferrerPolicy} [options.referrerPolicy="no-referrer"]
 * @param {"high"|"low"|"auto"} [options.fetchPriority="low"]
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<HTMLScriptElement>}
 */
export function createGAScript({
	id,
	policy,
	dataLayer = 'dataLayer',
	async = true,
	crossOrigin = 'anonymous',
	referrerPolicy = 'no-referrer',
	fetchPriority = 'low',
	signal: s,
} = {}) {
	const { resolve, reject, promise: ready } = Promise.withResolvers();

	if (s?.aborted) {
		reject(s.reason);
	} else {
		const controller = new AbortController();

		try {
			const signal = s instanceof AbortSignal ? AbortSignal.any([s, controller.signal]) : controller.signal;
			const script = document.createElement('script');
			const url = new URL(GOOGLE_TAG_MANAGER);

			url.searchParams.set('l', dataLayer);

			if (typeof id === 'string' && id.length !== 0) {
				url.searchParams.set('id', id);
			}

			script.async = async;
			script.crossOrigin = crossOrigin;
			script.referrerPolicy = referrerPolicy;
			script.fetchPriority = fetchPriority;
			script.src = typeof policy?.createScriptURL === 'function' ? policy.createScriptURL(url.href) : url.href;

			script.addEventListener('error', ({ target }) => {
				const error = new DOMException(`Error loading ${target.src}`, 'NetworkError');
				reject(error);
				controller.abort(error);
			}, { signal });

			script.addEventListener('load', ({ target }) => {
				resolve(target);
				controller.abort();
			}, { signal });

			document.head.appendChild(script);

			if (s instanceof AbortSignal) {
				s.addEventListener('abort', ({ target }) => reject(target.reason), { once: true, signal: controller.signal });
			}
		} catch(err) {
			controller.abort(err);
			reject(err);
		}
	}

	return ready;
}

export async function init(config, {
	dataLayer = 'dataLayer',
	async = true,
	crossOrigin = 'anonymous',
	referrerPolicy = 'no-referrer',
	fetchPriority = 'low',
	policyName = 'ga#script-url',
	signal,
} = {}) {
	if (signal instanceof AbortSignal && signal.aborted) {
		throw signal.reason;
	} else if (! initialized) {
		initialized = true;
		const app = initializeApp(config);
		const policy = await createGAPolicy(policyName);
		const host = location.hostname;
		const isPreview =
			host.endsWith('.netlify.app') || host.endsWith('.netlify.live');

		gtag('config', config.measurementId, {
			cookie_domain: isPreview ? host : 'auto',
		});

		await createGAScript({ id: config.measurementId, policy, dataLayer, async, crossOrigin, referrerPolicy, fetchPriority, signal }).then(() => {
			const analytics = initializeAnalytics(app, {
				config: {
					send_page_view: false,
					// page_location: location.origin + location.pathname,
					// page_path: location.pathname,
					// page_title: document.title,
				},
			});

			analyticsResolve(analytics);
		}).catch(err => {
			analyticsReject(err);
			reportError(err);
		});
	}
}

/**
 *
 * @param {AnalyticsEvent} type
 * @param {object} [params]
 * @param {string} [params.data]
 */
export async function logEvent(type, { data } = {}) {
	const params = new URLSearchParams(location.search);
	const analytics = await analyticsPromise;

	le(analytics, type, {
		page_title: document.title,
		page_location: location.origin + location.pathname,
		page_path: location.pathname,
		display_mode,
		campaign_source: params.get('utm_source') || undefined,
		campaign_medium: params.get('utm_medium') || undefined,
		campaign_name: params.get('utm_campaign') || undefined,
		campaign_term: params.get('utm_term') || undefined,
		campaign_content: params.get('utm_content') || undefined,
		campaign_id: params.get('utm_id') || undefined,
		data: typeof data === 'string' ? data : undefined,
	});
}

export const pageView = (data) => logEvent(EVENTS.PAGE_VIEW, { data });
