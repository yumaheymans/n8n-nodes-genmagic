/**
 * The one way this node talks to GenMagic's public REST API (https://genmagic.co/openapi.json).
 *
 * Every call authenticates with the user's GenMagic credential (a Bearer API key), except the
 * read of the public catalog and anonymous price checks (genMagicPublicRequest). Every call names
 * this integration in the X-GenMagic-Client header so the key owner's usage through n8n
 * can be told apart from their other API use, and turns GenMagic's OpenAI-style error
 * body ({ error: { message, code } }) into one clear NodeApiError. Generations report
 * what they cost and what is left in the X-Cost-Cents and X-Credits-Remaining headers.
 */
import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IN8nHttpFullResponse,
	INode,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, sleep } from 'n8n-workflow';

export const BASE_URL = 'https://genmagic.co';

/** This package's version, sent as X-GenMagic-Client. The tests fail when it differs from package.json. */
export const PACKAGE_VERSION = '0.6.0';

const UTM = 'utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms';
const KEYS_URL = `${BASE_URL}/get-api-key?${UTM}`;
export const PRICING_URL = `${BASE_URL}/pricing?${UTM}`;
export const SETTINGS_URL = `${BASE_URL}/app/settings?${UTM}`;
const VERIFY_URL = `${BASE_URL}/verify-email`;

/**
 * Hosts GenMagic serves generated files from. Files are downloaded only from these. Since 2026-11-11 new files come
 * from GenMagic's own media store (its Vercel Blob store, MEDIA_STORE_BASE in the app's lib/media-store.ts); older
 * files stay on the Supabase bucket.
 */
const MEDIA_HOSTS = [
	'genmagic.co',
	'axrsv1b9sa2ny4qv.public.blob.vercel-storage.com',
	'tlwdqzfibvgektzgdfqa.supabase.co',
];

type Context = IExecuteFunctions | ILoadOptionsFunctions;

export interface GenMagicResponse {
	body: unknown;
	headers: IDataObject;
}

export interface RequestOptions {
	body?: IDataObject;
	/** Separate spreadsheet quotes and submissions from regular n8n calls. */
	videoRows?: boolean;
	qs?: IDataObject;
	/** The response is a file (speech, music) rather than JSON. */
	expectFile?: boolean;
	/** Milliseconds. Generations can take a while, so the default is generous. */
	timeout?: number;
	itemIndex?: number;
	/** Stable Idempotency-Key sent on billable POSTs so transient transport retries never double-charge. */
	idempotencyKey?: string;
	/** Max automatic retries on transient transport failures when idempotencyKey is set (default 2). */
	maxRetries?: number;
}

/** An authenticated call with the user's GenMagic credential. */
export async function genMagicRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	options: RequestOptions = {},
): Promise<GenMagicResponse> {
	return await send.call(this, true, method, path, options);
}

/**
 * A call that needs no key: GenMagic serves its model catalog publicly (GET /api/v1/models).
 * The model dropdowns use it because n8n loads a newly added node's options BEFORE it attaches
 * the saved credential (and skips the reload while that first request runs), so a catalog
 * that depended on the credential would show "Error fetching options" on every new node.
 */
export async function genMagicPublicRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	options: RequestOptions = {},
): Promise<GenMagicResponse> {
	return await send.call(this, false, method, path, options);
}

function retryWaitMs(headers: IDataObject | undefined, attempt: number): number {
	const raw = headers ? header(headers, 'retry-after') : undefined;
	const sec = raw ? Number(raw) : NaN;
	if (Number.isFinite(sec) && sec > 0 && sec <= 30) return Math.round(sec * 1000);
	return Math.min(4_000, 500 * 2 ** attempt);
}

