import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError, sleep } from 'n8n-workflow';

import { accountFields, accountOperations } from './descriptions/AccountDescription';
import { audioFields, audioOperations } from './descriptions/AudioDescription';
import { batchFields, batchOperations } from './descriptions/BatchDescription';
import { imageFields, imageOperations } from './descriptions/ImageDescription';
import { modelFields, modelOperations } from './descriptions/ModelDescription';
import { customerFields } from './descriptions/shared';
import { textFields, textOperations } from './descriptions/TextDescription';
import { videoFields, videoOperations } from './descriptions/VideoDescription';
import {
	AUTO_MODEL,
	getImageModels,
	getMusicModels,
	getSpeechModels,
	getTextModels,
	getVideoModels,
} from './models';
import type { ModelParameter } from './descriptions/shared';
import { videoRows } from './videoRows';
import { addPlanHint } from './planHint';
import {
	anchor,
	downloadFile,
	fileName,
	genMagicRequest,
	header,
	metering,
	mimeType,
	PRICING_URL,
	SETTINGS_URL,
} from './transport';

/** How often a video job is checked while the node waits for it. */
const VIDEO_POLL_MS = 8_000;
/** How often a batch job is checked while the node waits for it. */
const BATCH_POLL_MS = 15_000;
/** Reference images are sent inline, so they are capped like GenMagic's own studio caps them. */
const MAX_REFERENCE_BYTES = 10 * 1024 * 1024;

type Output = { json: IDataObject; file?: { data: Buffer; mimeType: string; stem: string } };

const DOCS =
	'https://genmagic.co/developers?utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms';

/**
 * The node's categories, docs links and search aliases. n8n's nodes panel finds a node by its
 * display name and these aliases only (never its description), and n8n builds the verified-node
 * listing that n8n Cloud searches before a node is installed from this description object alone.
 * A codex kept only in GenMagic.node.json reaches installed copies but leaves that listing with
 * no aliases, so a search for "video" or "tts" never showed GenMagic. GenMagic.node.json repeats
 * these values for tools that read codex files, and a test keeps the two identical.
 * n8n's review (2026-11-03) asks that aliases describe GenMagic itself: the media it makes and the model
 * families it is known for, never more vendors' product names or generic phrases that repeat an alias
 * (those belong in the description and README). This is the set n8n approved in 0.1.6.
 */
const GENMAGIC_CODEX: NonNullable<INodeTypeDescription['codex']> = {
	// Only n8n's community node categories pass its package scan (AI is reserved for n8n's own nodes).
	categories: ['Marketing & Content', 'Productivity'],
	resources: {
		primaryDocumentation: [{ url: `${DOCS}#n8n` }],
		credentialDocumentation: [{ url: `${DOCS}#auth` }],
	},
	alias: [
		'image',
		'video',
		'audio',
		'speech',
		'tts',
		'voice',
		'music',
		'text to image',
		'text to video',
		'image to video',
		'text to speech',
		'AI image generator',
		'image generation',
		'image editing',
		'video editing',
		'remove background',
		'AI video generator',
		'video generation',
		'batch video',
		'shorts',
		'logo',
		'LLM',
		'Veo',
		'Wan',
		'HappyWan',
		'Seedance',
		'Kling',
		'Hailuo',
		'HeyGen',
		'Runway',
		'Nano Banana',
		'GPT Image',
		'FLUX',
		'Seedream',
		'Recraft',
		'Lyria',
	],
};

