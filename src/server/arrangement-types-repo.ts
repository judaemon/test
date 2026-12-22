import type { ArrangementTypeInfo, CategoryKind } from "~/lib/arrangements";
import { slugify, uniqueSlug } from "./bouquet-tables";
import { getDb, nowIso } from "./db";
import { InputError } from "./validate";

export interface ArrangementTypeRecord extends ArrangementTypeInfo {
	/** Floral arrangements of this type. */
	usedIn: number;
	/** Sizes for this type (Admin → Sizes). */
	sizeCount: number;
}

/** Every type, in the shop's tab order. */
export function listArrangementTypes(): ArrangementTypeRecord[] {
	const rows = getDb()
		.query(
			`SELECT t.id, t.name, t.plural_name, t.description, t.kind, t.has_wrapper, t.detail_fields,
			   (SELECT COUNT(*) FROM signature_bouquets b WHERE b.arrangement = t.id) AS usedIn,
			   (SELECT COUNT(*) FROM sizes s WHERE s.arrangement = t.id) AS sizeCount
			 FROM arrangement_types t ORDER BY t.sort, t.name`,
		)
		.all() as {
		id: string;
		name: string;
		plural_name: string;
		description: string;
		kind: CategoryKind;
		has_wrapper: number;
		detail_fields: string;
		usedIn: number;
		sizeCount: number;
	}[];
	return rows.map((row) => ({
		id: row.id,
		name: row.name,
		pluralName: row.plural_name,
		description: row.description,
		kind: row.kind,
		hasWrapper: row.has_wrapper === 1,
		detailFields: parseFields(row.detail_fields),
		usedIn: row.usedIn,
		sizeCount: row.sizeCount,
	}));
}

function parseFields(json: string): string[] {
	try {
		const value = JSON.parse(json) as unknown;
		return Array.isArray(value)
			? value.filter((item): item is string => typeof item === "string")
			: [];
	} catch {
		return [];
	}
}

export function getArrangementType(id: string) {
	return listArrangementTypes().find((type) => type.id === id) ?? null;
}

export interface ArrangementTypeInput
	extends Omit<ArrangementTypeInfo, "id" | "detailFields"> {
	/**
	 * The details to ask for, in order. `was` is the label it had when the
	 * form opened, so a renamed detail keeps what styles already say.
	 */
	detailFields: { label: string; was?: string }[];
}

/** Another type already has this name (ignoring case). */
export function arrangementTypeNameTaken(name: string, exceptId?: string) {
	return !!getDb()
		.query("SELECT 1 FROM arrangement_types WHERE name = $name AND id != $id")
		.get({ name, id: exceptId ?? "" });
}

/**
 * Adds a type (`id` null), last, or updates one. Its id comes from its first
 * name and stays the same, so arrangements and shop links keep it.
 */
export function saveArrangementType(
	id: string | null,
	input: ArrangementTypeInput,
) {
	const db = getDb();
	const params = {
		name: input.name,
		pluralName: input.pluralName,
		description: input.description,
		kind: input.kind,
		// Ready-made items are never wrapped.
		hasWrapper: input.kind === "made" && input.hasWrapper ? 1 : 0,
		detailFields: JSON.stringify(input.detailFields.map((f) => f.label)),
		now: nowIso(),
	};
	if (id) {
		return db.transaction(() => {
			const { changes } = db
				.query(
					`UPDATE arrangement_types SET name = $name, plural_name = $pluralName,
					   description = $description, kind = $kind, has_wrapper = $hasWrapper,
					   detail_fields = $detailFields, updated_at = $now WHERE id = $id`,
				)
				.run({ id, ...params });
			if (changes === 0) throw new Error("Arrangement type not found");
			renameDetails(id, input.detailFields);
			return id;
		})();
	}
	const taken = new Set(
		(
			db.query("SELECT id FROM arrangement_types").all() as { id: string }[]
		).map((r) => r.id),
	);
	const newId = uniqueSlug(slugify(input.name), taken);
	db.query(
		`INSERT INTO arrangement_types (id, name, plural_name, description, kind, has_wrapper,
		   detail_fields, sort, created_at, updated_at)
		 VALUES ($id, $name, $pluralName, $description, $kind, $hasWrapper, $detailFields,
		   (SELECT COALESCE(MAX(sort), -1) + 1 FROM arrangement_types), $now, $now)`,
	).run({ id: newId, ...params });
	return newId;
}

