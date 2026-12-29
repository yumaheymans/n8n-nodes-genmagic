import type { INodeProperties } from 'n8n-workflow';

const estimate = { resource: ['account'], operation: ['estimateCost'] };

export const accountOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['account'] } },
		options: [
			{
				name: 'Estimate Cost',
				value: 'estimateCost',
				description: 'Get an upfront per-call and multi-run cost quote without spending credits',
				action: 'Estimate generation cost',
			},
			{
				name: 'Get Balance',
				value: 'getBalance',
				description: 'Get the credit balance and total spend of the API key',
				action: 'Get the account balance',
			},
		],
		default: 'getBalance',
	},
];

export const accountFields: INodeProperties[] = [
	{
		displayName: 'Model ID',
		name: 'estimateModel',
		type: 'string',
		required: true,
		default: 'google/veo-3.1-lite',
		placeholder: 'e.g. google/veo-3.1-lite, google/gemini-nano-banana-3, openai/gpt-audio-mini',
		description: 'The model ID to quote (from Model > Get Many)',
		displayOptions: { show: estimate },
	},
	{
		displayName: 'Options',
		name: 'estimateOptions',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show: estimate },
		options: [
			{
				displayName: 'Count',
				name: 'count',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 10000 },
				default: 1,
				description: 'Number of runs to quote together',
			},
			{
				displayName: 'Duration (Seconds)',
				name: 'duration',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 4,
				description: 'Clip duration in seconds (for video models)',
			},
			{
				displayName: 'Generate Audio',
				name: 'generate_audio',
				type: 'boolean',
				default: false,
				description: 'Whether to include generated sound in a video quote',
			},
			{
				displayName: 'Max Cost (Cents)',
				name: 'max_cost_cents',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 100,
				description: 'Optional per-call ceiling in US cents to check against',
			},
			{
				displayName: 'Resolution',
				name: 'resolution',
				type: 'string',
				default: '',
				placeholder: 'e.g. 720p, 1080p, 2K',
				description: 'Output resolution tier (for video or image models)',
			},
			{
				displayName: 'Size',
				name: 'size',
				type: 'string',
				default: '',
				placeholder: 'e.g. 1024x1024, 1792x1024',
				description: 'Output dimensions (for image models)',
			},
		],
	},
];
