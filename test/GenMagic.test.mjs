// Offline tests for the GenMagic node: a fake n8n execution context records every request
// the node makes and answers it like the GenMagic API would, so no credits are spent.
// Run with `npm test` (it builds first and tests the compiled dist/ that n8n loads).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { GenMagic } = require('../dist/nodes/GenMagic/GenMagic.node.js');
const { NodeApiError, NodeOperationError } = require('n8n-workflow');
const { version: PACKAGE_JSON_VERSION } = require('../package.json');

const MEDIA = 'https://tlwdqzfibvgektzgdfqa.supabase.co/storage/v1/object/public/generations/a.png';

/**
 * A fake IExecuteFunctions. `api` answers authenticated GenMagic calls, `publicApi` answers calls
 * made without the credential (the public model catalog), `media` answers downloads.
 */
function context({ params, api = [], publicApi = [], media = {}, continueOnFail = false, binary = {}, typeVersion = 1, credential = true }) {
	const calls = [];
	const publicCalls = [];
	const downloads = [];
	const queue = [...api];
	const publicQueue = [...publicApi];
	const ctx = {
		getInputData: () => [{ json: {}, binary }],
		getNode: () => ({ id: '1', name: 'GenMagic', type: 'n8n-nodes-genmagic.genMagic', typeVersion, position: [0, 0], parameters: {} }),
		getNodeParameter: (name, _i, fallback) => (name in params ? params[name] : fallback),
		async getCredentials(type) {
			assert.equal(type, 'genMagicApi');
			if (!credential) throw new Error('Node does not have any credentials set');
			return { apiKey: 'gm_live_test' };
		},
		continueOnFail: () => continueOnFail,
		helpers: {
			async httpRequestWithAuthentication(credentialType, options) {
				assert.equal(credentialType, 'genMagicApi');
				calls.push(options);
				const next = queue.shift();
				assert.ok(next, `unexpected request ${options.method} ${options.url}`);
				return { statusCode: 200, headers: {}, ...next };
			},
			async httpRequest(options) {
				if (options.url.startsWith('https://genmagic.co/api/')) {
					publicCalls.push(options);
					const next = publicQueue.shift();
					assert.ok(next, `unexpected keyless request ${options.method} ${options.url}`);
					return { statusCode: 200, headers: {}, ...next };
				}
				downloads.push(options.url);
				const file = media[options.url];
				return file
					? { statusCode: 200, headers: { 'content-type': file.type }, body: Buffer.from(file.data) }
					: { statusCode: 404, headers: {}, body: Buffer.from('') };
			},
			async prepareBinaryData(data, fileName, mimeType) {
				return { data: Buffer.from(data).toString('base64'), fileName, mimeType, fileSize: String(data.length) };
			},
			assertBinaryData(_i, field) {
				const b = binary[field];
				if (!b) throw new Error(`no binary field ${field}`);
				return b;
			},
			async getBinaryDataBuffer(_i, field) {
				return Buffer.from(binary[field].data, 'base64');
			},
		},
	};
	return { ctx, calls, publicCalls, downloads };
}

async function run(ctx) {
	const [items] = await new GenMagic().execute.call(ctx);
	return items;
}

test('image: sends the prompt and options, returns the URL, cost and the file as binary', async () => {
	const { ctx, calls } = context({
		params: {
			resource: 'image',
			operation: 'generate',
			prompt: 'a red fox',
			model: 'auto',
			options: { size: '1792x1024', type: 'logo' },
			downloadFile: true,
			binaryPropertyName: 'picture',
		},
		api: [{ body: { created: 1, data: [{ url: MEDIA }] }, headers: { 'x-cost-cents': '0.216', 'x-credits-remaining': '14.5' } }],
		media: { [MEDIA]: { type: 'image/png', data: 'PNGDATA' } },
	});
	const items = await run(ctx);
	assert.equal(calls[0].method, 'POST');
	assert.equal(calls[0].url, 'https://genmagic.co/api/v1/images/generations');
	assert.deepEqual(calls[0].body, { prompt: 'a red fox', size: '1792x1024', type: 'logo' });
	assert.equal(calls[0].headers['X-GenMagic-Client'], `n8n-node/${PACKAGE_JSON_VERSION}`);
	assert.equal(items.length, 1);
	assert.deepEqual(items[0].json, { url: MEDIA, model: 'auto', index: 0, cost_usd: 0.00216, balance_usd: 0.145 });
	assert.equal(items[0].binary.picture.mimeType, 'image/png');
	assert.equal(items[0].binary.picture.fileName, 'genmagic-image-1.png');
	assert.deepEqual(items[0].pairedItem, { item: 0 });
});

test('image: several images become several items, a base64 image is decoded in place', async () => {
	const { ctx, calls, downloads } = context({
		params: { resource: 'image', operation: 'generate', prompt: 'x', model: 'recraft/recraft-v4.1-flash', options: { n: 2 } },
		api: [{ body: { data: [{ b64_json: Buffer.from('ONE').toString('base64') }, { url: MEDIA }] } }],
		media: { [MEDIA]: { type: 'image/webp', data: 'TWO' } },
	});
	const items = await run(ctx);
	assert.deepEqual(calls[0].body, { prompt: 'x', model: 'recraft/recraft-v4.1-flash', n: 2 });
	assert.equal(items.length, 2);
	assert.equal(items[0].json.url, null);
	assert.equal(Buffer.from(items[0].binary.data.data, 'base64').toString(), 'ONE');
	assert.equal(items[1].binary.data.fileName, 'genmagic-image-2.webp');
	assert.deepEqual(downloads, [MEDIA]);
});

test('image: a reference image from a binary field is sent inline as a data URL', async () => {
	const { ctx, calls } = context({
		params: { resource: 'image', operation: 'generate', prompt: 'make it blue', options: { referenceImageField: 'data' }, downloadFile: false },
		binary: { data: { mimeType: 'image/jpeg', data: Buffer.from('JPEG').toString('base64') } },
		api: [{ body: { data: [{ url: MEDIA }] } }],
	});
	const items = await run(ctx);
	assert.equal(calls[0].body.image, `data:image/jpeg;base64,${Buffer.from('JPEG').toString('base64')}`);
	assert.equal(items[0].binary, undefined);
});

test('image: several references (fields, then URLs) are sent in order as an image list', async () => {
	const jpeg = Buffer.from('JPEG').toString('base64');
	const { ctx, calls } = context({
		params: {
			resource: 'image',
			operation: 'generate',
			prompt: 'the hero and the sidekick in the blueprint layout',
			options: { referenceImageField: 'blueprint, hero', referenceImageUrl: 'https://example.com/sidekick.png' },
			downloadFile: false,
		},
		binary: { blueprint: { mimeType: 'image/png', data: jpeg }, hero: { mimeType: 'image/jpeg', data: jpeg } },
		api: [{ body: { data: [{ url: MEDIA }] } }],
	});
	await run(ctx);
	assert.deepEqual(calls[0].body.image, [
		`data:image/png;base64,${jpeg}`,
		`data:image/jpeg;base64,${jpeg}`,
		'https://example.com/sidekick.png',
	]);
});

