import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
	collectOpencodeProviders,
	modelProfileFromOpencode,
	normalizeOpencodeCatalog,
	opencodePaths,
	parseJsonc,
	planOpencodeSync,
	readOpencodeSources,
	reasoningEffortsFromOpencode,
} from "../lib/opencode-models.js";

test("parseJsonc accepts comments, trailing commas, and comment-like strings", () => {
	const parsed = parseJsonc(String.raw`{
		// line comment
		"url": "https://example.test/v1//models", /* block */
		"list": [1, 2,],
	}`);
	assert.deepEqual(parsed, { url: "https://example.test/v1//models", list: [1, 2] });
});

test("parseJsonc tolerates a UTF-8 BOM", () => {
	assert.deepEqual(parseJsonc("\uFEFF{\"a\": 1}"), { a: 1 });
});

test("modelProfileFromOpencode keeps only DSH fields and maps modalities", () => {
	const profile = modelProfileFromOpencode({
		id: "glm-5.3-flash",
		name: "GLM-5.3 Flash",
		limit: { context: 1000000, output: 131072 },
		modalities: { input: ["text", "image", "video", "pdf"] },
		reasoning: true,
		reasoning_options: [
			{ type: "toggle" },
			{ type: "effort", values: ["none", "low", "high", "max"] },
		],
	});
	assert.deepEqual(profile, {
		id: "glm-5.3-flash",
		name: "GLM-5.3 Flash",
		contextWindow: 1000000,
		maxTokens: 131072,
		input: ["text", "image"],
		reasoningEfforts: { off: "none", low: "low", high: "high", max: "max" },
	});
});

test("modelProfileFromOpencode falls back to attachment and omits unknown effort levels", () => {
	const profile = modelProfileFromOpencode({ id: "vision", attachment: true });
	assert.deepEqual(profile, { id: "vision", input: ["text", "image"] });
});

test("reasoningEffortsFromOpencode requires an effort list and maps off", () => {
	assert.equal(reasoningEffortsFromOpencode({ reasoning: false }), false);
	assert.equal(reasoningEffortsFromOpencode({ reasoning: true, reasoning_options: [{ type: "toggle" }] }), undefined);
	assert.deepEqual(reasoningEffortsFromOpencode({ reasoning: true, reasoning_options: [{ type: "effort", values: ["low", "high"] }] }), {
		off: null,
		low: "low",
		high: "high",
	});
});

test("collectOpencodeProviders overlays config and honors disabled providers", () => {
	const catalog = normalizeOpencodeCatalog({
		"opencode-go": {
			id: "opencode-go",
			name: "OpenCode Go",
			api: "https://opencode.ai/zen/go/v1/",
			models: { "glm-5.3": { id: "glm-5.3", name: "GLM-5.3", limit: { context: 1000, output: 100 } } },
		},
		qz: { id: "qz", name: "qz", api: "https://qz.test/v1", models: {} },
	});
	const providers = collectOpencodeProviders({
		catalog,
		config: {
			disabled_providers: ["qz"],
			provider: {
				"opencode-go": {
					name: "Go",
					models: { "glm-5.3": { name: "Renamed", limit: { output: 200 } }, "new-model": { name: "New" } },
				},
			},
		},
	});
	assert.deepEqual(Object.keys(providers), ["opencode-go"]);
	assert.equal(providers["opencode-go"].name, "Go");
	assert.equal(providers["opencode-go"].models["glm-5.3"].name, "Renamed");
	assert.equal(providers["opencode-go"].models["glm-5.3"].limit.context, 1000);
	assert.equal(providers["opencode-go"].models["glm-5.3"].limit.output, 200);
	assert.equal(providers["opencode-go"].models["new-model"].name, "New");
});

