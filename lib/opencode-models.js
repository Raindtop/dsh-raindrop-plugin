/**
 * OpenCode model discovery and the pure merge planner behind the model
 * auto-sync.
 *
 * OpenCode keeps the catalog it serves at "~/.cache/opencode/models.json"
 * (models.dev, refreshed by the CLI) and the user's own provider additions in
 * "~/.config/opencode/opencode.jsonc". DSH owns its model list in the profile
 * patch, so "auto-sync" means: read the OpenCode sources, translate each
 * OpenCode model into the pi-ai profile shape, and add only what is missing to
 * the matching DSH provider route.
 *
 * The planner is deliberately conservative:
 * - it never creates a provider route (the route's endpoint and credentials
 *   stay the user's decision);
 * - it never removes a model, and never edits an entry a user already had;
 * - an entry this plugin added is refreshed only while it still matches the
 *   value this plugin wrote, so hand tuning stops future updates for that one
 *   model instead of being overwritten.
 *
 * Nothing here reads or returns credentials: an OpenCode provider's
 * "options.apiKey" is never copied, and only names, ids, capacities,
 * modalities, and reasoning options cross the boundary.
 *
 * @module dsh-raindrop-plugin/opencode-models
 */

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** pi-ai thinking levels a DSH model profile may offer, in selector order. */
const THINKING_LEVELS = new Set(["minimal", "low", "medium", "high", "xhigh", "max"]);

/**
 * Remove "//" and block comments without touching string contents.
 * @param {string} source - JSONC text.
 * @returns the same text with comment characters replaced by spaces.
 */
export function stripJsonComments(source) {
	let out = "";
	let inString = false;
	let escaped = false;
	let lineComment = false;
	let blockComment = false;
	for (let index = 0; index < source.length; index += 1) {
		const char = source[index];
		const next = source[index + 1];
		if (lineComment) {
			if (char === "\n") {
				lineComment = false;
				out += char;
			} else {
				out += " ";
			}
			continue;
		}
		if (blockComment) {
			if (char === "*" && next === "/") {
				out += "  ";
				index += 1;
				blockComment = false;
			} else {
				out += char === "\n" ? char : " ";
			}
			continue;
		}
		if (inString) {
			out += char;
			if (escaped) {
				escaped = false;
			} else if (char === "\\") {
				escaped = true;
			} else if (char === "\"") {
				inString = false;
			}
			continue;
		}
		if (char === "\"") {
			inString = true;
			out += char;
			continue;
		}
		if (char === "/" && next === "/") {
			out += "  ";
			index += 1;
			lineComment = true;
			continue;
		}
		if (char === "/" && next === "*") {
			out += "  ";
			index += 1;
			blockComment = true;
			continue;
		}
		out += char;
	}
	return out;
}

/**
 * Remove commas that precede a closing brace or bracket.
 * @param {string} source - comment-free JSONC text.
 * @returns JSON text with trailing commas removed.
 */
export function stripTrailingCommas(source) {
	let out = "";
	let inString = false;
	let escaped = false;
	for (let index = 0; index < source.length; index += 1) {
		const char = source[index];
		if (inString) {
			out += char;
			if (escaped) escaped = false;
			else if (char === "\\") escaped = true;
			else if (char === "\"") inString = false;
			continue;
		}
		if (char === "\"") {
			inString = true;
			out += char;
			continue;
		}
		if (char === ",") {
			let lookahead = index + 1;
			while (lookahead < source.length && /\s/.test(source[lookahead])) lookahead += 1;
			if (source[lookahead] === "}" || source[lookahead] === "]") continue;
		}
		out += char;
	}
	return out;
}

/**
 * Parse the JSON-with-comments dialect OpenCode accepts.
 * @param {string} source - config file text.
 * @returns the parsed value.
 * @throws {SyntaxError} when the text is not valid JSON after stripping.
 */
export function parseJsonc(source) {
	return JSON.parse(stripTrailingCommas(stripJsonComments(source.replace(/^\uFEFF/, ""))));
}

/**
 * Normalize a provider base URL for equality without touching its path case.
 * @param {unknown} value - configured URL.
 * @returns a stable string, or "" when no URL was supplied.
 */
export function normalizeBaseUrl(value) {
	if (typeof value !== "string") return "";
	const text = value.trim();
	if (text === "") return "";
	try {
		const url = new URL(text);
		const path = url.pathname.replace(/\/+$/, "");
		return url.protocol + "//" + url.host.toLowerCase() + path;
	} catch {
		return text.replace(/\/+$/, "");
	}
}