test('image: a file on another host is never downloaded; the URL is returned with the reason', async () => {
	const elsewhere = 'https://cdn.example.com/a.png';
	const { ctx, downloads } = context({
		params: { resource: 'image', operation: 'generate', prompt: 'x' },
		api: [{ body: { data: [{ url: elsewhere }] } }],
	});
	const items = await run(ctx);
	assert.deepEqual(downloads, []);
	assert.equal(items[0].json.url, elsewhere);
	assert.match(items[0].json.file_error, /only downloaded from GenMagic's own hosts/);
	assert.equal(items[0].binary, undefined);
});

test('video: waits for the render, then returns the clip, its cost and the file', async () => {
	const clip = 'https://genmagic.co/media/clip.mp4';
	const { ctx, calls } = context({
		params: {
			resource: 'video',
			operation: 'generate',
			prompt: 'waves at dusk',
			model: 'bytedance/seedance-1-5-pro',
			options: { aspect_ratio: '9:16', duration: 4, resolution: '480p', generate_audio: false },
			waitForCompletion: true,
			maxWaitTime: 60,
		},
		api: [
			{ statusCode: 202, body: { id: 'job_1', status: 'queued', model: 'bytedance/seedance-1-5-pro' } },
			{ body: { id: 'job_1', status: 'completed', model: 'bytedance/seedance-1-5-pro', url: clip, cost_cents: 9.224 }, headers: { 'x-cost-cents': '9.224', 'x-credits-remaining': '5.7' } },
		],
		media: { [clip]: { type: 'video/mp4', data: 'MP4' } },
	});
	const items = await run(ctx);
	assert.deepEqual(calls[0].body, { prompt: 'waves at dusk', model: 'bytedance/seedance-1-5-pro', aspect_ratio: '9:16', duration: 4, resolution: '480p', generate_audio: false });
	assert.equal(calls[1].method, 'GET');
	assert.equal(calls[1].url, 'https://genmagic.co/api/v1/videos/job_1');
	assert.deepEqual(items[0].json, { id: 'job_1', status: 'completed', model: 'bytedance/seedance-1-5-pro', url: clip, cost_usd: 0.09224, balance_usd: 0.057 });
	assert.equal(items[0].binary.data.fileName, 'genmagic-video-job_1.mp4');
});

test('video: without waiting it returns the job ID at once', async () => {
	const { ctx, calls } = context({
		params: { resource: 'video', operation: 'generate', prompt: 'x', waitForCompletion: false },
		api: [{ statusCode: 202, body: { id: 'job_2', status: 'queued', model: 'google/veo-3.1-lite' } }],
	});
	const items = await run(ctx);
	assert.equal(calls.length, 1);
	assert.deepEqual(items[0].json, { id: 'job_2', status: 'queued', model: 'google/veo-3.1-lite' });
});

test('video: a failed render is an error that says nothing was billed', async () => {
	const { ctx } = context({
		params: { resource: 'video', operation: 'generate', prompt: 'x', maxWaitTime: 60 },
		api: [{ body: { id: 'job_3', status: 'queued' } }, { body: { id: 'job_3', status: 'failed', error: 'Content policy' } }],
	});
	await assert.rejects(run(ctx), (error) => {
		assert.ok(error instanceof NodeOperationError);
		assert.equal(error.message, 'The video could not be generated');
		assert.match(error.description, /Content policy\. Nothing was billed/);
		return true;
	});
});

test('video: a clip still rendering at the time limit comes back as its job ID', async () => {
	const { ctx } = context({
		params: { resource: 'video', operation: 'generate', prompt: 'x', maxWaitTime: 10 },
		api: [
			{ body: { id: 'job_4', status: 'queued', model: 'm' } },
			{ body: { id: 'job_4', status: 'processing', model: 'm' } },
			{ body: { id: 'job_4', status: 'processing', model: 'm' } },
		],
	});
	const items = await run(ctx);
	assert.equal(items[0].json.id, 'job_4');
	assert.equal(items[0].json.status, 'processing');
	assert.match(items[0].json.message, /Still rendering after 10 seconds.*Video > Get/);
});

test('video get: returns a pending job as is', async () => {
	const { ctx, calls } = context({
		params: { resource: 'video', operation: 'get', videoId: 'job 5' },
		api: [{ body: { id: 'job 5', object: 'video.generation', status: 'processing', model: 'm' } }],
	});
	const items = await run(ctx);
	assert.equal(calls[0].url, 'https://genmagic.co/api/v1/videos/job%205');
	assert.equal(items[0].json.status, 'processing');
});

test('speech: returns the audio file, its hosted URL and the cost', async () => {
	const { ctx, calls } = context({
		params: { resource: 'audio', operation: 'generateSpeech', input: 'Hello there', model: 'openai/gpt-audio-mini', options: { voice: 'alloy' }, binaryPropertyName: 'audio' },
		api: [{ body: Buffer.from('MP3BYTES'), headers: { 'content-type': 'audio/mpeg', 'x-media-url': 'https://genmagic.co/m/s.mp3', 'x-cost-cents': '0.01' } }],
	});
	const items = await run(ctx);
	assert.equal(calls[0].url, 'https://genmagic.co/api/v1/audio/speech');
	assert.equal(calls[0].encoding, 'arraybuffer');
	assert.deepEqual(calls[0].body, { input: 'Hello there', voice: 'alloy', model: 'openai/gpt-audio-mini' });
	assert.deepEqual(items[0].json, { url: 'https://genmagic.co/m/s.mp3', model: 'openai/gpt-audio-mini', cost_usd: 0.0001 });
	assert.equal(items[0].binary.audio.fileName, 'genmagic-speech.mp3');
});

test('music: posts the prompt to the music endpoint', async () => {
	const { ctx, calls } = context({
		params: { resource: 'audio', operation: 'generateMusic', prompt: 'lo-fi piano' },
		api: [{ body: Buffer.from('MP3'), headers: { 'content-type': 'audio/mpeg' } }],
	});
	const items = await run(ctx);
	assert.equal(calls[0].url, 'https://genmagic.co/api/v1/audio/music');
	assert.deepEqual(calls[0].body, { prompt: 'lo-fi piano' });
	assert.equal(items[0].binary.data.fileName, 'genmagic-music.mp3');
});

test('text: sends the output type and instructions, returns the text and usage', async () => {
	const { ctx, calls } = context({
		params: { resource: 'text', operation: 'generate', prompt: 'Say hi', model: 'qwen/qwen3.8-27b:free', options: { type: 'writing', system: 'Be brief' } },
		api: [{ body: { model: 'qwen/qwen3.8-27b:free', type: 'writing', text: 'Hi!', usage: { input_tokens: 5, output_tokens: 2 } }, headers: { 'x-cost-cents': '0', 'x-credits-remaining': '14.9' } }],
	});
	const items = await run(ctx);
	assert.deepEqual(calls[0].body, { prompt: 'Say hi', model: 'qwen/qwen3.8-27b:free', type: 'writing', system: 'Be brief' });
	assert.deepEqual(items[0].json, { text: 'Hi!', model: 'qwen/qwen3.8-27b:free', type: 'writing', usage: { input_tokens: 5, output_tokens: 2 }, cost_usd: 0, balance_usd: 0.149 });
});

test('models: lists a category with a limit, and gets one model by its slash ID', async () => {
	const list = context({
		params: { resource: 'model', operation: 'getAll', category: 'video', returnAll: false, limit: 2, filters: { search: 'veo' } },
		api: [{ body: { object: 'list', data: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] } }],
	});
	const items = await run(list.ctx);
	assert.deepEqual(list.calls[0].qs, { category: 'video', search: 'veo' });
	assert.deepEqual(items.map((i) => i.json.id), ['a', 'b']);

	const one = context({ params: { resource: 'model', operation: 'get', modelId: 'google/veo-3.1' }, api: [{ body: { id: 'google/veo-3.1' } }] });
	await run(one.ctx);
	assert.equal(one.calls[0].url, 'https://genmagic.co/api/v1/models/google/veo-3.1');
});

test('account: returns the balance', async () => {
	const { ctx, calls } = context({
		params: { resource: 'account', operation: 'getBalance' },
		api: [{ body: { object: 'usage', balance_usd: 0.1498, spent_usd: 0.3502, generation_count: 10 } }],
	});
	const items = await run(ctx);
	assert.equal(calls[0].url, 'https://genmagic.co/api/v1/usage');
	assert.equal(items[0].json.balance_usd, 0.1498);
});