/**
 * Carries each renamed detail's value over to its new label on this
 * category's styles, so renaming "Pcs" to "Pieces" loses nothing. Values
 * for details the category no longer asks for stay stored but unshown, so
 * adding the detail back brings them back.
 */
function renameDetails(
	typeId: string,
	fields: ArrangementTypeInput["detailFields"],
) {
	const renames = fields.filter((f) => f.was && f.was !== f.label);
	if (!renames.length) return;
	const db = getDb();
	const styles = db
		.query(
			`SELECT s.id, s.details FROM bouquet_styles s
			 JOIN signature_bouquets b ON b.id = s.bouquet_id
			 WHERE b.arrangement = $typeId`,
		)
		.all({ typeId }) as { id: string; details: string }[];
	const update = db.query(
		"UPDATE bouquet_styles SET details = $details WHERE id = $id",
	);
	for (const style of styles) {
		const before = parseDetails(style.details);
		const after = { ...before };
		// Read every old value first, so two labels swapping places both move.
		for (const field of renames) delete after[field.was as string];
		for (const field of renames) {
			const value = before[field.was as string];
			if (value !== undefined) after[field.label] = value;
		}
		update.run({ id: style.id, details: JSON.stringify(after) });
	}
}

/** A style's stored details, by label. */
export function parseDetails(json: string): Record<string, string> {
	try {
		const value = JSON.parse(json) as unknown;
		if (!value || typeof value !== "object" || Array.isArray(value)) return {};
		return Object.fromEntries(
			Object.entries(value).filter(
				(entry): entry is [string, string] => typeof entry[1] === "string",
			),
		);
	} catch {
		return {};
	}
}

/** Moves a type one tab earlier (-1) or later (+1) in the shop. */
export function moveArrangementType(id: string, direction: -1 | 1) {
	const db = getDb();
	const ids = listArrangementTypes().map((type) => type.id);
	const from = ids.indexOf(id);
	const to = from + direction;
	if (from === -1 || to < 0 || to >= ids.length) return;
	[ids[from], ids[to]] = [ids[to] as string, ids[from] as string];
	const update = db.query(
		"UPDATE arrangement_types SET sort = $sort WHERE id = $id",
	);
	db.transaction(() => {
		ids.forEach((typeId, sort) => {
			update.run({ id: typeId, sort });
		});
	})();
}

/** Deletes a type, unless arrangements or sizes still have it, or it's the last one. */
export function deleteArrangementType(id: string) {
	const db = getDb();
	const using = db
		.query(
			"SELECT name FROM signature_bouquets WHERE arrangement = $id ORDER BY sort",
		)
		.all({ id }) as { name: string }[];
	if (using.length) {
		const names = using.slice(0, 3).map((b) => b.name);
		const more = using.length > 3 ? ` and ${using.length - 3} more` : "";
		throw new InputError(
			`${names.join(", ")}${more} ${using.length === 1 ? "is" : "are"} in this category. Move ${using.length === 1 ? "it" : "them"} to another category first.`,
		);
	}
	const sizes = db
		.query("SELECT name FROM sizes WHERE arrangement = $id ORDER BY sort")
		.all({ id }) as { name: string }[];
	if (sizes.length)
		throw new InputError(
			`${sizes.map((size) => size.name).join(", ")} ${sizes.length === 1 ? "is a size" : "are sizes"} for this category. Delete ${sizes.length === 1 ? "it" : "them"} or move ${sizes.length === 1 ? "it" : "them"} to another category in Sizes first.`,
		);
	if (listArrangementTypes().length <= 1)
		throw new InputError("Keep at least one category.");
	const { changes } = db
		.query("DELETE FROM arrangement_types WHERE id = $id")
		.run({ id });
	return changes > 0;
}
