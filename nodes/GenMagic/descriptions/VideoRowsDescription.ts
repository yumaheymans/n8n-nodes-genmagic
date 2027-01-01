import type { INodeProperties } from 'n8n-workflow';
import { KEY_LINK, PICKS } from '../videoRows';

const both = { resource: ['batch'], operation: ['compareVideoRows', 'makeVideoRows'] };
const compare = { resource: ['batch'], operation: ['compareVideoRows'] };
const make = { resource: ['batch'], operation: ['makeVideoRows'] };

export const videoRowFields: INodeProperties[] = [
	{
		displayName:
			'Connect 1 to 100 rows with a prompt column. This compares the whole list once. Only counts and settings leave n8n. No key or credit needed.',
		name: 'compareNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: compare },
	},
	{
		displayName: `Keep the same input rows and order. Check the price first, then approve one row before the rest. <a href="${KEY_LINK}" target="_blank">Get a key or add credit</a>.`,
		name: 'makeRowsNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: make },
	},
	{
		displayName: 'Prompt Column',
		name: 'rowPrompt',
		type: 'string',
		required: true,
		default: 'prompt',
		noDataExpression: true,
		displayOptions: { show: both },
		description: 'Column name containing the motion or scene description for each clip',
	},
	{
		displayName: 'ID Column',
		name: 'rowId',
		type: 'string',
		default: '',
		placeholder: 'e.g. sku',
		noDataExpression: true,
		displayOptions: { show: both },
		description:
			'Unique reference returned as custom_id. Leave empty to number rows in input order.',
	},
	{
		displayName: 'Opening Image Column',
		name: 'rowImage',
		type: 'string',
		default: '',
		placeholder: 'e.g. photo_url',
		noDataExpression: true,
		displayOptions: { show: both },
		description: 'Column with one public HTTPS photo URL per row. Leave empty for text to video.',
	},
	{
		displayName: 'Seconds per Clip',
		name: 'rowSeconds',
		type: 'options',
		default: 6,
		options: [
			{ name: '4', value: 4 },
			{ name: '6', value: 6 },
			{ name: '8', value: 8 },
		],
		noDataExpression: true,
		displayOptions: { show: both },
	},
	{
		displayName: 'Shape',
		name: 'rowAspect',
		type: 'options',
		default: '9:16',
		options: [
			{ name: 'Landscape (16:9)', value: '16:9' },
			{ name: 'Portrait (9:16)', value: '9:16' },
		],
		noDataExpression: true,
		displayOptions: { show: both },
	},
	{
		displayName: 'Generate Audio',
		name: 'rowSound',
		type: 'boolean',
		default: false,
		noDataExpression: true,
		displayOptions: { show: both },
		description: 'Whether to request sound for every 720p clip',
	},
	{
		displayName: 'Extra Takes to Budget For',
		name: 'rowRetakes',
		type: 'number',
		default: 0,
		typeOptions: { minValue: 0, maxValue: 100, numberPrecision: 0 },
		noDataExpression: true,
		displayOptions: { show: compare },
		description:
			'Optional allowance for additional successful renders. No extra takes are ordered.',
	},
	{
		displayName: 'Model',
		name: 'rowModel',
		type: 'options',
		options: PICKS,
		default: 'google/veo-3.1-lite',
		noDataExpression: true,
		displayOptions: { show: make },
	},
	{
		displayName: 'Rows to Make',
		name: 'rowScope',
		type: 'options',
		default: 'first',
		options: [
			{ name: 'First Row Only', value: 'first' },
			{ name: 'Remaining Rows (Skip First)', value: 'rest' },
			{ name: 'All Rows (Include First)', value: 'all' },
		],
		noDataExpression: true,
		displayOptions: { show: make },
	},
	{
		displayName: 'Start Rendering',
		name: 'rowStart',
		type: 'boolean',
		default: false,
		noDataExpression: true,
		displayOptions: { show: make },
		description:
			'Whether to spend credit on the selected rows. Leave off for a free check using the account balance.',
	},
	{
		displayName: 'Maximum for Selected Rows (Cents)',
		name: 'rowMaximum',
		type: 'number',
		default: 0,
		typeOptions: { minValue: 0, numberPrecision: 0 },
		noDataExpression: true,
		displayOptions: { show: { ...make, rowStart: [true] } },
		description: 'Set a positive total limit before starting. Zero blocks rendering.',
	},
	{
		displayName: 'Order ID',
		name: 'rowOrder',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. summer-launch-17',
		displayOptions: { show: { ...make, rowStart: [true] } },
		description:
			'Unique order reference. Reuse it for retries of the same rows within 24 hours. First and remaining rows are separate requests.',
	},
];
