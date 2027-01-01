import type { IDataObject, IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { BASE_URL, genMagicPublicRequest, genMagicRequest } from './transport';

const CAMPAIGN = 'utm_source=n8n&utm_medium=node&utm_campaign=video-rows';
export const KEY_LINK = `${BASE_URL}/get-api-key?${CAMPAIGN}`;
const credit = `${BASE_URL}/app?topup=open&${CAMPAIGN}`;

// A like-for-like comparison, not a changing recommendation. All three offer
// 4, 6 and 8 seconds, both orientations, optional sound and an opening photo.
export const PICKS = [
	{ name: 'Veo 3.1 Lite', value: 'google/veo-3.1-lite' },
	{ name: 'Seedance 2.0 Mini', value: 'bytedance/seedance-2.0-mini' },
	{ name: 'Wan 3.0', value: 'alibaba/wan-3.0' },
];

function readRows(this: IExecuteFunctions, input: INodeExecutionData[]) {
	const field = (name: string, fallback = '') =>
		String(this.getNodeParameter(name, 0, fallback)).trim();
	const prompt = field('rowPrompt', 'prompt');
	const image = field('rowImage');
	const id = field('rowId');
	const ids = new Set<string>();
	if (input.length > 100) {
		throw new NodeOperationError(this.getNode(), 'Split the input into groups of at most 100 rows');
	}
	return input.map(({ json }, itemIndex) => {
		const bad = (message: string) =>
			new NodeOperationError(this.getNode(), `Row ${itemIndex + 1}: ${message}`, { itemIndex });
		const words = json[prompt];
		if (!prompt || typeof words !== 'string' || !words.trim() || words.trim().length > 32000) {
			throw bad('The prompt column must contain 1 to 32000 characters');
		}
		const raw = id ? json[id] : itemIndex + 1;
		const custom_id = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
		if (!custom_id || custom_id.length > 200 || ids.has(custom_id)) {
			throw bad('The ID must be unique and contain 1 to 200 characters');
		}
		ids.add(custom_id);
		const photo = image ? json[image] : null;
		if (image) {
			if (typeof photo !== 'string' || !/^https:\/\/[^\s/]+/i.test(photo.trim())) {
				throw bad('The opening image must be a public HTTPS address');
			}
			try {
				const url = new URL(photo.trim());
				if (url.username || url.password) throw new Error();
			} catch {
				throw bad('Use an HTTPS address without embedded credentials');
			}
		}
		return {
			custom_id,
			prompt: words.trim(),
			...(typeof photo === 'string' ? { image: photo.trim() } : {}),
		};
	});
}

const dollars = (cents: number) => +(cents / 100).toFixed(6);
const usd = (n: number) =>
	'$' +
	n
		.toFixed(4)
		.replace(/(\.\d\d)0{2}$/, '$1')
		.replace(/(\.\d{3})0$/, '$1');

export async function videoRows(
	this: IExecuteFunctions,
	input: INodeExecutionData[],
	action: 'compareVideoRows' | 'makeVideoRows',
): Promise<IDataObject> {
	const bad = (message: string) => new NodeOperationError(this.getNode(), message);
	const rows = readRows.call(this, input);
	const compare = action === 'compareVideoRows';
	const duration = Number(this.getNodeParameter('rowSeconds', 0, 6));
	const aspect_ratio = String(this.getNodeParameter('rowAspect', 0, '9:16'));
	const generate_audio = this.getNodeParameter('rowSound', 0, false);
	const extras = compare ? Number(this.getNodeParameter('rowRetakes', 0, 0)) : 0;
	if (
		![4, 6, 8].includes(duration) ||
		!['9:16', '16:9'].includes(aspect_ratio) ||
		typeof generate_audio !== 'boolean' ||
		!Number.isInteger(extras) ||
		extras < 0 ||
		extras > 100
	) {
		throw bad('Check the shape, clip length, sound and extra takes');
	}
	const settings = { duration, resolution: '720p', aspect_ratio, generate_audio };
	const scope = compare ? 'all' : String(this.getNodeParameter('rowScope', 0, 'first'));
	if (!['first', 'rest', 'all'].includes(scope)) throw bad('Choose which rows to make');
	const items = scope === 'all' ? rows : scope === 'first' ? rows.slice(0, 1) : rows.slice(1);
	if (!items.length) throw bad('There are no rows after the first');
	const count = items.length;
	const frames = items[0].image ? 1 : 0;
	const models = compare
		? PICKS
		: PICKS.filter((m) => m.value === this.getNodeParameter('rowModel', 0, PICKS[0].value));
	if (!models.length) throw bad('Choose a listed model');
	const request = compare ? genMagicPublicRequest : genMagicRequest;

	// Public comparison has no credential, prompt, identifier or photo URL.
	// An account quote uses the same dimensions, even above the free batch limit.
	const quotes: IDataObject[] = [];
	for (const { name, value: model } of models) {
		const { body } = await request.call(this, 'POST', '/api/v1/estimate', {
			body: { model, count, duration, resolution: settings.resolution, generate_audio, frames },
			videoRows: true,
			timeout: 30000,
		});
		const q = body as IDataObject;
		const basis = q?.basis as IDataObject | undefined;
		if (
			q?.model !== model ||
			q.category !== 'video' ||
			q.currency !== 'usd' ||
			q.count !== count ||
			basis?.duration_seconds !== duration ||
			basis.resolution !== settings.resolution ||
			basis.generate_audio !== generate_audio ||
			Number(basis.frames ?? 0) !== frames ||
			typeof q.total_cents !== 'number' ||
			!Number.isFinite(q.total_cents) ||
			q.total_cents <= 0 ||
			typeof q.per_call_cents !== 'number' ||
			!Number.isFinite(q.per_call_cents) ||
			q.per_call_cents <= 0
		) {
			if (compare) continue;
			throw bad(`Could not confirm the requested settings and price for ${name}. Nothing started.`);
		}
		const one = dollars(q.per_call_cents);
		const total = dollars(q.total_cents);
		const padded = dollars(q.total_cents + q.per_call_cents * extras);
		const times = q.render_time as IDataObject | undefined;
		const summary =
			`${name} · ${usd(one)} first · ${usd(total)} for ${count}` +
			(extras ? ` · ${usd(padded)} with ${extras} extra` : '');
		if (compare) {
			quotes.push({
				summary,
				model,
				first_usd: one,
				total_usd: total,
				remaining_usd: dollars(q.total_cents - q.per_call_cents),
				...(extras ? { including_extra_takes_usd: padded } : {}),
				...(times
					? {
							median_seconds_per_clip: times.typical_seconds,
							p90_seconds_per_clip: times.slow_seconds,
						}
					: {}),
				get_key: `${KEY_LINK}&model=${encodeURIComponent(model)}`,
			});
			continue;
		}

		// Never copy signed payment links or key details into a workflow's output.
		const budget = q.api_key_budget as IDataObject | undefined;
		const funding = q.funding as IDataObject | undefined;
		const pack = funding?.recommended_pack as IDataObject | undefined;
		const start = this.getNodeParameter('rowStart', 0, false) === true;
		const maximum = start ? Number(this.getNodeParameter('rowMaximum', 0, 0)) : 0;
		const order = start ? String(this.getNodeParameter('rowOrder', 0, '')).trim() : '';
		if (
			start &&
			(!Number.isSafeInteger(maximum) || maximum <= 0 || !/^[a-zA-Z0-9._-]{1,160}$/.test(order))
		) {
			throw bad(
				'Set a positive whole-cent maximum and a unique order ID using letters, numbers, dots, underscores or hyphens',
			);
		}
		if (start && q.total_cents > maximum)
			throw bad(`${summary}. Above the ${maximum} cent limit. Nothing started.`);
		const report = {
			summary,
			model,
			...settings,
			selected: scope,
			items: count,
			estimated_usd: total,
			minimum_cap_cents: Math.ceil(q.total_cents),
			balance_usd: q.balance_usd ?? null,
			covered: q.covered ?? null,
			started: false,
			...(budget ? { within_key_limit: budget.within_key_limit } : {}),
		};
		if (budget && budget.within_key_limit !== true) {
			return {
				...report,
				next: 'Check the API key spending limit or paused status in GenMagic settings.',
			};
		}
		if (q.covered !== true) {
			return {
				...report,
				...(q.covered === false
					? {
							shortfall_usd: funding?.shortfall_usd,
							top_up_usd: pack?.amount_usd,
							add_credit: credit,
						}
					: {}),
				next:
					q.covered === false
						? `Choose the ${typeof pack?.amount_usd === 'number' ? usd(pack.amount_usd) + ' ' : ''}one-time pack on this key’s account and check again.`
						: 'Balance unavailable. Check again before starting.',
			};
		}
		const batch = { type: 'video', model, ...settings, items };
		const checked = await genMagicRequest.call(this, 'POST', '/api/v1/batches', {
			body: { ...batch, estimate_only: true },
			videoRows: true,
			timeout: 60000,
		});
		const exact = checked.body as IDataObject;
		const key = exact?.api_key_budget as IDataObject | undefined;
		if (
			exact?.object !== 'batch.estimate' ||
			exact.model !== model ||
			exact.items !== count ||
			exact.aspect_ratio !== aspect_ratio ||
			exact.duration !== duration ||
			exact.resolution !== settings.resolution ||
			exact.generate_audio !== generate_audio ||
			typeof exact.estimated_total_cents !== 'number' ||
			!Number.isFinite(exact.estimated_total_cents) ||
			exact.estimated_total_cents <= 0 ||
			Math.abs(exact.estimated_total_cents - q.total_cents) > 0.0101
		) {
			throw bad('The batch settings or price changed. Check again. Nothing started.');
		}
		if (exact.covered !== true || (key && key.within_key_limit !== true)) {
			return {
				...report,
				covered: exact.covered ?? null,
				within_key_limit: key?.within_key_limit,
				next: 'Check available credit and the key limit. Another job may have reserved credit.',
			};
		}
		if (!start)
			return {
				...report,
				next: `To order, set a maximum of at least ${Math.ceil(q.total_cents)} cents and a unique order ID under Start Rendering.`,
			};
		if (exact.estimated_total_cents > maximum)
			throw bad('The batch exceeds your maximum. Nothing started.');
		const opened = await genMagicRequest.call(this, 'POST', '/api/v1/batches', {
			body: { ...batch, max_total_cents: maximum },
			videoRows: true,
			timeout: 60000,
			idempotencyKey: `rows-${scope}-${order}`,
		});
		return {
			...(opened.body as IDataObject),
			next: 'Use Batch > Get with this id to check progress and collect the results.',
			selected: scope,
			started: true,
			estimated_usd: total,
		};
	}
	if (!quotes.length) throw bad('No matching video quotes. Check settings and try again.');
	return {
		comparison: quotes.map((q) => q.summary).join('\n'),
		rows: count,
		output_seconds: count * duration,
		...settings,
		opening_photos: frames === 1,
		extra_takes_budgeted: extras,
		started: false,
		quotes,
		next: 'Keep these inputs and switch to Make Videos From Rows. Check First Row Only before rendering. Then select Remaining Rows to skip it.',
		batch_limit:
			'12 rows before purchase. Up to 100 after adding credit once (from $5) or with a plan.',
	};
}
