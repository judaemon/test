import { describe, expect, test } from "bun:test";
import {
	CODE_LOCK_MS,
	CODE_MISSES_ALLOWED,
	codesLocked,
	recordCodeMiss,
} from "./voucher-guesses";

describe("guessing codes", () => {
	test("too many unknown codes locks that visitor out for a while", () => {
		const now = 1_000_000;
		for (let i = 0; i < CODE_MISSES_ALLOWED - 1; i++)
			recordCodeMiss("1.2.3.4", `GUESS${i}`, now + i);
		// One typo checked again and again (the bag changing) counts once.
		for (let i = 0; i < 20; i++) recordCodeMiss("1.2.3.4", "GUESS0", now + i);
		expect(codesLocked("1.2.3.4", now + 20)).toBe(false);
		recordCodeMiss("1.2.3.4", "ONEMORE", now + 20);
		expect(codesLocked("1.2.3.4", now + 21)).toBe(true);
		// Other visitors aren't affected.
		expect(codesLocked("5.6.7.8", now + 21)).toBe(false);
		// It wears off.
		expect(codesLocked("1.2.3.4", now + 21 + CODE_LOCK_MS)).toBe(false);
	});
});