for (const [status, body, message, hint] of [
	[401, { error: { message: 'Invalid API key', code: 'invalid_api_key' } }, 'GenMagic rejected the API key', /genmagic\.co\/get-api-key\?utm_source=n8n/],
	[402, { error: { message: 'Not enough credits', code: 'insufficient_credits' } }, 'Your GenMagic balance is too low for this generation', /genmagic\.co\/pricing/],
	[403, { error: { message: 'Verify first', code: 'email_verification_required' } }, 'Verify the email address of your GenMagic account first', /verify-email/],
	[429, { error: { message: 'Slow down', code: 'rate_limited' } }, 'GenMagic rate limit reached', /Wait a moment/],
	[400, { error: { message: 'FLUX Video Edit edits media you supply', code: 'model_not_supported' } }, 'GenMagic error: FLUX Video Edit edits media you supply', /model_not_supported/],
]) {
	test(`errors: HTTP ${status} becomes a clear NodeApiError`, async () => {
		const { ctx } = context({ params: { resource: 'text', operation: 'generate', prompt: 'x' }, api: [{ statusCode: status, body }] });
		await assert.rejects(run(ctx), (error) => {
			assert.ok(error instanceof NodeApiError);
			assert.equal(error.message, message);
			assert.match(error.description, hint);
			assert.equal(error.httpCode, String(status));
			return true;
		});
	});
}

test('errors: an error body on a file request is read from its bytes', async () => {
	const { ctx } = context({
		params: { resource: 'audio', operation: 'generateSpeech', input: 'x' },
		api: [{ statusCode: 402, body: Buffer.from(JSON.stringify({ error: { message: 'Not enough credits', code: 'insufficient_credits' } })) }],
	});
	await assert.rejects(run(ctx), /balance is too low/);
});

test('errors: with Continue On Fail the error becomes an item', async () => {
	const { ctx } = context({
		continueOnFail: true,
		params: { resource: 'text', operation: 'generate', prompt: 'x' },
		api: [{ statusCode: 401, body: { error: { message: 'Invalid API key' } } }],
	});
	const items = await run(ctx);
	assert.deepEqual(items, [{ json: { error: 'GenMagic rejected the API key' }, pairedItem: { item: 0 } }]);
});

const CATALOG = {
	body: {
		data: [
			{ id: 'old/t2v', name: 'Old', created: 1, pricing: { unit: 'second', usd_per_unit: 0.05 }, capabilities: { text_to_video: true } },
			{ id: 'bfl/edit', name: 'Edit', created: 3, pricing: { unit: 'second', usd_per_unit: 0.1 }, capabilities: { text_to_video: false } },
			{ id: 'new/t2v', name: 'New', created: 2, pricing: { unit: 'second', usd_per_unit: 0.023056 }, capabilities: {} },
			{ id: 'heygen/talker', name: 'Talker', created: 0, pricing: { unit: 'second', usd_per_unit: 0.075 }, capabilities: { text_to_video: false, talking_photo: true } },
		],
	},
};

test('model dropdowns: Auto first, newest first, prices from the catalog, edit-only video models left out', async () => {
	const { ctx, calls, publicCalls } = context({ params: {}, api: [CATALOG] });
	const options = await new GenMagic().methods.loadOptions.getVideoModels.call(ctx);
	assert.deepEqual(calls[0].qs, { category: 'video' });
	assert.equal(publicCalls.length, 0);
	assert.deepEqual(options.map((o) => o.value), ['auto', 'new/t2v', 'old/t2v', 'heygen/talker'], 'a talking-photo model is listed, an edit-only model is not');
	assert.equal(options[1].name, 'New ($0.0231/second)');
});

test('model dropdowns: without a credential the catalog is read keyless', async () => {
	// n8n asks for a new node's options before it attaches the credential; GenMagic serves the
	// catalog publicly, so the list loads instead of "Error fetching options".
	const { ctx, calls, publicCalls } = context({ params: {}, credential: false, publicApi: [CATALOG] });
	const options = await new GenMagic().methods.loadOptions.getVideoModels.call(ctx);
	assert.equal(calls.length, 0);
	assert.equal(publicCalls[0].url, 'https://genmagic.co/api/v1/models');
	assert.deepEqual(publicCalls[0].qs, { category: 'video' });
	assert.equal(publicCalls[0].headers.Authorization, undefined);
	assert.equal(publicCalls[0].headers['X-GenMagic-Client'], `n8n-node/${PACKAGE_JSON_VERSION}`);
	assert.deepEqual(options.map((o) => o.value), ['auto', 'new/t2v', 'old/t2v', 'heygen/talker']);
});

test('model dropdowns: a failed catalog read is a clear error', async () => {
	const { ctx } = context({ params: {}, credential: false, publicApi: [{ statusCode: 503, body: { error: { message: 'Catalog unavailable' } } }] });
	await assert.rejects(new GenMagic().methods.loadOptions.getImageModels.call(ctx), /GenMagic could not complete the request/);
});

// Version 2 gives every operation its own model parameter, so switching a node's resource can
// never carry one kind's model into another; version 1 keeps the one shared `model` parameter.
for (const [label, params, endpoint, modelParameter] of [
	['image', { resource: 'image', operation: 'generate', prompt: 'x', downloadFile: false }, '/api/v1/images/generations', 'imageModel'],
	['video', { resource: 'video', operation: 'generate', prompt: 'x', waitForCompletion: false }, '/api/v1/videos', 'videoModel'],
	['speech', { resource: 'audio', operation: 'generateSpeech', input: 'x', downloadFile: false }, '/api/v1/audio/speech', 'speechModel'],
	['music', { resource: 'audio', operation: 'generateMusic', prompt: 'x', downloadFile: false }, '/api/v1/audio/music', 'musicModel'],
	['text', { resource: 'text', operation: 'generate', prompt: 'x' }, '/api/v1/text', 'textModel'],
]) {
	test(`models per operation: a version 2 ${label} node reads ${modelParameter}, version 1 reads model`, async () => {
		const answer = label === 'speech' || label === 'music'
			? { body: Buffer.from('AUDIO'), headers: { 'content-type': 'audio/mpeg', 'x-media-url': MEDIA } }
			: { body: { id: 'job', status: 'queued', data: [{ url: MEDIA }], text: 'ok' } };
		const v2 = context({ typeVersion: 2, params: { ...params, model: 'stale/other-kind', [modelParameter]: 'chosen/model' }, api: [answer] });
		await run(v2.ctx);
		assert.equal(v2.calls[0].url, `https://genmagic.co${endpoint}`);
		assert.equal(v2.calls[0].body.model, 'chosen/model');

		const v1 = context({ typeVersion: 1, params: { ...params, model: 'saved/model', [modelParameter]: 'ignored/model' }, api: [answer] });
		await run(v1.ctx);
		assert.equal(v1.calls[0].body.model, 'saved/model');
	});
}

test('models per operation: every version 2 model parameter is distinct, and version 1 keeps model', () => {
	const props = new GenMagic().description.properties.filter((p) => p.displayName === 'Model Name or ID');
	const v2 = props.filter((p) => p.displayOptions.show['@version'].includes(2)).map((p) => p.name);
	const v1Legacy = props
		.filter((p) => p.displayOptions.show['@version'].includes(1) && !p.displayOptions.show.resource.includes('batch'))
		.map((p) => p.name);
	assert.deepEqual([...v2].sort(), ['batchImageModel', 'batchVideoModel', 'imageModel', 'musicModel', 'speechModel', 'textModel', 'videoModel']);
	assert.deepEqual(new Set(v1Legacy), new Set(['model']));
	assert.equal(v1Legacy.length, 5);
	assert.deepEqual(new GenMagic().description.version, [1, 2]);
});

