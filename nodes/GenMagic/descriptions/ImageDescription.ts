import type { INodeProperties } from 'n8n-workflow';

import { fileFields, modelFields } from './shared';

const show = { resource: ['image'], operation: ['generate'] };
const removeBg = { resource: ['image'], operation: ['removeBackground'] };

export const imageOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['image'] } },
		options: [
			{
				name: 'Generate',
				value: 'generate',
				description: 'Generate an image from a prompt, or edit a reference image',
				action: 'Generate an image',
			},
			{
				name: 'Remove Background',
				value: 'removeBackground',
				description: 'Remove the background from an image and return a transparent cutout',
				action: 'Remove background from an image',
			},
		],
		default: 'generate',
	},
];

export const imageFields: INodeProperties[] = [
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		default: '',
		placeholder:
			'e.g. A product photo of a glass perfume bottle on wet black stone, soft rim light',
		description:
			'What the image should show, or the change to make when a reference image is given',
		displayOptions: { show },
	},
	...modelFields('imageModel', show, 'getImageModels', 'image'),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [
			{
				displayName: 'Image Type',
				name: 'type',
				type: 'options',
				options: [
					{ name: 'Image', value: 'image', description: 'A picture' },
					{ name: 'Logo', value: 'logo', description: 'A clean, simple brand mark' },
				],
				default: 'image',
				description: 'Whether to make a picture or steer the model toward a logo',
			},
			{
				displayName: 'Number of Images',
				name: 'n',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 4 },
				default: 1,
				description: 'How many images to generate (each is returned as its own item)',
			},
			{
				displayName: 'Reference Image URLs',
				name: 'referenceImageUrl',
				type: 'string',
				default: '',
				placeholder: 'e.g. https://example.com/photo.jpg',
				description:
					'Comma-separated https URLs of images to edit or follow, added after the reference image fields',
			},
			{
				displayName: 'Reference Images (Binary Fields)',
				name: 'referenceImageField',
				type: 'string',
				default: '',
				placeholder: 'e.g. data, or blueprint, hero, sidekick',
				description:
					'Comma-separated input binary fields with images (PNG, JPEG or WebP, up to 10 MB each). One is the picture to edit or restyle; several are references the model follows together, such as a layout and two characters: say in the prompt which is which, in the order given. Up to 16 with the URLs below, on models that take several (Nano Banana, Qwen Image and the like).',
			},
			{
				displayName: 'Size',
				name: 'size',
				type: 'options',
				options: [
					{ name: 'Landscape (1792x1024)', value: '1792x1024' },
					{ name: 'Portrait (1024x1792)', value: '1024x1792' },
					{ name: 'Square (1024x1024)', value: '1024x1024' },
				],
				default: '1024x1024',
				description: 'The shape of the image',
			},
		],
	},
	...fileFields(show, { optional: true }),
	{
		displayName: 'Image (Binary Field)',
		name: 'imageField',
		type: 'string',
		default: 'data',
		placeholder: 'e.g. data',
		description:
			'The input binary field holding the image (PNG, JPEG or WebP, up to 10 MB). Leave empty to use Image URL below.',
		displayOptions: { show: removeBg },
	},
	{
		displayName: 'Image URL',
		name: 'imageUrl',
		type: 'string',
		default: '',
		placeholder: 'https://example.com/product.jpg',
		description: 'An HTTPS image URL to cut out, used when Image (Binary Field) is empty',
		displayOptions: { show: removeBg },
	},
	...fileFields(removeBg, { optional: true }),
];
