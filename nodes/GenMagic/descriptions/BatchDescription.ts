import type { INodeProperties } from 'n8n-workflow';

import { videoRowFields } from './VideoRowsDescription';
import { AUTO_MODEL } from '../models';

const create = { resource: ['batch'], operation: ['create'] };
const getAll = { resource: ['batch'], operation: ['getAll'] };

export const batchOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['batch'] } },
		options: [
			{
				name: 'Cancel',
				value: 'cancel',
				description: 'Stop remaining queued items in a batch',
				action: 'Cancel a batch',
			},
			{
				name: 'Compare Video Costs',
				value: 'compareVideoRows',
				description: 'Price all input rows together on three video models without a key or a render',
				action: 'Compare video costs for input rows',
			},
			{
				name: 'Create',
				value: 'create',
				description: 'Create or estimate a batch of up to 12 videos or images (100 after a top-up or with a plan) in one request',
				action: 'Create a batch',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a batch by ID with counts, cost, and every finished item URL',
				action: 'Get a batch',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List recent batches, newest first',
				action: 'Get many batches',
			},
			{
				name: 'Make Videos From Rows',
				value: 'makeVideoRows',
				description: 'Check the account price or start the first row, the rest or all rows under a spend limit',
				action: 'Make videos from input rows',
			},
		],
		default: 'create',
	},
];

export const batchFields: INodeProperties[] = [
	...videoRowFields,
	{
		displayName: 'Media Type',
		name: 'batchType',
		type: 'options',
		options: [
			{ name: 'Image', value: 'image' },
			{ name: 'Video', value: 'video' },
		],
		default: 'video',
		description: 'Whether every item in this batch makes a video clip or an image',
		displayOptions: { show: create },
	},
	{
		displayName: 'Items (JSON)',
		name: 'itemsJson',
		type: 'json',
		required: true,
		default: '[\n  { "custom_id": "item-1", "prompt": "Slow studio pan over a ceramic coffee mug in warm morning light" }\n]',
		description:
			'JSON array of items (1 to 12 before purchase, up to 100 after a top-up or with a plan). Each item needs a prompt, an image URL, or both, plus optional custom_id and picture_prompt.',
		displayOptions: { show: create },
	},
	{
		displayName: 'Model Name or ID',
		name: 'batchVideoModel',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getVideoModels' },
		default: AUTO_MODEL,
		description:
			'The text-to-video model to use for every clip in the batch, with its GenMagic price. Auto lets GenMagic pick. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: { show: { ...create, batchType: ['video'], '@version': [1, 2] } },
	},
	{
		displayName: 'Model Name or ID',
		name: 'batchImageModel',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getImageModels' },
		default: AUTO_MODEL,
		description:
			'The image model to use for every image in the batch, with its GenMagic price. Auto lets GenMagic pick. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: { show: { ...create, batchType: ['image'], '@version': [1, 2] } },
	},
	{
		displayName: 'Estimate Only',
		name: 'estimateOnly',
		type: 'boolean',
		default: false,
		description:
			'Whether to return the estimated total cost and balance coverage without starting any items or spending credit',
		displayOptions: { show: create },
	},
	{
		displayName: 'Wait for Completion',
		name: 'waitForCompletion',
		type: 'boolean',
		default: false,
		description:
			'Whether to poll until the batch finishes. Otherwise the node returns the batch ID immediately so Batch > Get or a webhook can read the results later.',
		displayOptions: { show: { ...create, estimateOnly: [false] } },
	},
	{
		displayName: 'Max Wait Time (Seconds)',
		name: 'maxWaitTime',
		type: 'number',
		typeOptions: { minValue: 15 },
		default: 900,
		description:
			'How long to wait for the batch to finish before returning its current status and batch ID for Batch > Get',
		displayOptions: { show: { ...create, estimateOnly: [false], waitForCompletion: [true] } },
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show: create },
		options: [
			{
				displayName: 'Aspect Ratio',
				name: 'aspect_ratio',
				type: 'options',
				options: [
					{ name: 'Landscape (16:9)', value: '16:9' },
					{ name: 'Portrait (9:16)', value: '9:16' },
					{ name: 'Square (1:1)', value: '1:1' },
				],
				default: '9:16',
				description: 'The shape of every clip or image in the batch',
			},
			{
				displayName: 'Batch Name',
				name: 'name',
				type: 'string',
				default: '',
				placeholder: 'e.g. Q1 Product Reels',
				description: 'Optional label shown in your GenMagic batch dashboard and history',
			},
			{
				displayName: 'Duration (Seconds)',
				name: 'duration',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 600 },
				default: 4,
				description: 'Video only: length of each clip in seconds',
			},
			{
				displayName: 'Generate Audio',
				name: 'generate_audio',
				type: 'boolean',
				default: false,
				description: 'Whether to generate sound with each clip on video models that support it',
			},
			{
				displayName: 'Maximum Total Cost (Cents)',
				name: 'max_total_cents',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 500,
				description: 'Refuse and start nothing if the whole batch estimate exceeds this amount in cents',
			},
			{
				displayName: 'Picture Model',
				name: 'picture_model',
				type: 'string',
				default: '',
				placeholder: 'e.g. black-forest-labs/flux-3-1-image',
				description: 'Video only: optional image model ID used for items that include picture_prompt',
			},
			{
				displayName: 'Resolution',
				name: 'resolution',
				type: 'string',
				default: '',
				placeholder: 'e.g. 720p',
				description: 'Video only: output resolution such as 480p, 720p, or 1080p',
			},
			{
				displayName: 'Style',
				name: 'style',
				type: 'string',
				typeOptions: { rows: 2 },
				default: '',
				placeholder: 'e.g. Clean studio lighting, subtle handheld camera movement',
				description: 'Shared camera, lighting, or visual direction applied to every item in the batch',
			},
			{
				displayName: 'Webhook URL',
				name: 'webhook_url',
				type: 'string',
				default: '',
				placeholder: 'https://your-n8n.example.com/webhook/genmagic-batch',
				description: 'Public HTTPS URL called once when the whole batch finishes',
			},
		],
	},
	{
		displayName: 'Batch ID',
		name: 'batchId',
		type: 'string',
		required: true,
		default: '',
		description: 'The batch ID returned by Batch > Create',
		displayOptions: { show: { resource: ['batch'], operation: ['get', 'cancel'] } },
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 100 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: { show: getAll },
	},
];