export class GenMagic implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'GenMagic',
		name: 'genMagic',
		icon: { light: 'file:genmagic.svg', dark: 'file:genmagic.dark.svg' },
		group: ['transform'],
		version: [1, 2],
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Generate or remove backgrounds from images, and make video, music, speech and text with 450+ AI models (Veo, Seedance, Kling, HappyWan, Wan, Nano Banana, FLUX, GPT Image) through one GenMagic API key',
		codex: GENMAGIC_CODEX,
		defaults: {
			name: 'GenMagic',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [
			{
				name: 'genMagicApi',
				required: true,
				displayOptions: { hide: { operation: ['compareVideoRows'] } },
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Audio', value: 'audio' },
					{ name: 'Batch', value: 'batch' },
					{ name: 'Image', value: 'image' },
					{ name: 'Model', value: 'model' },
					{ name: 'Text', value: 'text' },
					{ name: 'Video', value: 'video' },
				],
				default: 'image',
			},
			...accountOperations,
			...accountFields,
			...audioOperations,
			...audioFields,
			...batchOperations,
			...batchFields,
			...imageOperations,
			...imageFields,
			...modelOperations,
			...modelFields,
			...textOperations,
			...textFields,
			...videoOperations,
			...videoFields,
			...customerFields,
		],
	};

	methods = {
		loadOptions: {
			getImageModels,
			getMusicModels,
			getSpeechModels,
			getTextModels,
			getVideoModels,
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		// These operations turn all incoming rows into ONE decision or batch.
		// The ordinary item loop would quote or submit the same job once per row.
		if (items.length && this.getNodeParameter('resource', 0) === 'batch') {
			const action = this.getNodeParameter('operation', 0);
			if (action === 'compareVideoRows' || action === 'makeVideoRows') {
				const pairedItem = items.map((_, item) => ({ item }));
				try {
					const json = await videoRows.call(this, items, action);
					return [[{ json, pairedItem }]];
				} catch (error) {
					if (this.continueOnFail()) return [[{ json: { error: (error as Error).message }, pairedItem }]];
					if (error instanceof NodeOperationError) throw new NodeOperationError(this.getNode(), error);
					throw new NodeApiError(this.getNode(), error as JsonObject);
				}
			}
		}
		const returnData: INodeExecutionData[] = [];
		// One plan hint per execution at most (planHint.ts), after the first run that leaves too little for the next.
		let hinted = false;

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				let outputs: Output[];

				if (resource === 'image' && operation === 'generate') {
					outputs = await generateImage.call(this, i);
				} else if (resource === 'image' && operation === 'removeBackground') {
					outputs = [await removeBackground.call(this, i)];
				} else if (resource === 'video' && operation === 'generate') {
					outputs = [await generateVideo.call(this, i)];
				} else if (resource === 'video' && operation === 'get') {
					outputs = [await getVideo.call(this, i)];
				} else if (resource === 'video' && operation === 'createShort') {
					outputs = [await createShort.call(this, i)];
				} else if (resource === 'video' && operation === 'createStoryboard') {
					outputs = [await createStoryboard.call(this, i)];
				} else if (resource === 'video' && operation === 'edit') {
					outputs = [await editVideo.call(this, i)];
				} else if (resource === 'video' && operation === 'join') {
					outputs = [await joinVideos.call(this, i)];
				} else if (resource === 'audio' && operation === 'generateSpeech') {
					outputs = [await generateAudio.call(this, i, 'speech')];
				} else if (resource === 'audio' && operation === 'generateMusic') {
					outputs = [await generateAudio.call(this, i, 'music')];
				} else if (resource === 'text' && operation === 'generate') {
					outputs = [await generateText.call(this, i)];
				} else if (resource === 'model' && operation === 'getAll') {
					outputs = await getModels.call(this, i);
				} else if (resource === 'model' && operation === 'get') {
					outputs = [await getModel.call(this, i)];
				} else if (resource === 'account' && operation === 'getBalance') {
					outputs = [await getBalance.call(this, i)];
				} else if (resource === 'account' && operation === 'estimateCost') {
					outputs = [await estimateCost.call(this, i)];
				} else if (resource === 'batch' && operation === 'create') {
					outputs = [await createBatch.call(this, i)];
				} else if (resource === 'batch' && operation === 'get') {
					outputs = [await getBatch.call(this, i)];
				} else if (resource === 'batch' && operation === 'getAll') {
					outputs = await getBatches.call(this, i);
				} else if (resource === 'batch' && operation === 'cancel') {
					outputs = [await cancelBatch.call(this, i)];
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`The operation "${operation}" is not supported for "${resource}"`,
						{ itemIndex: i },
					);
				}

				const binaryField = outputs.some((o) => o.file)
					? (this.getNodeParameter('binaryPropertyName', i, 'data') as string)
					: '';
				for (const output of outputs) {
					const item: INodeExecutionData = { json: output.json, pairedItem: { item: i } };
					if (output.file) {
						item.binary = {
							[binaryField]: await this.helpers.prepareBinaryData(
								output.file.data,
								fileName(output.file.stem, output.file.mimeType),
								output.file.mimeType,
							),
						};
					}
					returnData.push(item);
				}
				if (!hinted && resource !== 'model' && resource !== 'account') {
					for (const output of outputs) {
						hinted = await addPlanHint.call(this, output.json, i);
						if (hinted) break;
					}
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				// Both constructors hand back an error that is already of their class unchanged,
				// so the messages built in transport.ts survive; anything else is a request fault.
				if (error instanceof NodeOperationError) {
					throw new NodeOperationError(this.getNode(), error, { itemIndex: i });
				}
				throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
			}
		}

		return [returnData];
	}
}

/** The chosen model, or undefined to let GenMagic pick. Version 1 nodes share one `model` parameter (see modelFields). */
function chosenModel(this: IExecuteFunctions, i: number, name: ModelParameter): string | undefined {
	const parameter = this.getNode().typeVersion >= 2 ? name : 'model';
	const model = String(this.getNodeParameter(parameter, i, AUTO_MODEL) ?? '').trim();
	return model && model !== AUTO_MODEL ? model : undefined;
}

function prompt(this: IExecuteFunctions, i: number, name: string, label: string): string {
	const value = String(this.getNodeParameter(name, i, '') ?? '').trim();
	if (!value)
		throw new NodeOperationError(this.getNode(), `${label} is required`, { itemIndex: i });
	return value;
}

function wantsFile(this: IExecuteFunctions, i: number): boolean {
	return this.getNodeParameter('downloadFile', i, true) as boolean;
}

/** A generated file as an output, or the URL alone with the reason it was not attached. */
async function withFile(
	this: IExecuteFunctions,
	json: IDataObject,
	url: string | undefined,
	stem: string,
	download: boolean,
): Promise<Output> {
	if (!download || !url) return { json };
	const file = await downloadFile.call(this, url);
	if ('error' in file) return { json: { ...json, file_error: `Not attached: ${file.error}` } };
	return { json, file: { ...file, stem } };
}

/** The image option of a request: a binary field sent inline as a data URL, else a URL as given. */
async function imageInput(
	this: IExecuteFunctions,
	i: number,
	field: unknown,
	url: unknown,
	what: string,
): Promise<string | undefined> {
	const name = String(field ?? '').trim();
	if (name) {
		const binary = this.helpers.assertBinaryData(i, name);
		if (!binary.mimeType?.startsWith('image/')) {
			throw new NodeOperationError(
				this.getNode(),
				`The ${what} in field "${name}" is not an image (it is ${binary.mimeType || 'unknown'})`,
				{ itemIndex: i },
			);
		}
		const buffer = await this.helpers.getBinaryDataBuffer(i, name);
		if (buffer.length > MAX_REFERENCE_BYTES) {
			throw new NodeOperationError(this.getNode(), `The ${what} is larger than 10 MB`, { itemIndex: i });
		}
		return `data:${binary.mimeType};base64,${buffer.toString('base64')}`;
	}
	return String(url ?? '').trim() || undefined;
}

