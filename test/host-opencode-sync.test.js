import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { apply } from "../lib/index.js";

/**
 * Build a Host context whose settings service records writes and keeps the
 * provider map between two apply() calls, so idempotence is observable.
 * @param providers - mutable provider config.
 * @param writes - collected mutate calls.
 * @returns fake Host context.
 */
function contextFor(providers, writes) {
	let revision = 3;
	const settings = {
		describe: () => [{ ns: "llm-pi-ai", revision, value: { providers } }],
		mutate: async (ns, ops, expected) => {
			writes.push({ ns, ops, expected });
			for (const op of ops) {
				if (op.path[0] === "providers" && op.path[2] === "models") providers[op.path[1]] = { ...providers[op.path[1]], models: op.value };
			}
			revision += 1;
		},
	};
	const configEditor = { entries: () => [{ options: { id: "llm-pi-ai", name: "@deepseek-ai/dsh-llm-pi-ai" } }] };
	return {
		get(name) {
			if (name === "settings") return settings;
			if (name === "configEditor") return configEditor;
			if (name === "loader") return { await: async () => {} };
			if (name === "sessionQuery") return undefined;
			return undefined;
		},
		on: () => () => {},
		effect: (fn) => {
			const dispose = fn();
			return typeof dispose === "function" ? dispose : () => {};
		},
		logger: { info() {}, warn() {} },
		webServer: { register: () => () => {} },
		connection: { authorizeIndex: () => true },
	};
}

test("the Host sync adds missing OpenCode models once and persists the bookkeeping", async () => {
	const root = await mkdtemp(join(tmpdir(), "dsh-opencode-host-"));
	const previous = { HOME: process.env.HOME, DSH_HOME: process.env.DSH_HOME, XDG_CACHE_HOME: process.env.XDG_CACHE_HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME };
	process.env.HOME = root;
	process.env.DSH_HOME = join(root, "dsh");
	process.env.XDG_CACHE_HOME = join(root, "cache");
	process.env.XDG_CONFIG_HOME = join(root, "config");
	try {
		await mkdir(join(root, "cache", "opencode"), { recursive: true });
		await mkdir(join(root, "config", "opencode"), { recursive: true });
		await writeFile(join(root, "cache", "opencode", "models.json"), JSON.stringify({
			"opencode-go": {
				id: "opencode-go",
				name: "OpenCode Go",
				api: "https://opencode.ai/zen/go/v1",
				models: {
					"glm-5.3": { id: "glm-5.3", name: "GLM-5.3" },
					"new-model": { id: "new-model", name: "New Model" },
				},
			},
		}));
		await writeFile(join(root, "config", "opencode", "opencode.jsonc"), "{}");
		const providers = {
			"opencode-go": { baseURL: "https://opencode.ai/zen/go/v1", models: [{ id: "glm-5.3", name: "GLM-5.3" }] },
		};
		const writes = [];
		apply(contextFor(providers, writes), {});
		await new Promise((resolve) => setTimeout(resolve, 300));
		assert.equal(writes.length, 1);
		assert.equal(writes[0].ns, "llm-pi-ai");
		assert.deepEqual(writes[0].ops[0].path, ["providers", "opencode-go", "models"]);
		assert.deepEqual(providers["opencode-go"].models.map((model) => model.id), ["glm-5.3", "new-model"]);
		const state = JSON.parse(await readFile(join(root, "dsh", "storages", "raindrop-plugin-opencode-sync.json"), "utf8"));
		assert.equal(state.routes["opencode-go"].known["new-model"], true);
		assert.equal(state.routes["opencode-go"].managed["new-model"].name, "New Model");

		apply(contextFor(providers, writes), {});
		await new Promise((resolve) => setTimeout(resolve, 300));
		assert.equal(writes.length, 1);
	} finally {
		await rm(root, { recursive: true, force: true });
		for (const [key, value] of Object.entries(previous)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	}
});