test("planOpencodeSync adds only new models, stays idempotent, and respects deletions", () => {
	const providers = {
		"opencode-go": {
			id: "opencode-go",
			name: "OpenCode Go",
			baseURL: "https://opencode.ai/zen/go/v1",
			models: {
				"glm-5.3": { id: "glm-5.3", name: "GLM-5.3", limit: { context: 1000, output: 100 } },
				"new-model": { id: "new-model", name: "New" },
			},
		},
	};
	const routes = {
		"opencode-go": {
			baseURL: "https://opencode.ai/zen/go/v1/",
			models: [{ id: "glm-5.3", name: "GLM-5.3" }],
		},
		other: { baseURL: "https://other.test/v1" },
	};
	const first = planOpencodeSync({ routes, providers });
	assert.equal(first.added, 1);
	assert.deepEqual(first.matched, [{ route: "opencode-go", provider: "opencode-go" }]);
	assert.deepEqual(first.changes[0].added, ["new-model"]);
	assert.deepEqual(first.routes["opencode-go"].models.map((model) => model.id), ["glm-5.3", "new-model"]);
	assert.deepEqual(first.routes.other, routes.other);

	const second = planOpencodeSync({ routes: first.routes, providers, state: first.state });
	assert.equal(second.added, 0);
	assert.equal(second.updated, 0);
	assert.equal(second.changes.length, 0);

	const deleted = {
		...first.routes,
		"opencode-go": { ...first.routes["opencode-go"], models: first.routes["opencode-go"].models.filter((model) => model.id !== "new-model") },
	};
	const third = planOpencodeSync({ routes: deleted, providers, state: first.state });
	assert.equal(third.added, 0);
	assert.equal(third.routes["opencode-go"].models.some((model) => model.id === "new-model"), false);
});

test("planOpencodeSync refreshes an untouched auto-added entry and releases a tuned one", () => {
	const providers = {
		gateway: {
			id: "gateway",
			baseURL: "https://gateway.test/v1",
			models: { alpha: { id: "alpha", name: "Alpha", limit: { context: 100, output: 10 } } },
		},
	};
	const routes = { gateway: { baseURL: "https://gateway.test/v1", models: [] } };
	const first = planOpencodeSync({ routes, providers });
	assert.equal(first.added, 1);

	const renamed = {
		gateway: {
			...providers.gateway,
			models: { alpha: { id: "alpha", name: "Alpha 2", limit: { context: 200, output: 20 } } },
		},
	};
	const second = planOpencodeSync({ routes: first.routes, providers: renamed, state: first.state });
	assert.equal(second.updated, 1);
	assert.equal(second.routes.gateway.models[0].name, "Alpha 2");

	const tuned = {
		gateway: {
			...second.routes.gateway,
			models: [{ ...second.routes.gateway.models[0], name: "Mine" }],
		},
	};
	const third = planOpencodeSync({ routes: tuned, providers: renamed, state: second.state });
	assert.equal(third.updated, 0);
	assert.equal(third.state.routes.gateway.managed.alpha, undefined);
});

test("planOpencodeSync reports no matched route instead of a silent success", () => {
	const plan = planOpencodeSync({
		routes: { other: { baseURL: "https://other.test/v1", models: [] } },
		providers: { gateway: { id: "gateway", baseURL: "https://gateway.test/v1", models: { alpha: { id: "alpha" } } } },
	});
	assert.deepEqual(plan.matched, []);
	assert.equal(plan.added, 0);
});

test("opencodePaths honors XDG roots", () => {
	const paths = opencodePaths({ home: "/home/person", env: { XDG_CACHE_HOME: "/cache", XDG_CONFIG_HOME: "/config" } });
	assert.equal(paths.catalogPath, "/cache/opencode/models.json");
	assert.deepEqual(paths.configPaths, ["/config/opencode/opencode.jsonc", "/config/opencode/opencode.json"]);
});

test("readOpencodeSources tolerates missing files and parses the first config", async () => {
	const directory = await mkdtemp(join(tmpdir(), "dsh-opencode-"));
	try {
		const catalogPath = join(directory, "models.json");
		const configPath = join(directory, "opencode.jsonc");
		await writeFile(catalogPath, JSON.stringify({ gateway: { id: "gateway", api: "https://gateway.test/v1", models: {} } }));
		const configText = ['{', '  // comment', '  "provider": { "gateway": { "name": "Gateway", } },', '}'].join(String.fromCharCode(10));
		await writeFile(configPath, configText);
		const sources = await readOpencodeSources({ catalogPath, configPaths: [configPath, join(directory, "opencode.json")] });
		assert.deepEqual(sources.errors, []);
		assert.equal(sources.configPath, configPath);
		assert.equal(sources.config.provider.gateway.name, "Gateway");
		assert.equal(sources.catalog.gateway.baseURL, "https://gateway.test/v1");
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});