/** A comma- or line-separated list option, as its trimmed entries. */
function listOf(value: unknown): string[] {
	return String(value ?? '')
		.split(/[\n,]/)
		.map((entry) => entry.trim())
		.filter(Boolean);
}

/** The image operation's reference images, in order: the binary fields, then the URLs (each option comma-separated). */
async function referenceImages(
	this: IExecuteFunctions,
	i: number,
	options: IDataObject,
): Promise<string[]> {
	return [
		...(await Promise.all(
			listOf(options.referenceImageField).map(
				async (field) => (await imageInput.call(this, i, field, '', 'reference image')) as string,
			),
		)),
		...listOf(options.referenceImageUrl),
	];
}

/** The customer of the user's own that a result is for, and the most it may cost, as the API names them. */
function forCustomer(this: IExecuteFunctions, i: number): IDataObject {
	const { customer, maxCostCents } = this.getNodeParameter('forCustomer', i, {}) as IDataObject;
	const id = typeof customer === 'number' ? String(customer) : typeof customer === 'string' ? customer.trim() : '';
	return {
		...(id ? { customer: id } : {}),
		...(typeof maxCostCents === 'number' && maxCostCents > 0 ? { max_cost_cents: maxCostCents } : {}),
	};
}

/** Loop iterations can send different work at the same item index. A new execution
 * needs an explicit order reference if it is retrying a previous execution. */
function idempotencyKeyFor(this: IExecuteFunctions, i: number, operation: string): string {
	const collection = this.getNodeParameter('forCustomer', i, {}) as IDataObject;
	const custom = typeof collection.idempotencyKey === 'string' ? collection.idempotencyKey.trim() : '';
	if (custom) {
		if (!/^[!-~]{1,255}$/.test(custom)) {
			throw new NodeOperationError(this.getNode(), 'Use up to 255 printable ASCII characters without spaces for the idempotency key', { itemIndex: i });
		}
		return custom;
	}
	const execution = this.getExecutionId?.();
	const node = this.getNode().id;
	const iteration = this.getWorkflowDataProxy?.(i).$runIndex;
	if (execution && node && typeof iteration === 'number') {
		return `n8n-${execution}-${node}-${iteration}-${i}-${operation}`;
	}
	return `n8n-run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${i}-${operation}`;
}

async function generateImage(this: IExecuteFunctions, i: number): Promise<Output[]> {
	const options = this.getNodeParameter('options', i, {}) as IDataObject;
	const body: IDataObject = { prompt: prompt.call(this, i, 'prompt', 'A prompt'), ...forCustomer.call(this, i) };
	const model = chosenModel.call(this, i, 'imageModel');
	if (model) body.model = model;
	if (options.size) body.size = options.size;
	if (options.type === 'logo') body.type = 'logo';
	if (typeof options.n === 'number' && options.n > 1) body.n = Math.min(Math.floor(options.n), 4);
	// One reference is the picture to edit; several go as a list the model follows together (the API's `image`).
	const references = await referenceImages.call(this, i, options);
	if (references.length) body.image = references.length === 1 ? references[0] : references;

	const { body: result, headers } = await genMagicRequest.call(
		this,
		'POST',
		'/api/v1/images/generations',
		{
			body,
			itemIndex: i,
			idempotencyKey: idempotencyKeyFor.call(this, i, 'image'),
		},
	);
	const data = (result as { data?: unknown } | null)?.data;
	const images = (Array.isArray(data) ? data : []) as Array<{ url?: string; b64_json?: string }>;
	if (images.length === 0) {
		throw new NodeApiError(this.getNode(), result as JsonObject, {
			message: 'GenMagic returned no image',
			itemIndex: i,
		});
	}

	const download = wantsFile.call(this, i);
	const cost = metering(headers);
	const outputs: Output[] = [];
	for (const [index, image] of images.entries()) {
		const url =
			image.url ?? (image.b64_json ? `data:image/png;base64,${image.b64_json}` : undefined);
		const json: IDataObject = {
			// A data URL is returned as the file, not repeated in the JSON.
			url: url && !url.startsWith('data:') ? url : null,
			model: model ?? AUTO_MODEL,
			index,
			...cost,
		};
		outputs.push(await withFile.call(this, json, url, `genmagic-image-${index + 1}`, download));
	}
	return outputs;
}

const REMOVE_BACKGROUND_MODEL = 'recraft/remove-background';

async function removeBackground(this: IExecuteFunctions, i: number): Promise<Output> {
	const field = this.getNodeParameter('imageField', i, '');
	const url = this.getNodeParameter('imageUrl', i, '');
	const image = await imageInput.call(this, i, field, url, 'image');
	if (!image) {
		throw new NodeOperationError(this.getNode(), 'An image (binary field or URL) is required', {
			itemIndex: i,
		});
	}

	const { body: result, headers } = await genMagicRequest.call(
		this,
		'POST',
		'/api/v1/images/generations',
		{
			body: { model: REMOVE_BACKGROUND_MODEL, image, ...forCustomer.call(this, i) },
			itemIndex: i,
			idempotencyKey: idempotencyKeyFor.call(this, i, 'remove-bg'),
		},
	);
	const data = (result as { data?: unknown } | null)?.data;
	const images = (Array.isArray(data) ? data : []) as Array<{ url?: string; b64_json?: string }>;
	const first = images[0];
	if (!first) {
		throw new NodeApiError(this.getNode(), result as JsonObject, {
			message: 'GenMagic returned no image',
			itemIndex: i,
		});
	}

	const outputUrl =
		first.url ?? (first.b64_json ? `data:image/webp;base64,${first.b64_json}` : undefined);
	const json: IDataObject = {
		url: outputUrl && !outputUrl.startsWith('data:') ? outputUrl : null,
		model: REMOVE_BACKGROUND_MODEL,
		...metering(headers),
	};
	return withFile.call(this, json, outputUrl, 'genmagic-cutout', wantsFile.call(this, i));
}

