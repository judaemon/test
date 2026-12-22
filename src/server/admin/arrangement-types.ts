import { createServerFn } from "@tanstack/solid-start";
import { DETAIL_FIELDS_MAX, DETAIL_LABEL_MAX } from "~/lib/arrangements";

import { requirePermission } from "../admin-auth";
import {
	arrangementTypeNameTaken,
	deleteArrangementType,
	getArrangementType,
	listArrangementTypes,
	moveArrangementType,
	saveArrangementType,
} from "../arrangement-types-repo";
import { asRecord, bool, InputError, oneOf, text } from "../validate";

const oneSpace = (value: string) => value.replace(/\s+/g, " ");

/** The details a category asks for: blank rows dropped, no label twice. */
function parseDetailFields(raw: unknown) {
	const rows = Array.isArray(raw) ? raw : [];
	const fields: { label: string; was?: string }[] = [];
	const seen = new Set<string>();
	for (const row of rows) {
		const item = asRecord(row);
		const label = oneSpace(
			text(item, "label", {
				label: "Detail name",
				max: DETAIL_LABEL_MAX,
				required: false,
			}),
		);
		if (!label) continue;
		const key = label.toLowerCase();
		if (seen.has(key))
			throw new InputError(`“${label}” is in the details twice.`);
		seen.add(key);
		const was = text(item, "was", { max: DETAIL_LABEL_MAX, required: false });
		fields.push(was ? { label, was } : { label });
	}
	if (fields.length > DETAIL_FIELDS_MAX)
		throw new InputError(
			`A category can ask for up to ${DETAIL_FIELDS_MAX} details.`,
		);
	return fields;
}

export const listArrangementTypesAdmin = createServerFn({
	method: "GET",
}).handler(async () => {
	await requirePermission("catalog.view");
	return listArrangementTypes();
});

export const getArrangementTypeAdmin = createServerFn({ method: "GET" })
	.validator((id: unknown) => text({ id }, "id", { max: 64 }))
	.handler(async ({ data }) => {
		await requirePermission("catalog.view");
		return getArrangementType(data);
	});

export const saveArrangementTypeFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => {
		const source = asRecord(input);
		const type = asRecord(source.type);
		const id = text(source, "id", { max: 64, required: false });
		return {
			id: id || null,
			type: {
				name: oneSpace(text(type, "name", { label: "Name", max: 30 })),
				pluralName: oneSpace(
					text(type, "pluralName", { label: "Plural name", max: 40 }),
				),
				description: text(type, "description", {
					label: "Description",
					max: 120,
					required: false,
				}),
				kind: oneOf(type.kind, ["made", "ready"] as const, "Kind"),
				hasWrapper: bool(type, "hasWrapper"),
				detailFields: parseDetailFields(type.detailFields),
			},
		};
	})
	.handler(async ({ data }) => {
		await requirePermission("catalog.parts");
		if (data.id && !getArrangementType(data.id))
			throw new InputError("That category was deleted.");
		if (arrangementTypeNameTaken(data.type.name, data.id ?? undefined))
			throw new InputError(
				`There’s already a category called “${data.type.name}”.`,
			);
		return getArrangementType(saveArrangementType(data.id, data.type));
	});

export const moveArrangementTypeFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => {
		const source = asRecord(input);
		return {
			id: text(source, "id", { max: 64 }),
			direction: oneOf(String(source.direction), ["-1", "1"], "Direction"),
		};
	})
	.handler(async ({ data }) => {
		await requirePermission("catalog.parts");
		moveArrangementType(data.id, data.direction === "1" ? 1 : -1);
		return listArrangementTypes();
	});

export const deleteArrangementTypeFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => ({
		id: text(asRecord(input), "id", { max: 64 }),
	}))
	.handler(async ({ data }) => {
		await requirePermission("catalog.parts");
		if (!deleteArrangementType(data.id))
			throw new InputError("That category was already deleted.");
		return { ok: true as const };
	});