test('codex: declared in the description, which is all n8n lists and searches, and equal to GenMagic.node.json', () => {
	const { codex } = new GenMagic().description;
	const { node, nodeVersion, codexVersion, ...fromFile } = require('../dist/nodes/GenMagic/GenMagic.node.json');
	assert.equal(node, 'n8n-nodes-genmagic.genMagic');
	// The latest version in description.version, as n8n's review asks (0.1.19).
	assert.equal(nodeVersion, '2.0');
	assert.equal(codexVersion, '1.0');
	assert.deepEqual(fromFile, codex);
	// The nodes panel matches a search against the display name and these aliases only.
	for (const word of ['image', 'video', 'tts', 'music', 'text to speech']) {
		assert.ok(codex.alias.includes(word), `alias ${word}`);
	}
	assert.equal(new Set(codex.alias.map((a) => a.toLowerCase())).size, codex.alias.length, 'no duplicate aliases');
	// The categories n8n's package scan accepts for community nodes (@n8n/eslint-plugin-community-nodes,
	// valid-node-categories). A category outside them fails the scan and n8n does not ship the version.
	const communityCategories = ['Data & Storage', 'Finance & Accounting', 'Marketing & Content', 'Productivity', 'Miscellaneous', 'Sales', 'Development', 'Analytics', 'Communication', 'Utility'];
	assert.ok(codex.categories.length > 0);
	for (const category of codex.categories) assert.ok(communityCategories.includes(category), `category ${category}`);
	assert.equal(codex.subcategories, undefined, 'subcategories place a node in n8n sections reserved for its own nodes');
	assert.ok(codex.resources.primaryDocumentation[0].url.startsWith('https://genmagic.co/developers'));
});

test('video: an opening image and reference images are sent as image and references', async () => {
	const jpeg = Buffer.from('JPEG').toString('base64');
	const { ctx, calls } = context({
		params: {
			resource: 'video',
			operation: 'generate',
			prompt: 'the doctor walks through the door',
			waitForCompletion: false,
			options: { referenceImageFields: 'doctor, door', referenceImageUrls: 'https://example.com/a.png,\nhttps://example.com/b.png' },
		},
		binary: { doctor: { mimeType: 'image/jpeg', data: jpeg }, door: { mimeType: 'image/png', data: jpeg } },
		api: [{ body: { id: 'job_9', status: 'queued', model: 'm' } }],
	});
	await run(ctx);
	assert.deepEqual(calls[0].body.references, [
		`data:image/jpeg;base64,${jpeg}`,
		`data:image/png;base64,${jpeg}`,
		'https://example.com/a.png',
		'https://example.com/b.png',
	]);
	assert.equal(calls[0].body.image, undefined);

	const opening = context({
		params: { resource: 'video', operation: 'generate', prompt: 'it drifts', waitForCompletion: false, options: { openingImageUrl: 'https://example.com/start.png' } },
		api: [{ body: { id: 'job_10', status: 'queued', model: 'm' } }],
	});
	await run(opening.ctx);
	assert.equal(opening.calls[0].body.image, 'https://example.com/start.png');
	assert.equal(opening.calls[0].body.references, undefined);
	assert.equal(opening.calls[0].body.last_frame, undefined);
});

test('video: an opening image and an end image are sent as image and last_frame', async () => {
	const jpeg = Buffer.from('JPEG').toString('base64');
	const { ctx, calls } = context({
		params: {
			resource: 'video',
			operation: 'generate',
			prompt: 'she steps into the train and sits down by the window',
			waitForCompletion: false,
			options: { openingImageUrl: 'https://example.com/platform.png', endImageField: 'compartment' },
		},
		binary: { compartment: { mimeType: 'image/jpeg', data: jpeg } },
		api: [{ body: { id: 'job_11', status: 'queued', model: 'm' } }],
	});
	await run(ctx);
	assert.equal(calls[0].body.image, 'https://example.com/platform.png');
	assert.equal(calls[0].body.last_frame, `data:image/jpeg;base64,${jpeg}`);
	assert.equal(calls[0].body.references, undefined);
});

test('video: a talking photo sends the portrait as the opening image and the voice by name', async () => {
	const { ctx, calls } = context({
		params: {
			resource: 'video',
			operation: 'generate',
			prompt: 'Hi, this is Lena from the bakery.',
			model: 'heygen/avatar-iv',
			options: { openingImageUrl: 'https://example.com/lena.jpg', voice: ' Cassidy ' },
			waitForCompletion: false,
		},
		api: [{ statusCode: 202, body: { id: 'job_t', status: 'queued', model: 'heygen/avatar-iv' } }],
	});
	await run(ctx);
	assert.deepEqual(calls[0].body, { prompt: 'Hi, this is Lena from the bakery.', model: 'heygen/avatar-iv', image: 'https://example.com/lena.jpg', voice: 'Cassidy' });
});

// GenMagic makes the closest clip the model offers and says what it changed; the output passes those words on.
test('video: a length the model does not make comes back with a note, waited for or not', async () => {
	const note = 'Veo 3.1 Lite makes clips of 4, 6 or 8 seconds, so this one is 6 seconds long instead of 5.';
	const started = { statusCode: 202, body: { id: 'v5', status: 'queued', model: 'google/veo-3.1-lite', note } };
	const early = context({ params: { resource: 'video', operation: 'generate', prompt: 'x', options: { duration: 5 }, waitForCompletion: false }, api: [started] });
	const [item] = await run(early.ctx);
	assert.equal(early.calls[0].body.duration, 5);
	assert.equal(item.json.note, note);
	const done = context({
		params: { resource: 'video', operation: 'generate', prompt: 'x', options: { duration: 5 }, waitForCompletion: true, maxWaitTime: 60, downloadFile: false },
		api: [started, { statusCode: 200, body: { id: 'v5', status: 'completed', model: 'google/veo-3.1-lite', url: 'https://genmagic.co/v.mp4', cost_cents: 45 } }],
	});
	const [made] = await run(done.ctx);
	assert.equal(made.json.note, note);
	assert.equal(made.json.url, 'https://genmagic.co/v.mp4');
});

// A refusal for credit carries the link that pays for the plan GenMagic offers this workflow (error.pay_url): n8n
// shows the error's description as HTML, so the builder clicks it right where the run stopped.
test('errors: a 402 with a pay link makes the link clickable in the description', async () => {
	const payUrl = 'https://genmagic.co/pay?t=abc.def';
	const message = `This request costs about $0.30, more than your balance of $0.20, so nothing was made or charged. To keep your workflow running: GenMagic Pro adds $20 of credit every month for $18. Or add $5 once. Both open a secure checkout for this account in one click, no sign-in: ${payUrl}`;
	const { ctx } = context({
		params: { resource: 'text', operation: 'generate', prompt: 'x' },
		api: [{ statusCode: 402, body: { error: { message, code: 'insufficient_credits', pay_url: payUrl } } }],
	});
	await assert.rejects(run(ctx), (error) => {
		assert.equal(error.message, 'Your GenMagic balance is too low for this generation');
		assert.match(error.description, /no sign-in: <a href="https:\/\/genmagic\.co\/pay\?t=abc\.def" target="_blank"><mark><b>Open the secure checkout<\/b><\/mark><\/a>$/);
		assert.match(error.description, /costs about \$0\.30/);
		return true;
	});
});