async function generateVideo(this: IExecuteFunctions, i: number): Promise<Output> {
	const options = this.getNodeParameter('options', i, {}) as IDataObject;
	const body: IDataObject = { prompt: prompt.call(this, i, 'prompt', 'A prompt'), ...forCustomer.call(this, i) };
	const model = chosenModel.call(this, i, 'videoModel');
	if (model) body.model = model;
	if (options.aspect_ratio) body.aspect_ratio = options.aspect_ratio;
	if (typeof options.duration === 'number' && options.duration > 0)
		body.duration = Math.round(options.duration);
	if (typeof options.resolution === 'string' && options.resolution.trim()) {
		body.resolution = options.resolution.trim();
	}
	if (typeof options.generate_audio === 'boolean') body.generate_audio = options.generate_audio;
	// Talking-photo models: the voice that says the prompt (ignored by other models).
	if (typeof options.voice === 'string' && options.voice.trim()) body.voice = options.voice.trim();
	const opening = await imageInput.call(this, i, options.openingImageField, options.openingImageUrl, 'opening image');
	if (opening) body.image = opening;
	// The picture the clip ends on, with the opening image as its start (models whose frame_images include last_frame).
	const end = await imageInput.call(this, i, options.endImageField, options.endImageUrl, 'end image');
	if (end) body.last_frame = end;
	const references = [
		...(await Promise.all(
			listOf(options.referenceImageFields).map(
				async (field) => (await imageInput.call(this, i, field, '', 'reference image')) as string,
			),
		)),
		...listOf(options.referenceImageUrls),
	];
	if (references.length) body.references = references;

	const { body: created } = await genMagicRequest.call(this, 'POST', '/api/v1/videos', {
		body,
		timeout: 60_000,
		itemIndex: i,
		idempotencyKey: idempotencyKeyFor.call(this, i, 'video'),
	});
	const job = created as IDataObject;
	const id = typeof job.id === 'string' ? job.id : '';
	if (!id) {
		throw new NodeApiError(this.getNode(), job as JsonObject, {
			message: 'GenMagic did not return a video job ID',
			itemIndex: i,
		});
	}

	// What GenMagic made different from the options, in words: a length or size the model does not make becomes its closest.
	const note: IDataObject = typeof job.note === 'string' && job.note ? { note: job.note } : {};
	if (!(this.getNodeParameter('waitForCompletion', i, true) as boolean)) {
		return {
			json: { id, status: job.status ?? 'queued', model: job.model ?? model ?? AUTO_MODEL, ...note },
		};
	}

	const maxWaitMs = Math.max(10, this.getNodeParameter('maxWaitTime', i, 600) as number) * 1000;
	const { job: current, headers } = await waitForVideo.call(this, i, id, job, maxWaitMs);

	if (current.status === 'failed') {
		throw new NodeOperationError(this.getNode(), 'The video could not be generated', {
			description: `${String(current.error ?? 'The render failed')}. Nothing was billed for it.`,
			itemIndex: i,
		});
	}
	if (current.status !== 'completed') {
		return {
			json: {
				id,
				status: current.status ?? 'processing',
				model: current.model ?? job.model ?? model ?? AUTO_MODEL,
				message: `Still rendering after ${Math.round(maxWaitMs / 1000)} seconds. Fetch it later with Video > Get and this ID; it is billed once, when it completes.`,
				...note,
			},
		};
	}
	const output = await videoOutput.call(this, i, current, headers);
	return { ...output, json: { ...output.json, ...note } };
}

async function getVideo(this: IExecuteFunctions, i: number): Promise<Output> {
	const id = prompt.call(this, i, 'videoId', 'A video ID');
	const { body, headers } = await genMagicRequest.call(
		this,
		'GET',
		`/api/v1/videos/${encodeURIComponent(id)}`,
		{
			timeout: 60_000,
			itemIndex: i,
		},
	);
	const job = body as IDataObject;
	if (job.status !== 'completed') return { json: job };
	return await videoOutput.call(this, i, job, headers);
}

async function videoOutput(
	this: IExecuteFunctions,
	i: number,
	job: IDataObject,
	headers: IDataObject,
): Promise<Output> {
	const url = typeof job.url === 'string' ? job.url : undefined;
	const cents = typeof job.cost_cents === 'number' ? job.cost_cents : undefined;
	const json: IDataObject = {
		id: job.id,
		status: job.status,
		model: job.model,
		url: url ?? null,
		// A finished short comes with the words for its post.
		...(typeof job.script === 'string'
			? { title: job.title ?? null, script: job.script, language: job.language ?? null, duration: job.duration ?? null }
			: {}),
		...(cents !== undefined ? { cost_usd: Math.round(cents * 10_000) / 1_000_000 } : {}),
		...metering(headers),
	};
	return await withFile.call(
		this,
		json,
		url,
		`genmagic-video-${String(job.id ?? 'clip')}`,
		wantsFile.call(this, i),
	);
}

