import {
	createHandler, HTTPBadRequestError, HTTPForbiddenError, HTTPNotFoundError, HTTPUnauthorizedError,
} from '@shgysk8zer0/lambda-http';
import { getStore } from '@netlify/blobs';
import { verifyJWT } from '@shgysk8zer0/jwk-utils';
import { checkGeohash } from '@shgysk8zer0/geoutils';
import { getPublicKey } from './_shared/utils.js';
import { captureException, flush, logger } from './_shared/sentry.js';

export default createHandler({
	async get(req, { ip, geo }) {
		// All uploads/blobs are considered public
		const { searchParams } = new URL(req.url);

		if (searchParams.has('id')) {
			const uploads = getStore('uploads');
			const upload = await uploads.getWithMetadata(searchParams.get('id'), { type: 'blob' });

			if (upload?.data instanceof Blob) {
				return new Response(upload.data, {
					headers: {
						'X-SHA-256-HASH': upload.metadata.hash,
						'X-FILENAME': upload.metadata.name,
						'X-CREATED': upload.metadata.created,
					}
				});
			} else {
				throw new HTTPNotFoundError(`Could not find ${searchParams.get('id')}.`);
			}
		} else if (req.cookies.has('org-jwt')) {
			const result = await verifyJWT(req.cookies.get('org-jwt'), await getPublicKey(), {
				entitlements: ['blob:list'],
				claims: ['exp', 'sub'],
				roles: ['admin'],
				cdniip: ip,
				swname: req.headers.get('User-Agent'),
				geohash(hash) {
					return checkGeohash(hash, geo, { radius: 10_000 });
				}
			});

			if (result instanceof Error) {
				throw new HTTPForbiddenError('You do not have permission to access this data.', { cause: result });
			} else {
				const uploads = getStore('uploads');
				const list = await uploads.list();
				return Response.json(list.blobs);
			}
		}
	},
	async post(req, { ip, geo }) {
		if (! req.cookies.has('org-jwt')) {
			throw new HTTPUnauthorizedError('Missing required token.');
		} else {
			const result = await verifyJWT(req.cookies.get('org-jwt'), await getPublicKey(), {
				entitlements: ['blob:write'],
				claims: ['exp', 'sub'],
				roles: ['admin'],
				cdniip: ip,
				swname: req.headers.get('User-Agent'),
				geohash(hash) {
					return checkGeohash(hash, geo, { radius: 10_000 });
				}
			});

			if (result instanceof Error) {
				throw new HTTPForbiddenError('You do not have permission to access this data.', { cause: result });
			} else {
				const data = await req.formData();
				const upload = data.get('upload');

				if (! (upload instanceof File)) {
					throw new HTTPBadRequestError('Missing required upload.');
				} else {
					const hash = await crypto.subtle.digest('SHA-256', await upload.arrayBuffer())
						.then(buffer => new Uint8Array(buffer).toBase64({ alphabet: 'base64url' }));
					const uploads = getStore('uploads');
					const uploaded = await uploads.set(hash, upload, {
						metadata: {
							name: upload.name,
							type: upload.type,
							hash: hash,
							size: upload.size,
							created: new Date().toISOString(),
						}
					});

					if (uploaded.modified) {
						logger.info(`User ${result.sub} uploaded "${upload.name}" [${upload.type} - hash=${hash}].`);
						const location = new URL('https://krvbridge.org/api/blob');
						location.searchParams.set('id', upload.name);

						return new Response(null, {
							status: 201,
							headers: { Location: location.href },
						});
					}
				}
			}
		}
	},
	async delete(req, { geo, ip }) {
		const { searchParams } = new URL(req.url);

		if (! req.cookies.has('org-jwt')) {
			throw new HTTPUnauthorizedError('Missing required token.');
		} else if (! searchParams.has('id')) {
			throw new HTTPBadRequestError('Missing required id.');
		} else {
			const result = await verifyJWT(req.cookies.get('org-jwt'), await getPublicKey(), {
				entitlements: ['blob:delete'],
				claims: ['exp', 'sub'],
				roles: ['admin'],
				cdniip: ip,
				swname: req.headers.get('User-Agent'),
				geohash(hash) {
					return checkGeohash(hash, geo, { radius: 10_000 });
				}
			});

			if (result instanceof Error) {
				throw new HTTPForbiddenError('You do not have permission to access this data.', { cause: result });
			} else {
				const uploads = getStore('uploads');
				await uploads.delete(searchParams.get('id'));
				logger.info(`User ${result.sub} deleted "${searchParams.get('id')}".`);
				return new Response(null, { status: 204 });
			}
		}
	}
}, {
	logger: err => captureException(err),
	waitUntil: () => flush(2000),
});