/**
 * Translate one OpenCode model entry into a DSH pi-ai model profile.
 * @param {object} model - normalized OpenCode model.
 * @returns {object} a profile with only the fields DSH can carry.
 */
export function modelProfileFromOpencode(model) {
	const profile = { id: String(model.id) };
	if (typeof model.name === "string" && model.name !== "" && model.name !== profile.id) {
		profile.name = model.name;
	}
	const contextWindow = model.limit?.context;
	if (Number.isFinite(contextWindow) && contextWindow > 0) profile.contextWindow = Math.round(contextWindow);
	const maxTokens = model.limit?.output;
	if (Number.isFinite(maxTokens) && maxTokens > 0) profile.maxTokens = Math.round(maxTokens);
	const inputs = new Set(Array.isArray(model.modalities?.input) ? model.modalities.input : []);
	if (inputs.has("image") || (model.attachment === true && inputs.size === 0)) profile.input = ["text", "image"];
	const reasoningEfforts = reasoningEffortsFromOpencode(model);
	if (reasoningEfforts !== undefined) profile.reasoningEfforts = reasoningEfforts;
	return profile;
}

/**
 * Derive the reasoning effort map from an OpenCode model's declared options.
 * A model that declares reasoning without an effort list keeps no selector;
 * guessing a wire spelling would make requests fail at the provider.
 * @param {object} model - normalized OpenCode model.
 * @returns {false | Record<string, string | null> | undefined} DSH effort map.
 */
export function reasoningEffortsFromOpencode(model) {
	if (model.reasoning === false) return false;
	const options = Array.isArray(model.reasoning_options) ? model.reasoning_options : [];
	const effort = options.find((option) => option !== null && typeof option === "object" && option.type === "effort");
	const values = Array.isArray(effort?.values) ? effort.values : [];
	if (values.length === 0) return undefined;
	const levels = {};
	let off = null;
	for (const value of values) {
		if (typeof value !== "string") continue;
		const normalized = value.toLowerCase();
		if (normalized === "none" || normalized === "off") {
			off = value;
			continue;
		}
		if (THINKING_LEVELS.has(normalized)) levels[normalized] = value;
	}
	if (Object.keys(levels).length === 0) return off === null ? undefined : { off };
	return { off, ...levels };
}

/**
 * Normalize the models.dev catalog into an id-keyed provider map.
 * @param {unknown} raw - parsed models.json.
 * @returns {Record<string, object>} providers with normalized model maps.
 */
export function normalizeOpencodeCatalog(raw) {
	const source = raw !== null && typeof raw === "object" && !Array.isArray(raw) && raw.providers !== undefined ? raw.providers : raw;
	const providers = {};
	if (source === null || typeof source !== "object" || Array.isArray(source)) return providers;
	for (const [id, entry] of Object.entries(source)) {
		if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
		providers[id] = {
			id,
			name: typeof entry.name === "string" && entry.name !== "" ? entry.name : id,
			baseURL: typeof entry.api === "string" ? entry.api : typeof entry.baseURL === "string" ? entry.baseURL : undefined,
			models: normalizeModels(entry.models, id),
		};
	}
	return providers;
}

/**
 * Normalize a model collection supplied either as an id-keyed map or an array.
 * @param {unknown} models - OpenCode models value.
 * @returns {Record<string, object>} models keyed by id.
 */
export function normalizeModels(models) {
	const result = {};
	if (Array.isArray(models)) {
		for (const entry of models) {
			if (entry === null || typeof entry !== "object" || typeof entry.id !== "string") continue;
			result[entry.id] = { ...entry, id: entry.id };
		}
		return result;
	}
	if (models === null || typeof models !== "object") return result;
	for (const [id, entry] of Object.entries(models)) {
		if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
		result[id] = { ...entry, id };
	}
	return result;
}

/**
 * Merge a user's OpenCode config over the models.dev catalog.
 * @param {object} input - parsed sources.
 * @param {Record<string, object>} [input.catalog] - normalized catalog providers.
 * @param {object} [input.config] - parsed opencode.jsonc.
 * @param {boolean} [input.includeDisabled] - keep providers OpenCode disables.
 * @returns {Record<string, object>} providers OpenCode would serve.
 */