async function generateAudio(
	this: IExecuteFunctions,
	i: number,
	kind: 'speech' | 'music',
): Promise<Output> {
	const model = chosenModel.call(this, i, kind === 'speech' ? 'speechModel' : 'musicModel');
	let body: IDataObject;
	if (kind === 'speech') {
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		body = { input: prompt.call(this, i, 'input', 'The text to speak') };
		if (typeof options.voice === 'string' && options.voice.trim())
			body.voice = options.voice.trim();
	} else {
		body = { prompt: prompt.call(this, i, 'prompt', 'A prompt') };
	}
	if (model) body.model = model;
	Object.assign(body, forCustomer.call(this, i));

	const { body: audio, headers } = await genMagicRequest.call(
		this,
		'POST',
		`/api/v1/audio/${kind}`,
		{
			body,
			expectFile: true,
			timeout: 300_000,
			itemIndex: i,
			idempotencyKey: idempotencyKeyFor.call(this, i, kind),
		},
	);
	const data = Buffer.from(audio as Buffer);
	if (data.length === 0) {
		throw new NodeApiError(this.getNode(), {} as JsonObject, {
			message: 'GenMagic returned no audio',
			itemIndex: i,
		});
	}
	const mime = mimeType(header(headers, 'content-type'), 'audio/mpeg');
	return {
		json: {
			url: header(headers, 'x-media-url') ?? null,
			model: model ?? AUTO_MODEL,
			...metering(headers),
		},
		file: { data, mimeType: mime, stem: `genmagic-${kind}` },
	};
}

async function generateText(this: IExecuteFunctions, i: number): Promise<Output> {
	const options = this.getNodeParameter('options', i, {}) as IDataObject;
	const body: IDataObject = { prompt: prompt.call(this, i, 'prompt', 'A prompt'), ...forCustomer.call(this, i) };
	const model = chosenModel.call(this, i, 'textModel');
	if (model) body.model = model;
	if (typeof options.type === 'string' && options.type !== 'text') body.type = options.type;
	if (typeof options.system === 'string' && options.system.trim())
		body.system = options.system.trim();

	const { body: result, headers } = await genMagicRequest.call(this, 'POST', '/api/v1/text', {
		body,
		timeout: 300_000,
		itemIndex: i,
		idempotencyKey: idempotencyKeyFor.call(this, i, 'text'),
	});
	const text = result as IDataObject;
	return {
		json: {
			text: text.text ?? '',
			model: text.model ?? model ?? AUTO_MODEL,
			...(text.type ? { type: text.type } : {}),
			...(text.usage ? { usage: text.usage } : {}),
			...metering(headers),
		},
	};
}

async function getModels(this: IExecuteFunctions, i: number): Promise<Output[]> {
	const category = this.getNodeParameter('category', i, 'all') as string;
	const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
	const qs: IDataObject = {};
	if (category !== 'all') qs.category = category;
	if (typeof filters.search === 'string' && filters.search.trim())
		qs.search = filters.search.trim();
	if (typeof filters.capability === 'string' && filters.capability)
		qs.capability = filters.capability;

	const { body } = await genMagicRequest.call(this, 'GET', '/api/v1/models', {
		qs,
		timeout: 30_000,
		itemIndex: i,
	});
	const data = (body as { data?: unknown } | null)?.data;
	let models = (Array.isArray(data) ? data : []) as IDataObject[];
	if (!(this.getNodeParameter('returnAll', i, false) as boolean)) {
		models = models.slice(0, this.getNodeParameter('limit', i, 50) as number);
	}
	return models.map((json) => ({ json }));
}

async function getBalance(this: IExecuteFunctions, i: number): Promise<Output> {
	const { body } = await genMagicRequest.call(this, 'GET', '/api/v1/usage', {
		timeout: 30_000,
		itemIndex: i,
	});
	return { json: body as IDataObject };
}

async function estimateCost(this: IExecuteFunctions, i: number): Promise<Output> {
	const model = prompt.call(this, i, 'estimateModel', 'A model ID');
	const options = this.getNodeParameter('estimateOptions', i, {}) as IDataObject;
	const body: IDataObject = { model };
	if (typeof options.count === 'number' && options.count > 0) body.count = Math.floor(options.count);
	if (typeof options.duration === 'number' && options.duration > 0) body.duration = Math.round(options.duration);
	if (typeof options.resolution === 'string' && options.resolution.trim()) body.resolution = options.resolution.trim();
	if (typeof options.size === 'string' && options.size.trim()) body.size = options.size.trim();
	if (typeof options.generate_audio === 'boolean') body.generate_audio = options.generate_audio;
	if (typeof options.max_cost_cents === 'number' && options.max_cost_cents > 0) {
		body.max_cost_cents = options.max_cost_cents;
	}
	const { body: result } = await genMagicRequest.call(this, 'POST', '/api/v1/estimate', {
		body,
		timeout: 30_000,
		itemIndex: i,
	});
	return { json: result as IDataObject };
}

