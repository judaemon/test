import { createSignal, Show } from "solid-js";
import { toastError, toastSuccess } from "~/components/admin/ui";
import type { VoucherStatus } from "~/lib/voucher";

export const VOUCHER_STATUS_STYLE: Record<VoucherStatus, string> = {
	live: "bg-success text-success-foreground",
	scheduled: "bg-warning text-warning-foreground",
	"used-up": "bg-petal-100 text-petal-900",
	ended: "bg-black/5 text-petal-900/60",
	off: "bg-black/5 text-petal-900/60",
};

/** "12 / 50 used" with a bar, or "12 used" with no limit. */
export function UsageMeter(props: { used: number; limit: number }) {
	return (
		<div class="min-w-24">
			<p class="whitespace-nowrap tabular-nums">
				<span class="font-medium">{props.used}</span>
				<Show when={props.limit > 0}>
					<span class="text-petal-900/60"> / {props.limit}</span>
				</Show>
				<span class="text-petal-900/60"> used</span>
			</p>
			<Show when={props.limit > 0}>
				<div
					class="mt-1 h-1.5 overflow-hidden rounded-full bg-petal-100"
					role="progressbar"
					aria-label="Uses"
					aria-valuemin={0}
					aria-valuemax={props.limit}
					aria-valuenow={props.used}
				>
					<div
						class="h-full rounded-full bg-petal-700"
						style={{
							width: `${Math.min(100, (props.used / props.limit) * 100)}%`,
						}}
					/>
				</div>
			</Show>
		</div>
	);
}

export function CopyCode(props: { code: string }) {
	const [copied, setCopied] = createSignal(false);
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(props.code);
			setCopied(true);
			toastSuccess(`Copied ${props.code}.`);
			setTimeout(() => setCopied(false), 1500);
		} catch (error) {
			toastError(error, "Couldn’t copy. Select the code and copy it instead.");
		}
	};
	return (
		<button
			type="button"
			onClick={copy}
			class="rounded-md p-1 text-petal-900/50 hover:bg-petal-50 hover:text-petal-900"
			aria-label={`Copy ${props.code}`}
			title="Copy code"
		>
			<Show
				when={copied()}
				fallback={
					<svg
						aria-hidden="true"
						viewBox="0 0 24 24"
						class="size-4"
						fill="none"
						stroke="currentColor"
						stroke-width="1.8"
						stroke-linecap="round"
						stroke-linejoin="round"
					>
						<rect x="9" y="9" width="11" height="11" rx="2" />
						<path d="M5 15V5a1 1 0 0 1 1-1h10" />
					</svg>
				}
			>
				<svg
					aria-hidden="true"
					viewBox="0 0 24 24"
					class="size-4 text-sage-600"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
				>
					<path d="m5 12 5 5 9-10" />
				</svg>
			</Show>
		</button>
	);
}
