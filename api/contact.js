import { createHandler, HTTPBadGatewayError } from '@shgysk8zer0/lambda-http';
import { captureException, flush } from './_shared/sentry.js';
import { openSecretStoreFile } from '@aegisjsproject/secret-store';
import { getSecretKey } from '@shgysk8zer0/aes-gcm';

const REQUIRED = ['name', 'subject', 'body', 'consent-share'];

const ESCAPES = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	'\'': '&#39;',
	'\\': '\\\\',
	'`': '\\`',
	'*': '\\*',
	'_': '\\_',
	'{': '\\{',
	'}': '\\}',
	'[': '\\[',
	']': '\\]',
	'(': '\\(',
	')': '\\)',
	'#': '\\#',
	'+': '\\+',
	'-': '\\-',
	'.': '\\.',
	'!': '\\!',
	'~': '\\~',
	'|': '\\|',
};

export const escape = (strings, ...values) => String.raw(
	strings,
	...values.map((val) =>
		String(val ?? '').replace(
			/[&<>"'\\`*_{}[\]()#+\-.!~|]/g,
			(ch) => ESCAPES[ch]
		)
	)
);


/**
 *
 * @param {FormData} formData
 * @returns {string}
 */
function formatContactText(formData) {
	const name = formData.get('name')?.toString().trim() ?? '';
	const subject = formData.get('subject')?.toString().trim() ?? '';
	const email = formData.get('email')?.toString().trim();
	const phone = formData.get('telephone')?.toString().trim();
	const message = formData.get('body')?.toString().trim() ?? '';

	const text = [
		escape`*${subject}*`,
		escape`*From:* ${name}`,
		email.length > 4 ? escape`*Email:* ${email}` : null,
		phone.length > 7 ? escape`*Phone:* ${phone}` : null,
		'',
		escape`${message}`,
	]
		.filter((line) => line !== null)
		.join('\n');

	return JSON.stringify({ text });
}

export default createHandler({
	async post(req) {
		const data = await req.formData();
		const [secrets] = await openSecretStoreFile(await getSecretKey(), '_data/secrets.json');

		if (! REQUIRED.every(field => data.has(field))) {
			throw new TypeError('Missing required fields.', { details: REQUIRED });
		} else {
			const resp = await fetch(await secrets.GOOGLE_SPACE_WEBHOOK, {
				headers: { 'Content-Type': 'application/json' },
				body: formatContactText(data),
				method: 'POST',
			});

			if (resp.ok) {
				return new Response(null, { status: 204 });
			} else {
				throw new HTTPBadGatewayError('Error sending message', { details: { respStatus: resp.status }});
			}
		}
	}
}, {
	logger: err => captureException(err),
	waitUntil: () => flush(2000),
});
