/**
 * A chat request that must come back as JSON matching a schema. Providers that can't honour every parameter
 * are skipped (`require_parameters`), so sampling options go only to models that list them: sending `seed`
 * to a model without it would rule the model out entirely.
 */
export function jsonRequest<S extends object, M>(
	model: string,
	params: readonly string[],
	o: { temperature: number; seed?: number; maxTokens: number; schemaName: string; schema: S; messages: M[] }
) {
	return {
		model,
		...(params.includes('temperature') ? { temperature: o.temperature } : {}),
		...(o.seed !== undefined && params.includes('seed') ? { seed: o.seed } : {}),
		max_tokens: o.maxTokens,
		provider: { require_parameters: true },
		response_format: { type: 'json_schema', json_schema: { name: o.schemaName, strict: true, schema: o.schema } },
		messages: o.messages
	};
}

/** Strips a ```json fence if a model adds one despite the schema, then parses. */
export function extractJson(content: string): unknown {
	const trimmed = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
	return JSON.parse(trimmed);
}

/**
 * A choice from a fixed list, or "auto" for none. Used instead of a nullable enum, which some providers
 * (Anthropic) reject in strict schemas.
 */
export function enumOrAuto(values: readonly string[] | null) {
	return { type: 'string', enum: [...(values ?? []), 'auto'] };
}