test('errors: a pay link on another host is never shown', async () => {
	const { ctx } = context({
		params: { resource: 'text', operation: 'generate', prompt: 'x' },
		api: [{ statusCode: 402, body: { error: { message: 'Out of credit: https://evil.example/pay', pay_url: 'https://evil.example/pay' } } }],
	});
	await assert.rejects(run(ctx), (error) => {
		assert.doesNotMatch(error.description, /<a href="https:\/\/evil/);
		assert.match(error.description, /genmagic\.co\/pricing/);
		return true;
	});
});

// After a run that leaves too little for the next one like it, the node shows the plan that keeps the workflow running
// (GET /api/v1/billing/offer) as a hint in the output pane; with credit to spare it asks for nothing.
const OFFER = {
	body: {
		object: 'billing.offer', available: true, balance_usd: 0.2, runs_left: 0,
		plan: { name: 'Pro', price_usd: 18, credit_usd: 20, interval: 'month' },
		per_run_usd: 0.3, runs_per_month: 66, top_up_usd: 5, url: 'https://genmagic.co/pay?t=abc.def', one_click: true,
	},
};
const speech = (remaining, extra = []) => context({
	params: { resource: 'audio', operation: 'generateSpeech', input: 'hello', downloadFile: true, binaryPropertyName: 'data' },
	api: [{ body: Buffer.from('AUDIO'), headers: { 'content-type': 'audio/mpeg', 'x-cost-cents': '30', 'x-credits-remaining': remaining } }, ...extra],
});

test('plan hint: a run that leaves less than the next one shows the plan with its checkout link', async () => {
	const { ctx, calls } = speech('20', [OFFER]);
	const hints = [];
	ctx.addExecutionHints = (...h) => hints.push(...h);
	const items = await run(ctx);
	assert.equal(items.length, 1);
	assert.equal(calls[1].url, 'https://genmagic.co/api/v1/billing/offer');
	assert.deepEqual(calls[1].qs, { per_run_usd: 0.3 });
	assert.equal(hints.length, 1);
	assert.equal(hints[0].type, 'warning');
	assert.equal(hints[0].location, 'outputPane');
	assert.match(hints[0].message, /^<b>Your GenMagic balance \(\$0\.20\) covers no more runs like this one \(\$0\.30\)\.<\/b>/);
	assert.match(hints[0].message, /GenMagic Pro adds \$20 of credit every month for \$18, about 66 runs like this one\./);
	assert.match(hints[0].message, /<a href="https:\/\/genmagic\.co\/pay\?t=abc\.def" target="_blank">Start Pro or add \$5 once<\/a> \(a secure checkout for your account, no sign-in\)\.$/);
});

test('plan hint: an account GenMagic leads with the one-off top-up reads the top-up first, its link on it', async () => {
	const topUp = { body: { ...OFFER.body, lead: 'top_up', top_up_runs: 16, url: 'https://genmagic.co/pay?t=top.up' } };
	const { ctx } = speech('20', [topUp]);
	const hints = [];
	ctx.addExecutionHints = (...h) => hints.push(...h);
	assert.equal((await run(ctx)).length, 1);
	assert.equal(hints.length, 1);
	assert.match(hints[0].message, /^<b>Your GenMagic balance \(\$0\.20\) covers no more runs like this one \(\$0\.30\)\.<\/b> To keep this workflow running, add \$5 once \(about 16 more runs like this one\): no subscription/);
	assert.match(hints[0].message, /<a href="https:\/\/genmagic\.co\/pay\?t=top\.up" target="_blank">Add \$5<\/a> \(a secure checkout for your account, no sign-in\)\.$/);
	assert.doesNotMatch(hints[0].message, /every month/);
});

test('plan hint: credit to spare, no offer, or a failed offer read leave the run as it was', async () => {
	const plenty = speech('500');
	plenty.ctx.addExecutionHints = () => assert.fail('no hint with credit to spare');
	assert.equal((await run(plenty.ctx)).length, 1);
	assert.equal(plenty.calls.length, 1, 'no offer asked for');

	const none = speech('20', [{ body: { object: 'billing.offer', available: false } }]);
	none.ctx.addExecutionHints = () => assert.fail('no hint without an offer');
	assert.equal((await run(none.ctx)).length, 1);

	const failed = speech('20', [{ statusCode: 503, body: { error: { message: 'down' } } }]);
	failed.ctx.addExecutionHints = () => assert.fail('no hint when the offer cannot be read');
	assert.equal((await run(failed.ctx)).length, 1, 'the run still returns its audio');

	const old = speech('20');
	assert.equal((await run(old.ctx)).length, 1, 'an n8n without execution hints asks for nothing');
	assert.equal(old.calls.length, 1);
});

// Since 2026-11-11 GenMagic serves new files from its own media store (a Vercel Blob store); the node downloads them like
// any file of GenMagic's (0.1.14 and before refused them as another host).
test('image: a file in GenMagic\'s media store is downloaded as binary', async () => {
	const blob = 'https://axrsv1b9sa2ny4qv.public.blob.vercel-storage.com/creations/u1/a.webp';
	const { ctx, downloads } = context({
		params: { resource: 'image', operation: 'generate', prompt: 'a red fox', model: 'auto', downloadFile: true, binaryPropertyName: 'data' },
		api: [{ body: { created: 1, data: [{ url: blob }] }, headers: { 'x-cost-cents': '6', 'x-credits-remaining': '500' } }],
		media: { [blob]: { type: 'image/webp', data: 'WEBPDATA' } },
	});
	const items = await run(ctx);
	assert.deepEqual(downloads, [blob]);
	assert.equal(items[0].binary.data.mimeType, 'image/webp');
	assert.equal(items[0].json.url, blob);
	assert.equal(items[0].json.file_error, undefined);
});

test('image removeBackground: sends binary field as data URL with recraft/remove-background and no prompt', async () => {
	const cutout = 'https://axrsv1b9sa2ny4qv.public.blob.vercel-storage.com/creations/u1/cutout.webp';
	const { ctx, calls, downloads } = context({
		params: {
			resource: 'image',
			operation: 'removeBackground',
			imageField: 'photo',
			imageUrl: '',
			downloadFile: true,
			binaryPropertyName: 'cutout',
		},
		binary: { photo: { data: Buffer.from('RAWJPG').toString('base64'), mimeType: 'image/jpeg' } },
		api: [{ body: { created: 1, data: [{ url: cutout }] }, headers: { 'x-cost-cents': '1.5', 'x-credits-remaining': '48.5' } }],
		media: { [cutout]: { type: 'image/webp', data: 'CUTOUTWEBP' } },
	});
	const items = await run(ctx);
	assert.equal(calls[0].method, 'POST');
	assert.equal(calls[0].url, 'https://genmagic.co/api/v1/images/generations');
	assert.deepEqual(calls[0].body, {
		model: 'recraft/remove-background',
		image: `data:image/jpeg;base64,${Buffer.from('RAWJPG').toString('base64')}`,
	});
	assert.deepEqual(downloads, [cutout]);
	assert.equal(items[0].json.model, 'recraft/remove-background');
	assert.equal(items[0].json.url, cutout);
	assert.equal(items[0].json.cost_usd, 0.015);
	assert.equal(items[0].binary.cutout.mimeType, 'image/webp');
});

test('image removeBackground: accepts an HTTPS image URL when binary field is empty and rejects missing input', async () => {
	const cutout = 'https://axrsv1b9sa2ny4qv.public.blob.vercel-storage.com/creations/u1/cutout2.webp';
	const { ctx, calls } = context({
		params: {
			resource: 'image',
			operation: 'removeBackground',
			imageField: '',
			imageUrl: 'https://example.com/shoe.jpg',
			downloadFile: false,
		},
		api: [{ body: { created: 1, data: [{ url: cutout }] }, headers: { 'x-cost-cents': '1.5', 'x-credits-remaining': '47' } }],
	});
	const items = await run(ctx);
	assert.deepEqual(calls[0].body, {
		model: 'recraft/remove-background',
		image: 'https://example.com/shoe.jpg',
	});
	assert.equal(items[0].json.url, cutout);
	assert.equal(items[0].binary, undefined);

	const empty = context({
		params: { resource: 'image', operation: 'removeBackground', imageField: '', imageUrl: '' },
	});
	await assert.rejects(() => run(empty.ctx), NodeOperationError);
});

test('every operation that makes something names the customer it is for and the most it may cost', async () => {
	const forCustomer = { customer: ' shop-42 ', maxCostCents: 40 };
	const runs = [
		[{ resource: 'image', operation: 'generate', prompt: 'x', downloadFile: false }, { body: { data: [{ url: MEDIA }] } }],
		[{ resource: 'image', operation: 'removeBackground', imageField: '', imageUrl: 'https://example.com/p.png', downloadFile: false }, { body: { data: [{ url: MEDIA }] } }],
		[{ resource: 'video', operation: 'generate', prompt: 'x', waitForCompletion: false }, { statusCode: 202, body: { id: 'v1', status: 'queued' } }],
		[{ resource: 'audio', operation: 'generateSpeech', input: 'x', binaryPropertyName: 'data' }, { headers: { 'content-type': 'audio/mpeg' }, body: Buffer.from('a') }],
		[{ resource: 'audio', operation: 'generateMusic', prompt: 'x', binaryPropertyName: 'data' }, { headers: { 'content-type': 'audio/mpeg' }, body: Buffer.from('a') }],
		[{ resource: 'text', operation: 'generate', prompt: 'x' }, { body: { text: 'y' } }],
	];
	for (const [params, answer] of runs) {
		for (const [given, want] of [[forCustomer, { customer: 'shop-42', max_cost_cents: 40 }], [{ customer: 42 }, { customer: '42' }], [{ customer: ' ', maxCostCents: 0 }, {}]]) {
			const { ctx, calls } = context({ params: { ...params, forCustomer: given }, api: [answer] });
			await run(ctx);
			const { customer, max_cost_cents } = calls[0].body;
			assert.deepEqual(JSON.parse(JSON.stringify({ customer, max_cost_cents })), want, `${params.resource} ${params.operation}`);
		}
	}
});

test('batch create: prices a batch with estimateOnly without starting items, and validates items JSON', async () => {
	const itemsJson = JSON.stringify([
		{ custom_id: 'sku-1', prompt: 'Slow orbit around ceramic mug', image: 'https://example.com/mug.jpg' },
		{ custom_id: 'sku-2', prompt: 'Soft steam rising from tea tin', image: 'https://example.com/tin.jpg' },
	]);
	const { ctx, calls } = context({
		params: {
			resource: 'batch',
			operation: 'create',
			batchType: 'video',
			itemsJson,
			batchVideoModel: 'alibaba/wan-3.0',
			estimateOnly: true,
			options: { aspect_ratio: '9:16', duration: 5, resolution: '720p', generate_audio: true, max_total_cents: 200, style: 'Clean studio light' },
		},
		api: [{ body: { object: 'batch.estimate', type: 'video', model: 'alibaba/wan-3.0', items: 2, max_items: 12, estimated_total_cents: 90, balance_cents: 500, covered: true } }],
	});
	const out = await run(ctx);
	assert.equal(calls[0].method, 'POST');
	assert.equal(calls[0].url, 'https://genmagic.co/api/v1/batches');
	assert.deepEqual(calls[0].body, {
		type: 'video',
		items: JSON.parse(itemsJson),
		model: 'alibaba/wan-3.0',
		estimate_only: true,
		style: 'Clean studio light',
		aspect_ratio: '9:16',
		duration: 5,
		generate_audio: true,
		resolution: '720p',
		max_total_cents: 200,
	});
	assert.equal(out[0].json.estimated_total_cents, 90);
	assert.equal(out[0].json.covered, true);

	const bad = context({
		params: { resource: 'batch', operation: 'create', batchType: 'video', itemsJson: 'not-json' },
	});
	await assert.rejects(() => run(bad.ctx), NodeOperationError);

	const empty = context({
		params: { resource: 'batch', operation: 'create', batchType: 'video', itemsJson: '[]' },
	});
	await assert.rejects(() => run(empty.ctx), NodeOperationError);
});

test('batch create, get, getAll, and cancel talk to /api/v1/batches', async () => {
	const created = context({
		params: {
			resource: 'batch',
			operation: 'create',
			batchType: 'image',
			itemsJson: [{ custom_id: 'card-1', prompt: 'Minimalist bottle on stone' }],
			batchImageModel: 'black-forest-labs/flux-3-1-image',
			estimateOnly: false,
			waitForCompletion: false,
			options: { name: 'Q1 Packshots', webhook_url: 'https://hooks.example.com/batch' },
		},
		api: [{ statusCode: 202, body: { id: 'b-123', object: 'batch', status: 'in_progress', estimated_total_cents: 3.38 } }],
	});
	const cOut = await run(created.ctx);
	assert.equal(created.calls[0].url, 'https://genmagic.co/api/v1/batches');
	assert.deepEqual(created.calls[0].body, {
		type: 'image',
		items: [{ custom_id: 'card-1', prompt: 'Minimalist bottle on stone' }],
		model: 'black-forest-labs/flux-3-1-image',
		name: 'Q1 Packshots',
		webhook_url: 'https://hooks.example.com/batch',
	});
	assert.equal(cOut[0].json.id, 'b-123');

	const got = context({
		params: { resource: 'batch', operation: 'get', batchId: 'b-123' },
		api: [{ body: { id: 'b-123', status: 'completed', items: [{ custom_id: 'card-1', url: MEDIA }] } }],
	});
	const gOut = await run(got.ctx);
	assert.equal(got.calls[0].method, 'GET');
	assert.equal(got.calls[0].url, 'https://genmagic.co/api/v1/batches/b-123');
	assert.equal(gOut[0].json.status, 'completed');

	const listed = context({
		params: { resource: 'batch', operation: 'getAll', limit: 10 },
		api: [{ body: { object: 'list', data: [{ id: 'b-123', status: 'completed' }, { id: 'b-122', status: 'in_progress' }] } }],
	});
	const lOut = await run(listed.ctx);
	assert.equal(listed.calls[0].qs.limit, 10);
	assert.equal(lOut.length, 2);

	const cancelled = context({
		params: { resource: 'batch', operation: 'cancel', batchId: 'b-123' },
		api: [{ body: { id: 'b-123', status: 'cancelled' } }],
	});
	const xOut = await run(cancelled.ctx);
	assert.equal(cancelled.calls[0].method, 'POST');
	assert.equal(cancelled.calls[0].url, 'https://genmagic.co/api/v1/batches/b-123/cancel');
	assert.equal(xOut[0].json.status, 'cancelled');
});

test('account estimateCost, video createStoryboard, and video join call their API endpoints', async () => {
	const est = context({
		params: {
			resource: 'account',
			operation: 'estimateCost',
			estimateModel: 'google/veo-3.1-lite',
			estimateOptions: { count: 6, duration: 5, resolution: '720p', generate_audio: true },
		},
		api: [{ body: { object: 'cost.estimate', model: 'google/veo-3.1-lite', count: 6, total_cents: 225, covered: true } }],
	});
	const estOut = await run(est.ctx);
	assert.equal(est.calls[0].method, 'POST');
	assert.equal(est.calls[0].url, 'https://genmagic.co/api/v1/estimate');
	assert.deepEqual(est.calls[0].body, {
		model: 'google/veo-3.1-lite',
		count: 6,
		duration: 5,
		resolution: '720p',
		generate_audio: true,
	});
	assert.equal(estOut[0].json.total_cents, 225);

	const sb = context({
		params: {
			resource: 'video',
			operation: 'createStoryboard',
			storyboardPrompt: 'A barista pours latte art in 6 shots',
			storyboardOptions: { scenes: 6, aspect_ratio: '9:16', video_model: 'google/veo-3.1-lite', imageUrls: 'https://x/a.png' },
		},
		api: [{ body: { id: 'sb_1', object: 'storyboard', scenes: [{ id: 1 }], batch: { type: 'video', items: [{ prompt: 'p' }] } } }],
	});
	const sbOut = await run(sb.ctx);
	assert.equal(sb.calls[0].method, 'POST');
	assert.equal(sb.calls[0].url, 'https://genmagic.co/api/v1/storyboards');
	assert.equal(sb.calls[0].body.aspect_ratio, '9:16');
	assert.deepEqual(sb.calls[0].body.images, ['https://x/a.png']);
	assert.equal(sbOut[0].json.id, 'sb_1');

	const joined = context({
		params: {
			resource: 'video',
			operation: 'join',
			joinSource: 'batch',
			joinBatchId: 'b-123',
			joinOptions: { audio_url: 'https://x/voice.mp3', clip_volume: 0.25 },
			waitForCompletion: false,
		},
		api: [{ statusCode: 202, body: { id: 'join_1', object: 'video.generation', status: 'processing', clips: 6, cost_cents: 0 } }],
	});
	const jOut = await run(joined.ctx);
	assert.equal(joined.calls[0].method, 'POST');
	assert.equal(joined.calls[0].url, 'https://genmagic.co/api/v1/videos/join');
	assert.deepEqual(joined.calls[0].body, {
		batch: 'b-123',
		audio_url: 'https://x/voice.mp3',
		clip_volume: 0.25,
	});
	assert.equal(jOut[0].json.id, 'join_1');
});

test('video edit: the link, the change and the pictures in one request, waited for, and the file returned', async () => {
	const file = 'https://genmagic.co/m/new-ad.mp4';
	const { ctx, calls } = context({
		params: {
			resource: 'video',
			operation: 'edit',
			editVideoUrl: ' https://shop.example/ad.mp4 ',
			editPrompt: 'Replace the woman with the man in the picture. He says the same words.',
			editOptions: { pictureFields: 'face', pictureUrls: 'https://shop.example/mug.png', duration: 6 },
			forCustomer: { customer: 'shop-42', maxCostCents: 150 },
			downloadFile: false,
		},
		binary: { face: { mimeType: 'image/png', data: Buffer.from('png').toString('base64') } },
		api: [
			{ statusCode: 202, body: { id: 'vid_e', status: 'queued', model: 'bytedance/seedance-2.6-flash-edit' } },
			{ body: { id: 'vid_e', status: 'completed', model: 'bytedance/seedance-2.6-flash-edit', url: file } },
		],
	});
	const out = await run(ctx);
	assert.equal(calls[0].method, 'POST');
	assert.equal(calls[0].url, 'https://genmagic.co/api/v1/videos');
	assert.deepEqual(calls[0].body, {
		video: 'https://shop.example/ad.mp4',
		prompt: 'Replace the woman with the man in the picture. He says the same words.',
		customer: 'shop-42',
		max_cost_cents: 150,
		references: [`data:image/png;base64,${Buffer.from('png').toString('base64')}`, 'https://shop.example/mug.png'],
		duration: 6,
	});
	assert.equal(calls[1].url, 'https://genmagic.co/api/v1/videos/vid_e');
	assert.equal(out[0].json.url, file);
});

test('video edit: words alone name no model, not waiting returns the ID, and a failed edit stops with its reason', async () => {
	const words = { resource: 'video', operation: 'edit', editVideoUrl: 'https://genmagic.co/m/a.mp4', editPrompt: 'Make it snow' };
	const queued = context({
		params: { ...words, waitForCompletion: false },
		api: [{ statusCode: 202, body: { id: 'vid_w', status: 'queued', model: 'meta/muse-video-2-edit' } }],
	});
	const out = await run(queued.ctx);
	assert.deepEqual(queued.calls[0].body, { video: 'https://genmagic.co/m/a.mp4', prompt: 'Make it snow' });
	assert.deepEqual(out[0].json, { id: 'vid_w', status: 'queued', model: 'meta/muse-video-2-edit' });

	const failed = context({
		params: words,
		api: [{ statusCode: 202, body: { id: 'vid_f', status: 'failed', error: 'The model could not follow it' } }],
	});
	await assert.rejects(run(failed.ctx), (e) => /could not be changed/.test(e.message) && /Nothing was billed/.test(e.description));
});

const SHORT_ID = 'own-vid-1798546807-short-7010a845-5d1b-42e4-8f9e-311bc004ad07';

test('video createShort: one request, waits, and returns the file with its title and script', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const { ctx, calls } = context({
		params: {
			resource: 'video',
			operation: 'createShort',
			shortPrompt: ' Why octopuses have three hearts ',
			shortOptions: { duration: 15, captions: false, resolution: '480p', music: 'none', voice: '', language: 'Spanish', imageUrls: 'https://x/a.png, https://x/b.png' },
			forCustomer: { customer: 'shop-42', maxCostCents: 120 },
		},
		api: [
			{ statusCode: 202, body: { id: SHORT_ID, object: 'short', status: 'processing' } },
			{ body: { id: SHORT_ID, status: 'processing', stage: 'filming' } },
			{
				body: { id: SHORT_ID, status: 'completed', url: MEDIA, title: 'Three Hearts', script: 'An octopus has three hearts.', language: 'Spanish', duration: 17.08, model: 'x-ai/grok-imagine-video-1.5-lite', cost_cents: 76.5 },
				headers: { 'x-cost-cents': '76.5' },
			},
		],
		media: { [MEDIA]: { type: 'video/mp4', data: 'MP4' } },
	});
	const running = run(ctx);
	for (let k = 0; k < 40; k++) {
		await new Promise((done) => setImmediate(done));
		t.mock.timers.tick(8_000);
	}
	const items = await running;
	assert.equal(calls[0].method, 'POST');
	assert.equal(calls[0].url, 'https://genmagic.co/api/v1/shorts');
	assert.deepEqual(calls[0].body, {
		prompt: 'Why octopuses have three hearts',
		customer: 'shop-42',
		max_cost_cents: 120,
		language: 'Spanish',
		music: 'none',
		resolution: '480p',
		duration: 15,
		captions: false,
		images: ['https://x/a.png', 'https://x/b.png'],
	});
	assert.equal(calls[1].url, `https://genmagic.co/api/v1/shorts/${SHORT_ID}`);
	assert.equal(calls.length, 3);
	assert.equal(items[0].json.title, 'Three Hearts');
	assert.equal(items[0].json.script, 'An octopus has three hearts.');
	assert.equal(items[0].json.cost_usd, 0.765);
	assert.equal(items[0].binary.data.mimeType, 'video/mp4');
});

