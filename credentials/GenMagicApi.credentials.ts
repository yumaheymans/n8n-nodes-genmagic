import { PACKAGE_VERSION } from '../nodes/GenMagic/transport';
import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class GenMagicApi implements ICredentialType {
	name = 'genMagicApi';

	displayName = 'GenMagic API';

	icon: Icon = {
		light: 'file:../nodes/GenMagic/genmagic.svg',
		dark: 'file:../nodes/GenMagic/genmagic.dark.svg',
	};

	documentationUrl =
		'https://genmagic.co/get-api-key?utm_source=n8n&utm_medium=credential&utm_campaign=agent-platforms';

	// What GenMagic costs, said where a builder decides whether to start: n8n shows a credential's notice above its
	// fields, as HTML. The builders who buy usually add $5 in their first session, before or right after their first
	// run, on the same page that gives them the key.
	properties: INodeProperties[] = [
		{
			displayName:
				'<b>Pay as you go, no subscription.</b> A new GenMagic account gets a one-time $0.50 starter credit once its email is verified (one per person). After that, each run is paid from your GenMagic balance: top-ups start at $5 and are valid for 12 months. Each model dropdown shows the price, and every result says what it cost and what is left. <a href="https://genmagic.co/get-api-key?utm_source=n8n&utm_medium=credential&utm_campaign=agent-platforms" target="_blank">Get your API key</a>; the same page adds credit when you need it.',
			name: 'pricingNotice',
			type: 'notice',
			default: '',
		},
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'Your GenMagic API key. Create one for free at genmagic.co/get-api-key; generations are billed to your GenMagic balance.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	// Reading the balance spends nothing, so it is a free way to check the key. It names the node like every other
	// request (transport.ts), so GenMagic can tell a key saved in n8n from one used in someone's own code: without it the
	// test arrives as n8n's HTTP library (axios), which says nothing about where the key went.
	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://genmagic.co',
			url: '/api/v1/usage',
			method: 'GET',
			headers: { 'X-GenMagic-Client': `n8n-node/${PACKAGE_VERSION}` },
		},
	};
}