export function collectOpencodeProviders({ catalog = {}, config = {}, includeDisabled = false } = {}) {
	const providers = {};
	for (const [id, entry] of Object.entries(catalog)) {
		providers[id] = {
			id,
			name: entry.name ?? id,
			baseURL: entry.baseURL,
			models: { ...entry.models },
		};
	}
	const configured = config?.provider;
	if (configured !== null && typeof configured === "object" && !Array.isArray(configured)) {
		for (const [id, entry] of Object.entries(configured)) {
			if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
			const base = providers[id] ?? { id, name: id, baseURL: undefined, models: {} };
			const models = { ...base.models };
			for (const [modelId, model] of Object.entries(normalizeModels(entry.models))) {
				models[modelId] = mergeOpencodeModel(base.models[modelId], model, modelId);
			}
			providers[id] = {
				id,
				name: typeof entry.name === "string" && entry.name !== "" ? entry.name : base.name,
				baseURL: typeof entry.options?.baseURL === "string" ? entry.options.baseURL : base.baseURL,
				models,
			};
		}
	}
	const disabled = new Set(Array.isArray(config?.disabled_providers) ? config.disabled_providers.filter((id) => typeof id === "string") : []);
	const enabled = Array.isArray(config?.enabled_providers) ? new Set(config.enabled_providers.filter((id) => typeof id === "string")) : undefined;
	for (const id of Object.keys(providers)) {
		if (!includeDisabled && (disabled.has(id) || (enabled !== undefined && !enabled.has(id)))) delete providers[id];
	}
	return providers;
}

/**
 * Merge one configured model over its catalog entry, keeping nested facts.
 * @param {object | undefined} base - catalog model.
 * @param {object} custom - configured model.
 * @param {string} id - model id.
 * @returns {object} merged model.
 */
function mergeOpencodeModel(base, custom, id) {
	return {
		...base,
		...custom,
		id,
		name: typeof custom.name === "string" && custom.name !== "" ? custom.name : base?.name ?? id,
		limit: { ...(base?.limit ?? {}), ...(custom.limit ?? {}) },
		modalities: custom.modalities ?? base?.modalities,
		reasoning: custom.reasoning ?? base?.reasoning,
		reasoning_options: custom.reasoning_options ?? base?.reasoning_options,
		attachment: custom.attachment ?? base?.attachment,
	};
}

/**
 * Find the OpenCode provider that feeds one DSH route.
 * @param {string} routeId - DSH provider key.
 * @param {object} route - DSH provider profile.
 * @param {Record<string, object>} providers - OpenCode providers.
 * @param {Record<string, string | { id: string } | false>} [mapping] - explicit route to provider map.
 * @returns {object | undefined} matching provider.
 */
export function findOpencodeProvider(routeId, route, providers, mapping) {
	const explicit = mapping?.[routeId];
	if (explicit === false) return undefined;
	if (typeof explicit === "string" && providers[explicit] !== undefined) return providers[explicit];
	if (explicit !== null && typeof explicit === "object" && typeof explicit.id === "string" && providers[explicit.id] !== undefined) {
		return providers[explicit.id];
	}
	if (providers[routeId] !== undefined) return providers[routeId];
	const base = normalizeBaseUrl(route?.baseURL);
	if (base === "") return undefined;
	for (const provider of Object.values(providers)) {
		if (normalizeBaseUrl(provider.baseURL) === base) return provider;
	}
	return undefined;
}

/**
 * Plan the next DSH provider profiles. Pure: the caller persists the result.
 * @param {object} input - plan inputs.
 * @param {Record<string, object>} input.routes - current DSH providers config.
 * @param {Record<string, object>} input.providers - OpenCode providers.
 * @param {{ version: number, routes: Record<string, { known: Record<string, boolean>, managed: Record<string, object> }> }} [input.state] - previous sync state.
 * @param {Record<string, string | { id: string } | false>} [input.mapping] - explicit route map.
 * @returns {{ routes: object, state: object, changes: object[], matched: object[], added: number, updated: number }} plan.
 */