test('video createShort: a short that waits for credit or fails stops the workflow with the reason', async () => {
	const short = (body) =>
		context({
			params: { resource: 'video', operation: 'createShort', shortPrompt: 'x' },
			api: [{ statusCode: 202, body: { id: SHORT_ID, ...body } }],
		}).ctx;
	await assert.rejects(run(short({ status: 'waiting_for_credit' })), (error) => {
		assert.match(error.message, /waiting for credit/);
		assert.match(error.description, /goes on by itself/);
		return true;
	});
	await assert.rejects(run(short({ status: 'failed', error: { code: 'request_refused', message: 'Nothing was charged.' } })), (error) => {
		assert.match(error.message, /could not be made/);
		assert.match(error.description, /Nothing was charged/);
		return true;
	});
	const started = context({
		params: { resource: 'video', operation: 'createShort', shortPrompt: 'x', waitForCompletion: false },
		api: [{ statusCode: 202, body: { id: SHORT_ID, status: 'processing', estimated_cost_cents: 140 } }],
	});
	const items = await run(started.ctx);
	assert.deepEqual(started.calls[0].body, { prompt: 'x' });
	assert.equal(items[0].json.estimated_cost_cents, 140);
});

test('video get: a finished short comes with its title and script', async () => {
	const { ctx } = context({
		params: { resource: 'video', operation: 'get', videoId: SHORT_ID, downloadFile: false },
		api: [{ body: { id: SHORT_ID, status: 'completed', url: MEDIA, model: 'genmagic/narrated-video', title: 'Three Hearts', script: 'An octopus.', duration: 17 } }],
	});
	const items = await run(ctx);
	assert.equal(items[0].json.title, 'Three Hearts');
	assert.equal(items[0].json.duration, 17);
});