/** One finished narrated video from an idea or a script (POST /api/v1/shorts), with its title and script beside the file. */
async function createShort(this: IExecuteFunctions, i: number): Promise<Output> {
	const options = this.getNodeParameter('shortOptions', i, {}) as IDataObject;
	const body: IDataObject = {
		prompt: prompt.call(this, i, 'shortPrompt', 'An idea or a script'),
		...forCustomer.call(this, i),
	};
	for (const name of ['aspect_ratio', 'language', 'music', 'resolution', 'video_model', 'voice', 'webhook_url']) {
		const value = options[name];
		if (typeof value === 'string' && value.trim()) body[name] = value.trim();
	}
	if (typeof options.duration === 'number' && options.duration > 0) body.duration = Math.round(options.duration);
	if (typeof options.captions === 'boolean') body.captions = options.captions;
	const images = listOf(options.imageUrls);
	if (images.length) body.images = images;

	const { body: created } = await genMagicRequest.call(this, 'POST', '/api/v1/shorts', {
		body,
		timeout: 120_000,
		itemIndex: i,
		idempotencyKey: idempotencyKeyFor.call(this, i, 'short'),
	});
	const job = created as IDataObject;
	const id = typeof job.id === 'string' ? job.id : '';
	if (!id) {
		throw new NodeApiError(this.getNode(), job as JsonObject, {
			message: 'GenMagic did not return an ID for the short',
			itemIndex: i,
		});
	}
	if (!(this.getNodeParameter('waitForCompletion', i, true) as boolean)) return { json: job };

	const maxWaitMs = Math.max(10, this.getNodeParameter('maxWaitTime', i, 1200) as number) * 1000;
	const deadline = Date.now() + maxWaitMs;
	let current: IDataObject = job;
	let headers: IDataObject = {};
	// It stands still for credit or for the account, and a workflow that waits would not say so.
	while (current.status === 'processing' && Date.now() < deadline) {
		await sleep(Math.min(VIDEO_POLL_MS, Math.max(0, deadline - Date.now())));
		({ body: current, headers } = (await genMagicRequest.call(
			this,
			'GET',
			`/api/v1/shorts/${encodeURIComponent(id)}`,
			{ timeout: 60_000, itemIndex: i },
		)) as { body: IDataObject; headers: IDataObject });
	}

	if (current.status === 'failed') {
		const why = (current.error as IDataObject | undefined)?.message;
		throw new NodeOperationError(this.getNode(), 'The short could not be made', {
			description: String(why ?? 'Making it failed'),
			itemIndex: i,
		});
	}
	if (current.status === 'waiting_for_credit' || current.status === 'waiting_for_account') {
		throw new NodeOperationError(
			this.getNode(),
			current.status === 'waiting_for_credit'
				? 'The short is waiting for credit'
				: 'Your GenMagic account needs your attention before the short can go on',
			{
				description:
					current.status === 'waiting_for_credit'
						? `Your balance does not cover the next scene. Add credit at ${anchor(PRICING_URL, 'genmagic.co/pricing')} within a day and the short goes on by itself. Then fetch it with Video > Get and the ID ${id}.`
						: `Open ${anchor(SETTINGS_URL, 'your GenMagic settings')}. The short then goes on by itself. Fetch it with Video > Get and the ID ${id}.`,
				itemIndex: i,
			},
		);
	}
	if (current.status !== 'completed') {
		return {
			json: {
				id,
				status: current.status ?? 'processing',
				...(current.title ? { title: current.title } : {}),
				message: `Not ready after ${Math.round(maxWaitMs / 1000)} seconds. It goes on by itself: fetch it later with Video > Get and this ID.`,
			},
		};
	}
	return await videoOutput.call(this, i, current, headers);
}

async function createStoryboard(this: IExecuteFunctions, i: number): Promise<Output> {
	const story = prompt.call(this, i, 'storyboardPrompt', 'A story or script');
	const options = this.getNodeParameter('storyboardOptions', i, {}) as IDataObject;
	const body: IDataObject = { prompt: story, ...forCustomer.call(this, i) };
	const images = listOf(options.imageUrls);
	if (images.length) body.images = images;
	if (typeof options.subject === 'string' && options.subject) body.subject = options.subject;
	if (typeof options.kind === 'string' && options.kind.trim()) body.kind = options.kind.trim();
	if (typeof options.scenes === 'number' && options.scenes > 0) body.scenes = options.scenes;
	if (typeof options.aspect_ratio === 'string' && options.aspect_ratio) body.aspect_ratio = options.aspect_ratio;
	if (typeof options.video_model === 'string' && options.video_model.trim()) {
		body.video_model = options.video_model.trim();
	}
	if (typeof options.duration === 'number' && options.duration > 0) body.duration = Math.round(options.duration);
	if (typeof options.resolution === 'string' && options.resolution.trim()) {
		body.resolution = options.resolution.trim();
	}
	const { body: result, headers } = await genMagicRequest.call(this, 'POST', '/api/v1/storyboards', {
		body,
		timeout: 180_000,
		itemIndex: i,
		idempotencyKey: idempotencyKeyFor.call(this, i, 'storyboard'),
	});
	return { json: { ...(result as IDataObject), ...metering(headers) } };
}

