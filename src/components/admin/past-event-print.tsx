import { createSignal, Show } from "solid-js";

import { adminButton } from "~/components/admin/ui";
import {
	AlertDialog,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogTitle,
} from "~/components/ui/alert-dialog";

/**
 * Printing while a finished event is in view asks first: cards, lists and
 * reports printed from it are its orders', not the event under way's. Set
 * by the admin layout; read by every print button on the orders pages.
 */
interface PastEvent {
	name: string;
	/** The current event, if there is one. */
	current?: string;
}

const [pastEvent, setPastEvent] = createSignal<PastEvent | null>(null);
const [asking, setAsking] = createSignal<((print: boolean) => void) | null>(
	null,
);

export { setPastEvent };

/** True to go ahead and print; asks first while a done event is in view. */
export function confirmPastEventPrint(): Promise<boolean> {
	if (!pastEvent()) return Promise.resolve(true);
	return new Promise((resolve) => setAsking(() => resolve));
}

/** For a plain print button: prints, once it's fine to. */
export const printChecked = async (
	print: () => void = () => window.print(),
) => {
	if (await confirmPastEventPrint()) print();
};

/** The question itself, rendered once by the admin layout. */
export function PastEventPrintCheck() {
	const answer = (print: boolean) => {
		asking()?.(print);
		setAsking(null);
	};
	return (
		<AlertDialog
			open={asking() !== null}
			onOpenChange={(open) => !open && answer(false)}
		>
			<AlertDialogContent class="max-w-md rounded-2xl bg-white text-petal-900">
				<AlertDialogTitle class="font-display type-soft text-xl">
					Print from {pastEvent()?.name}?
				</AlertDialogTitle>
				<AlertDialogDescription class="grid gap-2 text-sm text-petal-900/75">
					<p>
						{pastEvent()?.name} is done. What you print comes from its orders
						<Show when={pastEvent()?.current} fallback=".">
							{(current) => <>, not {current()}’s.</>}
						</Show>
					</p>
					<Show when={pastEvent()?.current}>
						{(current) => (
							<p>For {current()}, pick it at the top of the page first.</p>
						)}
					</Show>
				</AlertDialogDescription>
				<div class="mt-2 flex flex-wrap justify-end gap-2">
					<button
						type="button"
						class={adminButton.secondary}
						onClick={() => answer(false)}
					>
						Don’t print
					</button>
					<button
						type="button"
						class={adminButton.primary}
						onClick={() => answer(true)}
					>
						Print {pastEvent()?.name}
					</button>
				</div>
			</AlertDialogContent>
		</AlertDialog>
	);
}