export function planOpencodeSync({ routes = {}, providers = {}, state = {}, mapping } = {}) {
	const nextRoutes = { ...routes };
	const priorRoutes = state?.routes !== null && typeof state?.routes === "object" ? state.routes : {};
	const nextState = { version: 1, routes: {} };
	const changes = [];
	const matched = [];
	let added = 0;
	let updated = 0;
	for (const [routeId, route] of Object.entries(routes)) {
		const provider = findOpencodeProvider(routeId, route, providers, mapping);
		if (provider === undefined || !Array.isArray(route?.models)) {
			nextState.routes[routeId] = priorRoutes[routeId] ?? { known: {}, managed: {} };
			continue;
		}
		const models = route.models.slice();
		matched.push({ route: routeId, provider: provider.id });
		const prior = priorRoutes[routeId] ?? {};
		const known = { ...(prior.known ?? {}) };
		const managed = { ...(prior.managed ?? {}) };
		const change = { route: routeId, provider: provider.id, added: [], updated: [], kept: [], skipped: [], models: undefined };
		for (const model of Object.values(provider.models ?? {})) {
			const generated = modelProfileFromOpencode(model);
			const index = models.findIndex((candidate) => candidate?.id === generated.id);
			const previouslyKnown = known[generated.id] === true;
			if (index < 0) {
				// A model the first sync imported but the user later deleted stays
				// deleted: only ids this plugin has never seen are auto-added.
				if (!previouslyKnown) {
					models.push(generated);
					managed[generated.id] = generated;
					change.added.push(generated.id);
				} else {
					change.skipped.push(generated.id);
				}
			} else {
				const existing = models[index];
				const previous = managed[generated.id];
				if (previous !== undefined) {
					if (equalJson(existing, previous)) {
						managed[generated.id] = generated;
						if (!equalJson(existing, generated)) {
							models[index] = generated;
							change.updated.push(generated.id);
						}
					} else {
						// The user tuned this auto-added entry: hand it back for good.
						delete managed[generated.id];
						change.kept.push(generated.id);
					}
				} else {
					// Pre-existing or hand-added: this plugin does not own it.
					change.kept.push(generated.id);
				}
			}
			known[generated.id] = true;
		}
		if (change.added.length > 0 || change.updated.length > 0) {
			nextRoutes[routeId] = { ...route, models };
			change.models = models;
			changes.push(change);
			added += change.added.length;
			updated += change.updated.length;
		}
		nextState.routes[routeId] = { known, managed };
	}
	return { routes: nextRoutes, state: nextState, changes, matched, added, updated };
}

/**
 * Compare two JSON-shaped values semantically (key order does not matter).
 * @param {unknown} left - first value.
 * @param {unknown} right - second value.
 * @returns whether both encode the same data.
 */
export function equalJson(left, right) {
	return stableJson(left) === stableJson(right);
}

/**
 * Serialize a JSON value with sorted object keys.
 * @param {unknown} value - JSON-shaped value.
 * @returns canonical text.
 */
export function stableJson(value) {
	if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
	if (value !== null && typeof value === "object") {
		return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
	}
	return JSON.stringify(value ?? null);
}

/**
 * Paths OpenCode uses for its catalog and configuration.
 * @param {object} [options] - overrides.
 * @param {string} [options.home] - user home.
 * @param {NodeJS.ProcessEnv} [options.env] - environment for XDG roots.
 * @returns {{ catalogPath: string, configPaths: string[] }} search paths.
 */
export function opencodePaths({ home = homedir(), env = process.env } = {}) {
	const cacheRoot = typeof env.XDG_CACHE_HOME === "string" && env.XDG_CACHE_HOME !== "" ? env.XDG_CACHE_HOME : join(home, ".cache");
	const configRoot = typeof env.XDG_CONFIG_HOME === "string" && env.XDG_CONFIG_HOME !== "" ? env.XDG_CONFIG_HOME : join(home, ".config");
	const configDirectory = join(configRoot, "opencode");
	return {
		catalogPath: join(cacheRoot, "opencode", "models.json"),
		configPaths: [join(configDirectory, "opencode.jsonc"), join(configDirectory, "opencode.json")],
	};
}

/**
 * Read both OpenCode sources. Missing files are not errors; malformed files
 * are reported in errors and leave that source empty.
 * @param {{ catalogPath: string, configPaths: string[] }} paths - search paths.
 * @returns {Promise<{ catalog: object | undefined, config: object | undefined, catalogPath: string, configPath: string | undefined, errors: string[] }>} sources.
 */
export async function readOpencodeSources(paths) {
	const sources = { catalog: undefined, config: undefined, catalogPath: paths.catalogPath, configPath: undefined, errors: [] };
	try {
		sources.catalog = normalizeOpencodeCatalog(JSON.parse((await readFile(paths.catalogPath, "utf8")).replace(/^\uFEFF/, "")));
	} catch (error) {
		if (error?.code !== "ENOENT") sources.errors.push("catalog: " + (error instanceof Error ? error.message : String(error)));
	}
	for (const path of paths.configPaths) {
		let text;
		try {
			text = await readFile(path, "utf8");
		} catch (error) {
			if (error?.code !== "ENOENT") sources.errors.push("config: " + (error instanceof Error ? error.message : String(error)));
			continue;
		}
		try {
			sources.config = parseJsonc(text);
			sources.configPath = path;
		} catch (error) {
			sources.errors.push("config: " + (error instanceof Error ? error.message : String(error)));
		}
		break;
	}
	return sources;
}