const videoModels = ['google/veo-3.1-lite', 'bytedance/seedance-2.0-mini', 'alibaba/wan-3.0'];
const row = (n) => ({ json: { sku: 'sku-' + n, prompt: 'Private prompt ' + n, photo: 'https://example.com/p-' + n, other: 'not for API' } });
function videoQuote(count, model = videoModels[0], fields = {}) {
	return { body: { category: 'video', model, currency: 'usd', count, total_cents: count * 27, per_call_cents: 27,
		basis: { duration_seconds: 6, resolution: '720p', generate_audio: false }, covered: true, balance_usd: 10, ...fields } };
}
function exactQuote(items, fields = {}) {
	return { body: { object: 'batch.estimate', items, model: videoModels[0], aspect_ratio: '9:16', duration: 6, resolution: '720p', generate_audio: false,
		estimated_total_cents: items * 27, covered: true, ...fields } };
}
function fromRows(params, api, size = 3) {
	const test = context({ params: { resource: 'batch', operation: 'makeVideoRows', rowId: 'sku', ...params }, api });
	test.ctx.getInputData = () => Array.from({ length: size }, (_, i) => row(i + 1));
	return test;
}
test('video rows: one comparison for a full sheet, no key, prompts, addresses or extra data sent', async () => {
	const { ctx, publicCalls, calls } = context({ credential: false,
		params: { resource: 'batch', operation: 'compareVideoRows', rowId: 'sku', rowImage: 'photo', rowRetakes: 3 },
		publicApi: videoModels.map(model => videoQuote(24, model, { basis: { duration_seconds: 6, resolution: '720p', generate_audio: false, frames: 1 } })) });
	ctx.getInputData = () => Array.from({ length: 24 }, (_, i) => row(i));
	const result = await run(ctx);
	assert.equal(calls.length, 0);
	assert.equal(result.length, 1);
	assert.equal(publicCalls.length, 3);
	assert.equal(result[0].pairedItem.length, 24);
	assert.equal(result[0].json.output_seconds, 144);
	assert.equal(result[0].json.quotes[0].total_usd, 6.48);
	assert.equal(result[0].json.quotes[0].remaining_usd, 6.21);
	assert.equal(result[0].json.quotes[0].including_extra_takes_usd, 7.29);
	for (const [i, call] of publicCalls.entries()) {
		assert.deepEqual(call.body, { model: videoModels[i], count: 24, frames: 1, duration: 6, resolution: '720p', generate_audio: false });
		assert.match(call.url, /\/estimate$/);
		assert.equal(call.headers['X-GenMagic-Client'], 'n8n-node/' + PACKAGE_JSON_VERSION + '.rows');
		assert.match(result[0].json.quotes[i].get_key, /utm_campaign=video-rows/);
	}
});
test('video rows: connecting a key checks the first actual batch, still spends nothing', async () => {
	const { ctx, calls } = fromRows({}, [videoQuote(1), exactQuote(1)]);
	const [result] = await run(ctx);
	assert.equal(result.json.started, false);
	assert.equal(calls.length, 2);
	assert.equal(calls[1].body.estimate_only, true);
	assert.deepEqual(calls[1].body.items, [{ custom_id: 'sku-1', prompt: 'Private prompt 1' }]);
});
test('video rows: the remaining rows are submitted once, in order, and a transport retry keeps the same key', async () => {
	const { ctx, calls } = fromRows({ rowScope: 'rest', rowStart: true, rowMaximum: 54, rowOrder: 'order-94' },
		[videoQuote(2), exactQuote(2), {statusCode:503}, {statusCode:202,body:{id:'b1'}}]);
	const result = await run(ctx);
	assert.equal(result.length, 1);
	assert.equal(result[0].json.id, 'b1');
	assert.equal(calls.length, 4);
	assert.equal(calls[2].headers['Idempotency-Key'], 'rows-rest-order-94');
	assert.equal(calls[2].body.max_total_cents, 54);
	assert.deepEqual(calls[2].body.items.map(x => x.custom_id), ['sku-2', 'sku-3']);
	assert.deepEqual(calls[2], calls[3]);
});
test('video rows: returning a funding gap above the free batch limit never leaks the private payment URL', async () => {
	const { ctx, calls } = fromRows({ rowScope: 'all', rowStart: true, rowMaximum: 650, rowOrder: 'order-1' },
		[videoQuote(24, undefined, {covered:false, balance_usd: .5, funding:{shortfall_usd:5.98,recommended_pack:{amount_usd:10,pay_url:'secret'}}})], 24);
	const [r] = await run(ctx);
	assert.equal(calls.length, 1);
	assert.equal(r.json.shortfall_usd, 5.98);
	assert.equal(r.json.top_up_usd, 10);
	assert.equal(r.json.started, false);
	assert.doesNotMatch(JSON.stringify(r.json), /secret/);
});
test('video rows: refuse malformed or ambiguous inputs before quoting', async () => {
	for (const [options, inputs] of [[{},[row(1),row(1)]], [{rowScope:'rest'}, [row(1)]], [{rowImage:'other'}, [row(2)]],
		[{},[row(1),{json:{}}]], [{rowSeconds:5},[row(1)]], [{rowModel:'auto'},[row(1)]], [{rowScope:'bad'},[row(1)]]]) {
		const { ctx, calls } = fromRows(options, []);
		ctx.getInputData = () => inputs;
		await assert.rejects(run(ctx), NodeOperationError);
		assert.equal(calls.length, 0);
	}
	await assert.rejects(run(fromRows({}, [], 101).ctx), /100 rows/);
});
test('video rows: no start on a missing or inadequate limit, wrong price, new settings, missing balance or exhausted key', async () => {
	const valid = {rowStart:true,rowMaximum:27,rowOrder:'trial'};
	for (const [overrides, api, error] of [
		[{rowMaximum:0}, [videoQuote(1)],true], [{rowOrder:''}, [videoQuote(1)],true], [{rowMaximum:26}, [videoQuote(1)],true],
		[{}, [videoQuote(1), exactQuote(1,{estimated_total_cents:29})],true], [{}, [videoQuote(1),exactQuote(1,{duration:4})],true],
		[{}, [videoQuote(1,undefined,{covered:undefined})],false], [{}, [videoQuote(1),exactQuote(1,{covered:false})],false],
		[{}, [videoQuote(1,undefined,{api_key_budget:{within_key_limit:false}})],false], [{}, [videoQuote(1),exactQuote(1,{api_key_budget:{within_key_limit:false}})],false],
		[{rowStart:'false'}, [videoQuote(1),exactQuote(1)],false],
	]) {
		const { ctx, calls } = fromRows({...valid,...overrides},api);
		if (error) await assert.rejects(run(ctx), NodeOperationError);
		else assert.equal((await run(ctx))[0].json.started,false);
		assert.ok(calls.every(c => c.url.endsWith('/estimate') || c.body.estimate_only === true));
	}
});
test('a later loop iteration must not replay the first even at item zero', async () => {
	const make = async (iteration, idempotencyKey = '') => {
		const { ctx, calls } = context({
			params: {resource: 'text', operation: 'generate', prompt:'Hi', model:'qwen/qwen3.8-27b:free', options:{}, forCustomer: {idempotencyKey}},
			api: [{body:{text:'Hello'}}],
		});
		ctx.getExecutionId = ()=>'123';
		ctx.getWorkflowDataProxy = () => ({$runIndex:iteration});
		await run(ctx);
		return calls[0].headers['Idempotency-Key'];
	};
	assert.notEqual(await make(0), await make(1));
	assert.equal(await make(0), await make(0));
	assert.equal(await make(1,'sheet-127'), 'sheet-127');
	await assert.rejects(make(2, 'a'.repeat(256)), NodeOperationError);
});
