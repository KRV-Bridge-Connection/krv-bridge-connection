import { pathToFileURL } from 'node:url';

const ROOT = pathToFileURL(`${globalThis.process.cwd()}/`);
const FILE = './firebase.json';

export function firebaseConfig() {
	const CONFIG_ID = new URL(FILE, ROOT.href).href;

	return {
		name: 'firebase-config',
		resolveId: {
			order: 'pre',
			handler(source, importer, { attributes: attrs, custom }) {
				if (attrs.type !== 'json' || !source.endsWith('/firebase.json')) {
					return null;
				} else {
					return { id: CONFIG_ID, external: false, attributes: attrs, assertions: attrs, custom: custom ?? {} };
				}
			},
		},
		load(id) {
			if (id !== CONFIG_ID) {
				return null;
			} else {
				return `export default ${JSON.stringify({
					apiKey: globalThis.process.env.FIREBASE_API_KEY,
					appId: globalThis.process.env.FIREBASE_APP_ID,
					authDomain: globalThis.process.env.FIREBASE_AUTH_DOMAIN,
					measurementId: globalThis.process.env.FIREBASE_MEASUREMENT_ID,
					messagingSenderId: globalThis.process.env.FIREBASE_MESSAGE_SENDER_ID,
					projectId: globalThis.process.env.FIREBASE_PROJECT_ID,
					storageBucket: globalThis.process.env.FIREBASE_STORAGE_BUCKET,
				})};`;
			}
		},
	};
}