async function send(
	this: Context,
	authenticate: boolean,
	method: IHttpRequestMethods,
	path: string,
	{
		body,
		qs,
		expectFile = false,
		timeout = 180_000,
		itemIndex,
		idempotencyKey,
		videoRows = false,
		maxRetries = 2,
	}: RequestOptions,
): Promise<GenMagicResponse> {
	const key = typeof idempotencyKey === 'string' && idempotencyKey.trim() ? idempotencyKey.trim().slice(0, 255) : undefined;
	const headers: IDataObject = {
		Accept: expectFile ? 'audio/*, application/json' : 'application/json',
		'X-GenMagic-Client': `n8n-node/${PACKAGE_VERSION}${videoRows ? '.rows' : ''}`,
		...(key ? { 'Idempotency-Key': key } : {}),
	};
	const options: IHttpRequestOptions = {
		method,
		url: `${BASE_URL}${path}`,
		headers,
		qs,
		body,
		encoding: expectFile ? 'arraybuffer' : 'json',
		returnFullResponse: true,
		// Read GenMagic's own error body instead of n8n's generic HTTP error.
		ignoreHttpStatusErrors: true,
		timeout,
	};
	const retries = authenticate && key ? Math.max(0, maxRetries) : 0;

	for (let attempt = 0; ; attempt++) {
		let response: IN8nHttpFullResponse;
		try {
			response = (
				authenticate
					? await this.helpers.httpRequestWithAuthentication.call(this, 'genMagicApi', options)
					: await this.helpers.httpRequest(options)
			) as IN8nHttpFullResponse;
		} catch (err) {
			if (attempt < retries) {
				await sleep(retryWaitMs(undefined, attempt));
				continue;
			}
			throw new NodeApiError(this.getNode(), err as JsonObject, { itemIndex });
		}

		if (response.statusCode < 400) {
			return { body: response.body, headers: response.headers ?? {} };
		}

		const { code } = errorBody(response.body);
		const retryable =
			(response.statusCode === 409 && code === 'idempotency_in_flight') ||
			response.statusCode === 502 ||
			response.statusCode === 503 ||
			response.statusCode === 504;
		if (retryable && attempt < retries) {
			await sleep(retryWaitMs(response.headers, attempt));
			continue;
		}
		throw apiError(this.getNode(), response.statusCode, response.body, itemIndex);
	}
}

/** GenMagic's error envelope, from a parsed JSON body or the raw bytes of a file request. `payUrl`: on a refusal for
 *  credit, the link that pays for the plan GenMagic offers this workflow (a secure checkout for the account, with no
 *  sign-in when the account never paid). */
function errorBody(body: unknown): { code: string; message: string; payUrl?: string } {
	let data: unknown = body;
	if (Buffer.isBuffer(data) || data instanceof ArrayBuffer) {
		const text = Buffer.from(data as Buffer).toString('utf8');
		try {
			data = JSON.parse(text);
		} catch {
			return { code: '', message: text.slice(0, 300) };
		}
	} else if (typeof data === 'string') {
		const text = data;
		try {
			data = JSON.parse(text);
		} catch {
			return { code: '', message: text.slice(0, 300) };
		}
	}
	const error = (data as { error?: unknown } | null)?.error;
	if (error && typeof error === 'object') {
		const { code, message, pay_url: payUrl } = error as { code?: unknown; message?: unknown; pay_url?: unknown };
		return {
			code: typeof code === 'string' ? code : '',
			message: typeof message === 'string' ? message : '',
			...(typeof payUrl === 'string' && isGenMagicUrl(payUrl) ? { payUrl } : {}),
		};
	}
	return { code: '', message: '' };
}

export function apiError(
	node: INode,
	status: number,
	body: unknown,
	itemIndex?: number,
): NodeApiError {
	const { code, message: detail, payUrl } = errorBody(body);
	const said = detail || `HTTP ${status}`;
	let message = `GenMagic error: ${said}`;
	let description = code ? `GenMagic error code: ${code}` : undefined;

	if (status === 401) {
		message = 'GenMagic rejected the API key';
		description = `${said}. Check the key in your GenMagic credential, or create a new one at ${KEYS_URL}`;
	} else if (code === 'email_verification_required') {
		message = 'Verify the email address of your GenMagic account first';
		description = `${said}. Open ${VERIFY_URL}, then run the node again.`;
	} else if (status === 402) {
		message = 'Your GenMagic balance is too low for this generation';
		// n8n shows a description as HTML, so the way to pay is a link the builder can click, right where the run stopped. It
		// draws a link in the colour of the words around it, without a line under it, so this one is marked and bold.
		description = payUrl
			? linked(said, payUrl, 'Open the secure checkout')
			: `${linked(said)} Add credits at ${anchor(PRICING_URL, 'genmagic.co/pricing')}.`;
	} else if (status === 429) {
		message = 'GenMagic rate limit reached';
		description = `${said}. Wait a moment, then run the node again.`;
	} else if (status >= 500) {
		message = 'GenMagic could not complete the request';
		description = `${said}. Nothing is billed for a failed generation. Try again shortly.`;
	}

	return new NodeApiError(node, { code: code || String(status), message: said } as JsonObject, {
		message,
		description,
		httpCode: String(status),
		itemIndex,
	});
}

/** True for an https address on GenMagic's own site: the only links this node puts in front of a builder. */
function isGenMagicUrl(url: string): boolean {
	try {
		const u = new URL(url);
		return u.protocol === 'https:' && (u.hostname === 'genmagic.co' || u.hostname.endsWith('.genmagic.co'));
	} catch {
		return false;
	}
}

