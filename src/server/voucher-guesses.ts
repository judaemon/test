/**
 * Short codes like BXB5 are easy to guess, so different codes that don't
 * exist are counted per visitor: after too many in a while, no code is
 * checked for them (real ones included, so guessing can't tell them apart)
 * until it ends. The same typo checked again, as checkout does when the bag
 * changes, counts once.
 */
export const CODE_MISSES_ALLOWED = 10;
export const CODE_LOCK_MS = 15 * 60_000;

export const TOO_MANY_CODES =
	"Too many codes tried. Wait 15 minutes, or message us if your code isn’t working.";

const misses = new Map<string, { codes: Set<string>; until: number }>();

/** Whether this visitor has tried too many unknown codes lately. */
export function codesLocked(visitor: string, now = Date.now()) {
	const entry = misses.get(visitor);
	return (
		!!entry && entry.until > now && entry.codes.size >= CODE_MISSES_ALLOWED
	);
}

/** An unknown code this visitor tried. */
export function recordCodeMiss(
	visitor: string,
	code: string,
	now = Date.now(),
) {
	const entry = misses.get(visitor);
	const codes = entry && entry.until > now ? entry.codes : new Set<string>();
	codes.add(code);
	misses.set(visitor, { codes, until: now + CODE_LOCK_MS });
	// Keep the map small: drop visitors whose window has passed.
	if (misses.size > 5000)
		for (const [key, value] of misses)
			if (value.until <= now) misses.delete(key);
}