/** A finished video changed by a sentence, and by pictures of the person, product or clothes to put into it. */
async function editVideo(this: IExecuteFunctions, i: number): Promise<Output> {
	const options = this.getNodeParameter('editOptions', i, {}) as IDataObject;
	const body: IDataObject = {
		video: prompt.call(this, i, 'editVideoUrl', 'The address of a video'),
		prompt: prompt.call(this, i, 'editPrompt', 'What to change'),
		...forCustomer.call(this, i),
	};
	const pictures = [
		...(await Promise.all(
			listOf(options.pictureFields).map(
				async (field) => (await imageInput.call(this, i, field, '', 'picture')) as string,
			),
		)),
		...listOf(options.pictureUrls),
	];
	if (pictures.length) body.references = pictures;
	// Without a model GenMagic runs the editor that follows pictures when there are any, else the one that follows words.
	if (typeof options.model === 'string' && options.model.trim()) body.model = options.model.trim();
	if (typeof options.duration === 'number' && options.duration > 0) body.duration = Math.round(options.duration);

	const { body: created } = await genMagicRequest.call(this, 'POST', '/api/v1/videos', {
		body,
		// GenMagic fetches a video of up to 100 MB before it answers.
		timeout: 120_000,
		itemIndex: i,
		idempotencyKey: idempotencyKeyFor.call(this, i, 'video-edit'),
	});
	const job = created as IDataObject;
	const id = typeof job.id === 'string' ? job.id : '';
	if (!id) {
		throw new NodeApiError(this.getNode(), job as JsonObject, {
			message: 'GenMagic did not return a video job ID',
			itemIndex: i,
		});
	}
	if (!(this.getNodeParameter('waitForCompletion', i, true) as boolean)) {
		return { json: { id, status: job.status ?? 'queued', model: job.model } };
	}

	const maxWaitMs = Math.max(10, this.getNodeParameter('maxWaitTime', i, 900) as number) * 1000;
	const { job: current, headers } = await waitForVideo.call(this, i, id, job, maxWaitMs);
	if (current.status === 'failed') {
		throw new NodeOperationError(this.getNode(), 'The video could not be changed', {
			description: `${String(current.error ?? 'The edit failed')}. Nothing was billed for it.`,
			itemIndex: i,
		});
	}
	if (current.status !== 'completed') {
		return {
			json: {
				id,
				status: current.status ?? 'processing',
				model: current.model ?? job.model,
				message: `Still working after ${Math.round(maxWaitMs / 1000)} seconds. Fetch it later with Video > Get and this ID; it is billed once, when it completes.`,
			},
		};
	}
	return await videoOutput.call(this, i, current, headers);
}

/** Read a video job until it is finished or the wait is over. */
async function waitForVideo(
	this: IExecuteFunctions,
	i: number,
	id: string,
	started: IDataObject,
	maxWaitMs: number,
): Promise<{ job: IDataObject; headers: IDataObject }> {
	const deadline = Date.now() + maxWaitMs;
	let job = started;
	let headers: IDataObject = {};
	while (job.status !== 'completed' && job.status !== 'failed' && Date.now() < deadline) {
		await sleep(Math.min(VIDEO_POLL_MS, Math.max(0, deadline - Date.now())));
		({ body: job, headers } = (await genMagicRequest.call(
			this,
			'GET',
			`/api/v1/videos/${encodeURIComponent(id)}`,
			{ timeout: 60_000, itemIndex: i },
		)) as { body: IDataObject; headers: IDataObject });
	}
	return { job, headers };
}

async function joinVideos(this: IExecuteFunctions, i: number): Promise<Output> {
	const source = this.getNodeParameter('joinSource', i, 'batch') as 'batch' | 'videos';
	const options = this.getNodeParameter('joinOptions', i, {}) as IDataObject;
	const body: IDataObject = { ...forCustomer.call(this, i) };
	if (source === 'batch') {
		body.batch = prompt.call(this, i, 'joinBatchId', 'A batch ID');
	} else {
		const videos = listOf(this.getNodeParameter('joinVideos', i, ''));
		if (!videos.length) {
			throw new NodeOperationError(this.getNode(), 'At least one clip ID or URL is required', { itemIndex: i });
		}
		body.videos = videos;
	}
	if (typeof options.audio_url === 'string' && options.audio_url.trim()) body.audio_url = options.audio_url.trim();
	if (typeof options.audio_volume === 'number') body.audio_volume = options.audio_volume;
	if (typeof options.clip_volume === 'number') body.clip_volume = options.clip_volume;
	if (typeof options.webhook_url === 'string' && options.webhook_url.trim()) body.webhook_url = options.webhook_url.trim();

	const { body: created } = await genMagicRequest.call(this, 'POST', '/api/v1/videos/join', {
		body,
		timeout: 60_000,
		itemIndex: i,
		idempotencyKey: idempotencyKeyFor.call(this, i, 'video-join'),
	});
	const job = created as IDataObject;
	const id = typeof job.id === 'string' ? job.id : '';
	if (!id) {
		throw new NodeApiError(this.getNode(), job as JsonObject, {
			message: 'GenMagic did not return a join job ID',
			itemIndex: i,
		});
	}
	if (!(this.getNodeParameter('waitForCompletion', i, true) as boolean)) {
		return { json: job };
	}

	const maxWaitMs = Math.max(10, this.getNodeParameter('maxWaitTime', i, 600) as number) * 1000;
	const { job: current, headers } = await waitForVideo.call(this, i, id, job, maxWaitMs);
	if (current.status === 'failed') {
		throw new NodeOperationError(this.getNode(), 'Could not join the clips', {
			description: String(current.error ?? 'Joining failed'),
			itemIndex: i,
		});
	}
	if (current.status !== 'completed') {
		return {
			json: {
				...current,
				id,
				message: `Still joining after ${Math.round(maxWaitMs / 1000)} seconds. Fetch it later with Video > Get and this ID.`,
			},
		};
	}
	return await videoOutput.call(this, i, current, headers);
}

async function getModel(this: IExecuteFunctions, i: number): Promise<Output> {
	const id = prompt.call(this, i, 'modelId', 'A model ID');
	// Model IDs contain a slash (vendor/model), which the API reads as part of the path.
	const path = id.split('/').map(encodeURIComponent).join('/');
	const { body } = await genMagicRequest.call(this, 'GET', `/api/v1/models/${path}`, {
		timeout: 30_000,
		itemIndex: i,
	});
	return { json: body as IDataObject };
}

