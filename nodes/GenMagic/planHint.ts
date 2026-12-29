/**
 * The hint a builder sees in n8n's output pane after a run that leaves too little credit for the next one like it: the
 * offer GenMagic leads with for the account (its `lead`), either the monthly plan sized to what this run cost (about how
 * many runs a month it covers) or a one-off top-up (about how many more runs like it), and a link that opens a secure
 * checkout for the account (with no sign-in when the account never paid). It comes from GenMagic's
 * GET /api/v1/billing/offer, the same offer a refusal for credit carries, so the builder meets it while the workflow
 * still works, before a run stops on an empty balance.
 *
 * At most one hint per execution, only when the balance after the run is known and covers at most one more run like
 * it, and never at the cost of the run: if the offer cannot be read, the node's output is exactly what it was.
 */
import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';

import { anchor, genMagicRequest } from './transport';

/** The balance after a run, in runs like it: at or below this many, the hint is shown. */
const RUNS_LEFT_FOR_HINT = 1;

/** "$0.30", "$18", "$5". */
const usd = (value: number): string => (Number.isInteger(value) && value >= 1 ? `$${value}` : `$${value.toFixed(2)}`);

interface Offer {
	available?: boolean;
	plan?: { name?: string; price_usd?: number; credit_usd?: number };
	runs_per_month?: number | null;
	top_up_usd?: number;
	/** About how many runs like this one the one-off top-up covers. */
	top_up_runs?: number | null;
	/** What GenMagic's offer leads with for this account: the monthly plan, or the one-off top-up (`url` opens it). */
	lead?: 'plan' | 'top_up';
	url?: string;
	one_click?: boolean;
}

/** The run's cost and the balance left after it, from an output's metering fields, when both are known. */
export function runMetering(json: IDataObject): { cost: number; balance: number } | null {
	const cost = json.cost_usd;
	const balance = json.balance_usd;
	return typeof cost === 'number' && cost > 0 && typeof balance === 'number' && balance >= 0
		? { cost, balance }
		: null;
}

/** Whether a run that cost `cost` and left `balance` should show the hint. */
export function wantsHint(cost: number, balance: number): boolean {
	return Math.floor(balance / cost) <= RUNS_LEFT_FOR_HINT;
}

/** The hint's words as HTML (n8n renders hints as sanitized HTML), from GenMagic's offer. */
export function hintMessage(offer: Offer, cost: number, balance: number): string | null {
	const plan = offer.plan;
	if (
		!offer.available ||
		!offer.url ||
		!plan?.name ||
		typeof plan.price_usd !== 'number' ||
		typeof plan.credit_usd !== 'number'
	) {
		return null;
	}
	const left = Math.floor(balance / cost);
	const head = `Your GenMagic balance (${usd(balance)}) covers ${left === 0 ? 'no more runs' : 'one more run'} like this one (${usd(cost)}).`;
	const how = offer.one_click ? ' (a secure checkout for your account, no sign-in)' : '';
	// GenMagic says which offer leads for this account: the one-off top-up, with the plan one press away on its page.
	if (offer.lead === 'top_up' && typeof offer.top_up_usd === 'number') {
		const runs = offer.top_up_runs
			? ` (about ${offer.top_up_runs.toLocaleString('en-US')} more runs like this one)`
			: '';
		return `<b>${head}</b> To keep this workflow running, add ${usd(offer.top_up_usd)} once${runs}: no subscription, and you have 12 months to use the credit. ${anchor(offer.url, `Add ${usd(offer.top_up_usd)}`)}${how}.`;
	}
	const runs = offer.runs_per_month
		? `, about ${offer.runs_per_month.toLocaleString('en-US')} runs like this one`
		: '';
	const once = typeof offer.top_up_usd === 'number' ? ` or add ${usd(offer.top_up_usd)} once` : '';
	return `<b>${head}</b> To keep this workflow running: GenMagic ${plan.name} adds ${usd(plan.credit_usd)} of credit every month for ${usd(plan.price_usd)}${runs}. ${anchor(offer.url, `Start ${plan.name}${once}`)}${how}.`;
}

/** Adds the hint to this execution when the run's metering calls for it. Returns true once a hint was added. */
export async function addPlanHint(
	this: IExecuteFunctions,
	json: IDataObject,
	itemIndex: number,
): Promise<boolean> {
	const run = runMetering(json);
	if (!run || !wantsHint(run.cost, run.balance) || typeof this.addExecutionHints !== 'function') {
		return false;
	}
	try {
		const { body } = await genMagicRequest.call(this, 'GET', '/api/v1/billing/offer', {
			qs: { per_run_usd: run.cost },
			timeout: 15_000,
			itemIndex,
		});
		const message = hintMessage(body as Offer, run.cost, run.balance);
		if (!message) return false;
		this.addExecutionHints({ message, type: 'warning', location: 'outputPane' });
		return true;
	} catch {
		return false;
	}
}