function escapeHtml(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** A link n8n renders in an error description or a hint (both are shown as sanitized HTML). `marked`: bold on a marked
 *  ground, the only styling n8n keeps, for the one link a stopped run needs. */
export function anchor(url: string, label: string, marked = false): string {
	const words = marked ? `<mark><b>${escapeHtml(label)}</b></mark>` : escapeHtml(label);
	return `<a href="${escapeHtml(url)}" target="_blank">${words}</a>`;
}

/**
 * GenMagic's own words as HTML for n8n: escaped, with each GenMagic address made a link. The pay link (`payUrl`) gets
 * `payLabel` instead of its long signed address, so the sentence reads "... no sign-in: Open the secure checkout".
 */
export function linked(text: string, payUrl?: string, payLabel?: string): string {
	return text
		.split(/(https:\/\/[^\s)]+)/)
		.map((part, index) => {
			if (index % 2 === 0) return escapeHtml(part);
			const url = part.replace(/[.,;]+$/, '');
			const tail = part.slice(url.length);
			if (!isGenMagicUrl(url)) return escapeHtml(part);
			if (payUrl && url === payUrl && payLabel) return anchor(url, payLabel, true) + escapeHtml(tail);
			return anchor(url, url.replace(/^https:\/\//, '').replace(/\?.*$/, '')) + escapeHtml(tail);
		})
		.join('');
}

/** What a call cost and what is left, in US dollars, from GenMagic's metering headers. */
export function metering(headers: IDataObject): IDataObject {
	const usd = (name: string): number | undefined => {
		const raw = headers[name] ?? headers[name.toLowerCase()];
		const cents = typeof raw === 'string' || typeof raw === 'number' ? Number(raw) : NaN;
		return Number.isFinite(cents) ? Math.round(cents * 10_000) / 1_000_000 : undefined;
	};
	const out: IDataObject = {};
	const cost = usd('X-Cost-Cents');
	const balance = usd('X-Credits-Remaining');
	if (cost !== undefined) out.cost_usd = cost;
	if (balance !== undefined) out.balance_usd = balance;
	if (header(headers, 'x-idempotency-replayed') === 'true') out.replayed = true;
	return out;
}

export function header(headers: IDataObject, name: string): string | undefined {
	const value = headers[name] ?? headers[name.toLowerCase()];
	return typeof value === 'string' && value ? value : undefined;
}

export function mimeType(contentType: string | undefined, fallback: string): string {
	const mime = (contentType ?? '').split(';')[0].trim().toLowerCase();
	return mime || fallback;
}

const EXTENSIONS: Record<string, string> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/webp': 'webp',
	'image/gif': 'gif',
	'image/svg+xml': 'svg',
	'audio/mpeg': 'mp3',
	'audio/mp3': 'mp3',
	'audio/wav': 'wav',
	'audio/x-wav': 'wav',
	'audio/ogg': 'ogg',
	'audio/aac': 'aac',
	'audio/flac': 'flac',
	'video/mp4': 'mp4',
	'video/webm': 'webm',
	'video/quicktime': 'mov',
};

export function fileName(stem: string, mime: string): string {
	return `${stem}.${EXTENSIONS[mime] ?? 'bin'}`;
}

export interface DownloadedFile {
	data: Buffer;
	mimeType: string;
}

/**
 * The bytes of a generated file, or the reason they could not be fetched.
 *
 * A data URL is decoded in place. An https URL is downloaded only from GenMagic's own
 * media hosts, never from an arbitrary address a response might carry.
 */
export async function downloadFile(
	this: IExecuteFunctions,
	url: string,
): Promise<DownloadedFile | { error: string }> {
	if (url.startsWith('data:')) {
		const match = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(url);
		if (!match || !match[2]) return { error: 'the file is not a base64 data URL' };
		return {
			data: Buffer.from(match[3], 'base64'),
			mimeType: match[1] || 'application/octet-stream',
		};
	}

	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return { error: 'the file URL is not valid' };
	}
	if (parsed.protocol !== 'https:' || !MEDIA_HOSTS.includes(parsed.hostname)) {
		return { error: `files are only downloaded from GenMagic's own hosts, not ${parsed.hostname}` };
	}

	const response = (await this.helpers.httpRequest({
		method: 'GET',
		url,
		encoding: 'arraybuffer',
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		timeout: 300_000,
	})) as IN8nHttpFullResponse;
	if (response.statusCode !== 200) {
		return { error: `downloading the file returned HTTP ${response.statusCode}` };
	}
	return {
		data: Buffer.from(response.body as Buffer),
		mimeType: mimeType(header(response.headers ?? {}, 'content-type'), 'application/octet-stream'),
	};
}