function parseBatchItems(this: IExecuteFunctions, i: number): IDataObject[] {
	const raw = this.getNodeParameter('itemsJson', i);
	let parsed: unknown = raw;
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (!trimmed) {
			throw new NodeOperationError(this.getNode(), 'Items (JSON) is required', { itemIndex: i });
		}
		try {
			parsed = JSON.parse(trimmed);
		} catch (error) {
			throw new NodeOperationError(
				this.getNode(),
				`Items (JSON) must be valid JSON: ${(error as Error).message}`,
				{ itemIndex: i },
			);
		}
	}
	if (!Array.isArray(parsed) || parsed.length === 0) {
		throw new NodeOperationError(
			this.getNode(),
			'Items (JSON) must be a non-empty JSON array of item objects',
			{ itemIndex: i },
		);
	}
	return parsed as IDataObject[];
}

function isBatchTerminal(status: unknown): boolean {
	return (
		status === 'completed' ||
		status === 'cancelled' ||
		status === 'waiting_for_credit' ||
		status === 'waiting_for_account'
	);
}

async function createBatch(this: IExecuteFunctions, i: number): Promise<Output> {
	const batchType = this.getNodeParameter('batchType', i, 'video') as 'video' | 'image';
	const items = parseBatchItems.call(this, i);
	const modelParam = batchType === 'video' ? 'batchVideoModel' : 'batchImageModel';
	const selectedModel = String(this.getNodeParameter(modelParam, i, AUTO_MODEL) ?? '').trim();
	const estimateOnly = this.getNodeParameter('estimateOnly', i, false) as boolean;
	const options = this.getNodeParameter('options', i, {}) as IDataObject;

	const body: IDataObject = {
		type: batchType,
		items,
	};
	if (selectedModel && selectedModel !== AUTO_MODEL) body.model = selectedModel;
	if (estimateOnly) body.estimate_only = true;
	if (typeof options.name === 'string' && options.name.trim()) body.name = options.name.trim();
	if (typeof options.style === 'string' && options.style.trim()) body.style = options.style.trim();
	if (typeof options.aspect_ratio === 'string' && options.aspect_ratio) {
		body.aspect_ratio = options.aspect_ratio;
	}
	if (batchType === 'video') {
		if (typeof options.duration === 'number') body.duration = options.duration;
		if (typeof options.generate_audio === 'boolean') body.generate_audio = options.generate_audio;
		if (typeof options.resolution === 'string' && options.resolution.trim()) {
			body.resolution = options.resolution.trim();
		}
		if (typeof options.picture_model === 'string' && options.picture_model.trim()) {
			body.picture_model = options.picture_model.trim();
		}
	}
	if (typeof options.max_total_cents === 'number' && options.max_total_cents > 0) {
		body.max_total_cents = options.max_total_cents;
	}
	if (typeof options.webhook_url === 'string' && options.webhook_url.trim()) {
		body.webhook_url = options.webhook_url.trim();
	}

	const { body: created } = await genMagicRequest.call(this, 'POST', '/api/v1/batches', {
		body,
		timeout: 60_000,
		itemIndex: i,
		...(estimateOnly ? {} : { idempotencyKey: idempotencyKeyFor.call(this, i, 'batch') }),
	});
	const batch = created as IDataObject;
	if (estimateOnly || !(this.getNodeParameter('waitForCompletion', i, false) as boolean)) {
		return { json: batch };
	}

	const id = String(batch.id ?? '').trim();
	if (!id || isBatchTerminal(batch.status)) return { json: batch };

	const maxWaitMs = (this.getNodeParameter('maxWaitTime', i, 900) as number) * 1000;
	const deadline = Date.now() + maxWaitMs;
	let current = batch;
	while (!isBatchTerminal(current.status) && Date.now() < deadline) {
		await sleep(Math.min(BATCH_POLL_MS, Math.max(0, deadline - Date.now())));
		const poll = await genMagicRequest.call(
			this,
			'GET',
			`/api/v1/batches/${encodeURIComponent(id)}`,
			{ timeout: 60_000, itemIndex: i },
		);
		current = poll.body as IDataObject;
	}
	if (!isBatchTerminal(current.status)) {
		return {
			json: {
				...current,
				message: `Still processing after ${Math.round(maxWaitMs / 1000)} seconds. Fetch it later with Batch > Get and this ID.`,
			},
		};
	}
	return { json: current };
}

async function getBatch(this: IExecuteFunctions, i: number): Promise<Output> {
	const id = prompt.call(this, i, 'batchId', 'A batch ID');
	const { body } = await genMagicRequest.call(
		this,
		'GET',
		`/api/v1/batches/${encodeURIComponent(id)}`,
		{ timeout: 60_000, itemIndex: i },
	);
	return { json: body as IDataObject };
}

async function getBatches(this: IExecuteFunctions, i: number): Promise<Output[]> {
	const limit = this.getNodeParameter('limit', i, 20) as number;
	const { body } = await genMagicRequest.call(this, 'GET', '/api/v1/batches', {
		qs: { limit },
		timeout: 30_000,
		itemIndex: i,
	});
	const data = (body as { data?: unknown } | null)?.data;
	return ((Array.isArray(data) ? data : []) as IDataObject[]).map((json) => ({ json }));
}

async function cancelBatch(this: IExecuteFunctions, i: number): Promise<Output> {
	const id = prompt.call(this, i, 'batchId', 'A batch ID');
	const { body } = await genMagicRequest.call(
		this,
		'POST',
		`/api/v1/batches/${encodeURIComponent(id)}/cancel`,
		{ timeout: 30_000, itemIndex: i },
	);
	return { json: body as IDataObject };
}
