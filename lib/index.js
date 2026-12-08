/**
 * dsh-raindrop-plugin, node half.
 *
 * Four small authenticated same-origin services back the browser half:
 *
 * - The date view needs each Session's creation instant to offer "show the
 *   first conversation date"; the client-side session list only carries
 *   `updatedAt`, so this half reads durable headers through the public
 *   `sessionQuery` service and serves a tiny id → createdAt map.
 * - The sidebar version row shows the latest published DSH release next to the
 *   running one. The browser cannot read the npm registry package endpoint
 *   reliably (CORS/proxy/offline), so the Host fetches and caches it here.
 * - The session git-version feature records the branch each Session was created
 *   on and exposes an explicit manual switch; it never changes the checkout by
 *   itself. The browser cannot run git, so this half captures the branch at
 *   `session/created` (backfilling historical Sessions on first sight), serves
 *   the id → branch map plus the current branch of every referenced working
 *   directory, and runs the explicit branch switch behind the same cookie gate.
 * - The OpenCode model sync reads the model catalog and provider additions that
 *   OpenCode keeps locally, then adds models the matching DSH provider route
 *   does not have yet to that route's `models` list through the public settings
 *   service. It only adds and refreshes entries it wrote itself; it never
 *   creates a route, removes a model, or overwrites hand tuning.
 *
 * Everything else stays in lib/client.js.
 */

import { watch } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { hasBranch, listBranches, readHead, switchBranch } from "./git.js";
import { collectOpencodeProviders, equalJson, opencodePaths, planOpencodeSync, readOpencodeSources } from "./opencode-models.js";

/** Exact path the browser half fetches for creation instants. */
const ROUTE = "/session-date/dates";

/** How long one collected map is reused before the next request re-reads headers. */
const CACHE_MS = 15000;

/** How long one branch map is reused; shorter than the date map so a manual checkout shows up quickly. */
const GIT_CACHE_MS = 5000;

/** Authenticated route serving the latest published `@deepseek-ai/dsh` version. */
const VERSION_ROUTE = "/dsh-version/latest";

/** npm manifest endpoint for the current `latest` dist-tag. */
const NPM_LATEST = "https://registry.npmjs.org/@deepseek-ai/dsh/latest";

/** How long one successful latest-version read is reused. */
const VERSION_CACHE_MS = 10 * 60 * 1000;

/** How long a failed latest-version read is reused before retrying. */
const VERSION_FAILURE_CACHE_MS = 60 * 1000;

/** Deadline for one npm registry request. */
const VERSION_TIMEOUT_MS = 8000;

/** Authenticated route serving Session id → branch and each directory's current branch. */
const GIT_ROUTE = "/session-git/branches";

/** Authenticated route listing the local branches of one Session's directory. */
const GIT_LIST_ROUTE = "/session-git/list";

/** Authenticated route that switches one Session to a chosen local branch. */
const GIT_SWITCH_ROUTE = "/session-git/switch";

/** Authenticated route that re-records one Session's branch without switching. */
const GIT_RECORD_ROUTE = "/session-git/record";

/** Longest accepted branch name. */
const GIT_BRANCH_LIMIT = 256;

/** Durable file under `$DSH_HOME/storages` holding the id → branch map. */
const GIT_STORE_FILE = "raindrop-plugin-session-git.json";

/** Largest accepted restore request body, in bytes. */
const GIT_BODY_LIMIT = 4096;

/** How long one directory's current branch is reused. */
const CURRENT_TTL_MS = 10000;

/** How long a failed branch capture is remembered before retrying. */
const CAPTURE_RETRY_MS = 10 * 60 * 1000;

/** Authenticated route reporting the last OpenCode model sync. */
const OPENCODE_STATUS_ROUTE = "/opencode-models/status";

/** Authenticated route running the OpenCode model sync once. */
const OPENCODE_SYNC_ROUTE = "/opencode-models/sync";

/** Durable file under `$DSH_HOME/storages` holding the sync bookkeeping. */
const OPENCODE_STORE_FILE = "raindrop-plugin-opencode-sync.json";

/** Longest accepted sync interval, and the default when none is configured. */
const OPENCODE_INTERVAL_MAX_MINUTES = 24 * 60;
const OPENCODE_INTERVAL_DEFAULT_MINUTES = 30;

/** Debounce for catalog/config file events. */
const OPENCODE_WATCH_DEBOUNCE_MS = 1500;

/** Required Host services: the named-route registry and the browser auth gate. */
export const inject = ["webServer", "connection"];

/**
 * Write one JSON response.
 * @param res - response owning the request lifecycle.
 * @param status - HTTP status.
 * @param body - JSON-serializable payload.
 */
function sendJson(res, status, body) {
	res.writeHead(status, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store",
	});
	res.end(JSON.stringify(body));
}

/**
 * Clamp one optional sync interval in minutes.
 * @param value - configured minutes.
 * @returns whole minutes within the accepted range.
 */
function opencodeIntervalMinutes(value) {
	const numeric = Number(value);
	if (!Number.isFinite(numeric)) return OPENCODE_INTERVAL_DEFAULT_MINUTES;
	return Math.min(OPENCODE_INTERVAL_MAX_MINUTES, Math.max(1, Math.round(numeric)));
}

/**
 * Mount the creation-time, latest-version, and session git routes.
 * The creation map is small (one number per Session) and only addresses
 * Sessions the authenticated browser already lists; it never returns titles,
 * prompts, or paths. The version route returns one public version string. The
 * git routes expose branch names only, and the restore route can only switch a
 * directory to a branch this plugin already recorded for that Session.
 * @param ctx - Host context with `webServer` and `connection` injected.
 */
export function apply(ctx, config = {}) {
	let cache;
	let versionCache;

	/**
	 * Read every visible Session header and keep the creation instants.
	 * @returns wire body `{ sessions: { [id]: createdAt }, fetchedAt }`.
	 */
	const collect = async () => {
		const query = ctx.get("sessionQuery");
		if (query === undefined) return { sessions: {}, unavailable: "session-query" };
		const records = await query.listSessions();
		const sessions = {};
		for (const record of records) {
			const header = record?.header;
			if (header === undefined) continue;
			if (typeof header.id !== "string" || !Number.isFinite(header.createdAt)) continue;
			sessions[header.id] = header.createdAt;
		}
		return { sessions, fetchedAt: Date.now() };
	};

	/**
	 * Read the `latest` dist-tag of `@deepseek-ai/dsh` from npm.
	 * @returns the published version string.
	 * @throws when the registry is unreachable or returns no usable version.
	 */
	const readLatestVersion = async () => {
		const response = await fetch(NPM_LATEST, {
			headers: { accept: "application/json", "user-agent": "dsh-raindrop-plugin" },
			signal: AbortSignal.timeout(VERSION_TIMEOUT_MS),
		});
		if (!response.ok) throw new Error(`npm registry HTTP ${response.status}`);
		const body = await response.json();
		const version = body?.version;
		if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) {
			throw new Error("npm registry returned no usable version");
		}
		return version;
	};

	/**
	 * Serve `GET /session-date/dates` behind the browser session cookie.
	 * @param req - incoming request.
	 * @param res - response owning the request lifecycle.
	 */
	const handler = async (req, res) => {
		if (req.method !== "GET") {
			res.writeHead(405, { allow: "GET" });
			res.end();
			return;
		}
		if (!ctx.connection.authorizeIndex(req, res)) return;
		if (cache !== undefined && Date.now() - cache.at < CACHE_MS) {
			sendJson(res, 200, cache.body);
			return;
		}
		try {
			const body = await collect();
			cache = { at: Date.now(), body };
			sendJson(res, 200, body);
		} catch (error) {
			ctx.logger.warn(`dsh-raindrop-plugin: session list read failed: ${String(error)}`);
			sendJson(res, 500, { sessions: {}, error: "session list unavailable" });
		}
	};

	/**
	 * Serve `GET /dsh-version/latest` behind the browser session cookie. A stale
	 * successful read is preferred over an error so an offline page keeps showing
	 * the last known release.
	 * @param req - incoming request.
	 * @param res - response owning the request lifecycle.
	 */
	const versionHandler = async (req, res) => {
		if (req.method !== "GET") {
			res.writeHead(405, { allow: "GET" });
			res.end();
			return;
		}
		if (!ctx.connection.authorizeIndex(req, res)) return;
		const now = Date.now();
		let fresh = false;
		try {
			fresh = new URL(req.url ?? "/", "http://127.0.0.1").searchParams.get("refresh") === "1";
		} catch {
			fresh = false;
		}
		if (!fresh && versionCache !== undefined) {
			const ttl = versionCache.body.latest === null ? VERSION_FAILURE_CACHE_MS : VERSION_CACHE_MS;
			if (now - versionCache.at < ttl) {
				sendJson(res, 200, versionCache.body);
				return;
			}
		}
		try {
			const body = { latest: await readLatestVersion(), checkedAt: Date.now() };
			versionCache = { at: Date.now(), body };
			sendJson(res, 200, body);
		} catch (error) {
			ctx.logger.warn(`dsh-raindrop-plugin: latest version check failed: ${String(error)}`);
			if (versionCache?.body.latest !== null && versionCache?.body.latest !== undefined) {
				const body = { ...versionCache.body, stale: true };
				versionCache = { at: Date.now(), body };
				sendJson(res, 200, body);
				return;
			}
			versionCache = { at: Date.now(), body: { latest: null, checkedAt: Date.now() } };
			sendJson(res, 200, versionCache.body);
		}
	};

	//#region session git versions
	/** Durable `{ sessions: { [id]: entry } }` state, loaded once per Host life. */
	const gitState = { sessions: {} };

	/** One JSON file under `$DSH_HOME/storages`; the plugin owns no database. */
	const gitStorePath = join(process.env.DSH_HOME ?? join(homedir(), ".dsh"), "storages", GIT_STORE_FILE);

	/** Pending debounced write, and the serialized write chain it feeds. */
	let gitSaveTimer;
	let gitSaving = Promise.resolve();

	/** Session ids whose branch capture is currently running. */
	const captureInFlight = new Set();

	/** Session id → last failed capture instant, so a non-repository keeps no polling cost. */
	const captureFailed = new Map();

	/** `cwd → { branch, at }`, short-lived so a manual checkout is noticed quickly. */
	const currentCache = new Map();

	/** Last collected branch response; invalidated by every capture and switch. */
	let gitCache;

	/**
	 * Load the durable map. An absent or unreadable file starts empty; entries
	 * missing a branch or an absolute cwd are dropped rather than trusted.
	 */
	const loadGitStore = async () => {
		try {
			const raw = JSON.parse(await readFile(gitStorePath, "utf8"));
			const stored = raw?.sessions;
			if (stored === null || typeof stored !== "object") return;
			for (const [id, entry] of Object.entries(stored)) {
				if (entry === null || typeof entry !== "object") continue;
				if (typeof entry.branch !== "string" || entry.branch === "") continue;
				if (typeof entry.cwd !== "string" || !isAbsolute(entry.cwd)) continue;
				gitState.sessions[id] = {
					branch: entry.branch,
					cwd: entry.cwd,
					recordedAt: Number.isFinite(entry.recordedAt) ? entry.recordedAt : 0,
					inferred: entry.inferred === true,
					detached: entry.detached === true,
				};
			}
		} catch {
			// First run, or an unreadable store: start empty.
		}
	};

	/** Resolves once the durable map has been read; every route awaits it. */
	const gitReady = loadGitStore();

	/** Write the whole map atomically: temp file in the same directory, then rename. */
	const saveGitStore = async () => {
		await mkdir(dirname(gitStorePath), { recursive: true });
		const body = JSON.stringify({ version: 1, sessions: gitState.sessions });
		const temporary = `${gitStorePath}.${process.pid}.tmp`;
		await writeFile(temporary, body, "utf8");
		await rename(temporary, gitStorePath);
	};

	/** Coalesce bursts of captures into one write. */
	const scheduleGitSave = () => {
		if (gitSaveTimer !== undefined) clearTimeout(gitSaveTimer);
		gitSaveTimer = setTimeout(() => {
			gitSaveTimer = undefined;
			gitSaving = gitSaving.then(saveGitStore).catch((error) => {
				ctx.logger.warn(`dsh-raindrop-plugin: session git store write failed: ${String(error)}`);
			});
		}, 400);
	};

	/**
	 * Capture the branch of one Session's directory, once.
	 * @param id - Session id.
	 * @param cwd - Session header cwd (must be absolute).
	 * @param inferred - true when the branch was read later than creation.
	 * @returns the stored entry, or undefined when the directory is not a repository.
	 */
	const recordSession = async (id, cwd, inferred) => {
		if (typeof id !== "string" || id === "") return undefined;
		if (typeof cwd !== "string" || !isAbsolute(cwd)) return undefined;
		const existing = gitState.sessions[id];
		if (existing !== undefined) return existing;
		if (captureInFlight.has(id)) return undefined;
		captureInFlight.add(id);
		try {
			const head = await readHead(cwd);
			const entry = {
				branch: head.branch,
				cwd,
				recordedAt: Date.now(),
				inferred: inferred === true,
				detached: head.detached,
			};
			if (gitState.sessions[id] === undefined) {
				gitState.sessions[id] = entry;
				captureFailed.delete(id);
				gitCache = undefined;
				scheduleGitSave();
			}
			return gitState.sessions[id];
		} catch (error) {
			captureFailed.set(id, Date.now());
			ctx.logger.debug?.(`dsh-raindrop-plugin: no git branch for ${cwd}: ${String(error)}`);
			return undefined;
		} finally {
			captureInFlight.delete(id);
		}
	};

	/** Current branch of one directory, cached briefly; undefined outside a repository. */
	const currentBranchOf = async (cwd) => {
		const cached = currentCache.get(cwd);
		if (cached !== undefined && Date.now() - cached.at < CURRENT_TTL_MS) return cached.branch;
		try {
			const head = await readHead(cwd);
			currentCache.set(cwd, { branch: head.branch, at: Date.now() });
			return head.branch;
		} catch {
			currentCache.delete(cwd);
			return undefined;
		}
	};

	/**
	 * Build the branch map for every listed Session, backfilling Sessions that
	 * predate the feature (their branch is read on first sight and flagged
	 * `inferred`), plus the current branch of each referenced directory.
	 * @returns wire body `{ sessions, current, fetchedAt }`.
	 */
	const collectGit = async () => {
		const query = ctx.get("sessionQuery");
		const sessions = {};
		const pending = [];
		if (query !== undefined) {
			const records = await query.listSessions();
			for (const record of records) {
				const header = record?.header;
				if (header === undefined || typeof header.id !== "string") continue;
				if (gitState.sessions[header.id] === undefined && typeof header.cwd === "string") {
					const failedAt = captureFailed.get(header.id);
					if (failedAt !== undefined && Date.now() - failedAt < CAPTURE_RETRY_MS) continue;
					pending.push([header.id, header.cwd]);
				}
			}
			await Promise.all(pending.map(([id, cwd]) => recordSession(id, cwd, true)));
			for (const record of records) {
				const header = record?.header;
				if (header === undefined || typeof header.id !== "string") continue;
				const entry = gitState.sessions[header.id];
				if (entry === undefined) continue;
				sessions[header.id] = {
					branch: entry.branch,
					cwd: entry.cwd,
					inferred: entry.inferred === true,
					detached: entry.detached === true,
				};
			}
		}
		const current = {};
		await Promise.all(Object.values(sessions).map(async (entry) => {
			if (current[entry.cwd] !== undefined) return;
			const branch = await currentBranchOf(entry.cwd);
			if (branch !== undefined) current[entry.cwd] = branch;
		}));
		return { sessions, current, fetchedAt: Date.now() };
	};

	/**
	 * Read one small JSON POST body.
	 * @param req - incoming request.
	 * @returns parsed body, or null for an empty request.
	 * @throws when the body exceeds the size limit or is not JSON.
	 */
	const readJsonBody = async (req) => {
		let size = 0;
		const chunks = [];
		for await (const chunk of req) {
			size += chunk.length;
			if (size > GIT_BODY_LIMIT) throw new Error("body too large");
			chunks.push(chunk);
		}
		const text = Buffer.concat(chunks).toString("utf8");
		return text === "" ? null : JSON.parse(text);
	};

	/** One promise chain per directory, so two opens cannot race the same checkout. */
	const restoreLocks = new Map();
	const withCwdLock = (cwd, task) => {
		const previous = restoreLocks.get(cwd) ?? Promise.resolve();
		const running = previous.then(task, task);
		const settled = running.then(() => {}, () => {});
		restoreLocks.set(cwd, settled);
		void settled.then(() => {
			if (restoreLocks.get(cwd) === settled) restoreLocks.delete(cwd);
		});
		return running;
	};

	/**
	 * List the local branches of one Session's directory.
	 * @param sessionId - Session id.
	 * @returns `{ status, branch?, current?, detached?, branches? }`; status is
	 * `ok | unknown | not-git | error`.
	 */
	const listSessionBranches = async (sessionId) => {
		await gitReady;
		const entry = gitState.sessions[sessionId];
		if (entry === undefined) return { status: "unknown" };
		return withCwdLock(entry.cwd, async () => {
			let head;
			try {
				head = await readHead(entry.cwd);
			} catch {
				return { status: "not-git", branch: entry.branch, branches: [] };
			}
			try {
				const branches = await listBranches(entry.cwd);
				return { status: "ok", branch: entry.branch, current: head.branch, detached: head.detached, branches };
			} catch {
				return { status: "error", branch: entry.branch, current: head.branch, branches: [] };
			}
		});
	};

	/**
	 * Pull the paths out of git's "would be overwritten by checkout" error.
	 * Both tracked-change and untracked-file blocks are tab-indented.
	 * @param text - git stderr (or a combined error message).
	 * @returns unique paths, at most 100.
	 */
	const parseConflictFiles = (text) => {
		const files = [];
		let inList = false;
		for (const line of text.split(/\r?\n/)) {
			if (/would be overwritten|would be removed|本地修改.*覆盖|未跟踪.*覆盖|将被检出操作覆盖/i.test(line)) {
				inList = true;
				continue;
			}
			if (!inList) continue;
			const match = /^\t+(.+)$/.exec(line);
			if (match !== null) {
				const file = match[1].trim();
				if (file !== "") files.push(file);
				continue;
			}
			if (line.trim() === "") continue;
			break;
		}
		return [...new Set(files)].slice(0, 100);
	};

	/**
	 * Switch one Session's directory to a chosen local branch and rebind the
	 * Session's durable record in the same step. The working tree is shared by
	 * the directory, so only this Session's record is updated; other Sessions in
	 * the same directory keep their own records.
	 * @param sessionId - Session id.
	 * @param branch - local branch name.
	 * @param force - discard conflicting local changes instead of aborting.
	 * @returns `{ status, branch?, current?, previous?, files? }`; status is one of
	 * `unknown | invalid | not-git | missing | dirty | error | same | switched`.
	 */
	const switchSessionBranch = async (sessionId, branch, force = false) => {
		await gitReady;
		const entry = gitState.sessions[sessionId];
		if (entry === undefined) return { status: "unknown" };
		if (typeof branch !== "string" || branch === "" || branch.length > GIT_BRANCH_LIMIT) return { status: "invalid" };
		return withCwdLock(entry.cwd, async () => {
			let head;
			try {
				head = await readHead(entry.cwd);
			} catch {
				return { status: "not-git", branch };
			}
			let exists;
			try {
				exists = await hasBranch(entry.cwd, branch);
			} catch {
				exists = false;
			}
			if (!exists) return { status: "missing", branch, current: head.branch };
			if (head.branch !== branch) {
				// Do not pre-refuse a dirty tree: git can carry local modifications to
				// the target branch when they do not conflict. Only git's own refusal
				// (changes would be overwritten) keeps the checkout where it was; the
				// returned file list powers the browser's confirmation dialog.
				try {
					await switchBranch(entry.cwd, branch, force === true);
				} catch (error) {
					const stderr = typeof error?.stderr === "string" ? error.stderr : "";
					const message = stderr.trim() !== "" ? stderr.trim() : String(error?.message ?? error);
					const files = parseConflictFiles(message);
					const conflict = files.length > 0 || /would be overwritten|local changes|uncommitted|please commit|stash|\boverwritten\b|本地修改|未提交|覆盖|先提交|暂存/i.test(message);
					return { status: conflict ? "dirty" : "error", branch, current: head.branch, message, files };
				}
			}
			gitState.sessions[sessionId] = {
				...entry,
				branch,
				recordedAt: Date.now(),
				inferred: false,
				detached: false,
			};
			currentCache.delete(entry.cwd);
			gitCache = undefined;
			scheduleGitSave();
			return head.branch === branch
				? { status: "same", branch, current: head.branch }
				: { status: "switched", branch, previous: head.branch };
		});
	};

	/**
	 * Serve `GET /session-git/branches` behind the browser session cookie.
	 * @param req - incoming request.
	 * @param res - response owning the request lifecycle.
	 */
	const gitHandler = async (req, res) => {
		if (req.method !== "GET") {
			res.writeHead(405, { allow: "GET" });
			res.end();
			return;
		}
		if (!ctx.connection.authorizeIndex(req, res)) return;
		await gitReady;
		if (gitCache !== undefined && Date.now() - gitCache.at < GIT_CACHE_MS) {
			sendJson(res, 200, gitCache.body);
			return;
		}
		try {
			const body = await collectGit();
			gitCache = { at: Date.now(), body };
			sendJson(res, 200, body);
		} catch (error) {
			ctx.logger.warn(`dsh-raindrop-plugin: session git list read failed: ${String(error)}`);
			sendJson(res, 500, { sessions: {}, current: {}, error: "session git unavailable" });
		}
	};

	/**
	 * Re-record one Session's branch from the directory's current HEAD without
	 * touching the working tree. The app reuses a blank Session for the next
	 * conversation, so a blank Session's record can name the branch of an older
	 * checkout; re-recording keeps the visible badge honest and gives the
	 * someday-restore a sane starting point.
	 * @param sessionId - Session id.
	 * @returns `{ status, branch?, detached? }`; status is `ok | unknown | not-git`.
	 */
	const recordSessionBranch = async (sessionId) => {
		await gitReady;
		let cwd = gitState.sessions[sessionId]?.cwd;
		if (cwd === undefined) {
			const query = ctx.get("sessionQuery");
			const records = query === undefined ? [] : await query.listSessions();
			const header = records.find((record) => record?.header?.id === sessionId)?.header;
			if (header === undefined || typeof header.cwd !== "string" || !isAbsolute(header.cwd)) return { status: "unknown" };
			cwd = header.cwd;
		}
		return withCwdLock(cwd, async () => {
			let head;
			try {
				head = await readHead(cwd);
			} catch {
				return { status: "not-git" };
			}
			gitState.sessions[sessionId] = {
				branch: head.branch,
				cwd,
				recordedAt: Date.now(),
				inferred: false,
				detached: head.detached,
			};
			captureFailed.delete(sessionId);
			currentCache.delete(cwd);
			gitCache = undefined;
			scheduleGitSave();
			return { status: "ok", branch: head.branch, detached: head.detached };
		});
	};

	/**
	 * Serve `POST /session-git/record` behind the browser session cookie.
	 * @param req - incoming request.
	 * @param res - response owning the request lifecycle.
	 */
	const gitRecordHandler = async (req, res) => {
		if (req.method !== "POST") {
			res.writeHead(405, { allow: "POST" });
			res.end();
			return;
		}
		if (!ctx.connection.authorizeIndex(req, res)) return;
		let body;
		try {
			body = await readJsonBody(req);
		} catch {
			sendJson(res, 400, { status: "invalid" });
			return;
		}
		const sessionId = body?.sessionId;
		if (typeof sessionId !== "string" || sessionId === "" || sessionId.length > 128) {
			sendJson(res, 400, { status: "invalid" });
			return;
		}
		try {
			sendJson(res, 200, await recordSessionBranch(sessionId));
		} catch (error) {
			ctx.logger.warn(`dsh-raindrop-plugin: session git record failed: ${String(error)}`);
			sendJson(res, 500, { status: "error" });
		}
	};

	/**
	 * Serve `GET /session-git/list?sessionId=` behind the browser session cookie.
	 * @param req - incoming request.
	 * @param res - response owning the request lifecycle.
	 */
	const gitListHandler = async (req, res) => {
		if (req.method !== "GET") {
			res.writeHead(405, { allow: "GET" });
			res.end();
			return;
		}
		if (!ctx.connection.authorizeIndex(req, res)) return;
		let sessionId;
		try {
			sessionId = new URL(req.url ?? "/", "http://127.0.0.1").searchParams.get("sessionId");
		} catch {
			sessionId = null;
		}
		if (typeof sessionId !== "string" || sessionId === "" || sessionId.length > 128) {
			sendJson(res, 400, { status: "invalid" });
			return;
		}
		try {
			sendJson(res, 200, await listSessionBranches(sessionId));
		} catch (error) {
			ctx.logger.warn(`dsh-raindrop-plugin: session git list failed: ${String(error)}`);
			sendJson(res, 500, { status: "error" });
		}
	};

	/**
	 * Serve `POST /session-git/switch` behind the browser session cookie.
	 * @param req - incoming request.
	 * @param res - response owning the request lifecycle.
	 */
	const gitSwitchHandler = async (req, res) => {
		if (req.method !== "POST") {
			res.writeHead(405, { allow: "POST" });
			res.end();
			return;
		}
		if (!ctx.connection.authorizeIndex(req, res)) return;
		let body;
		try {
			body = await readJsonBody(req);
		} catch {
			sendJson(res, 400, { status: "invalid" });
			return;
		}
		const sessionId = body?.sessionId;
		const branch = body?.branch;
		if (typeof sessionId !== "string" || sessionId === "" || sessionId.length > 128) {
			sendJson(res, 400, { status: "invalid" });
			return;
		}
		if (typeof branch !== "string" || branch === "" || branch.length > GIT_BRANCH_LIMIT) {
			sendJson(res, 400, { status: "invalid" });
			return;
		}
		try {
			sendJson(res, 200, await switchSessionBranch(sessionId, branch, body?.force === true));
		} catch (error) {
			ctx.logger.warn(`dsh-raindrop-plugin: session git switch failed: ${String(error)}`);
			sendJson(res, 500, { status: "error" });
		}
	};
	//#endregion

	ctx.effect(() => {
		let off;
		try {
			off = ctx.on("session/created", (session) => {
				const id = session?.id;
				const cwd = session?.header?.cwd;
				if (typeof id === "string" && typeof cwd === "string") void recordSession(id, cwd, false);
			});
		} catch (error) {
			// A deployment without the event still gets the header backfill.
			ctx.logger.warn(`dsh-raindrop-plugin: session/created is unavailable: ${String(error)}`);
		}
		return () => off?.();
	}, "dsh-raindrop-plugin: session git capture");

	ctx.effect(() => () => {
		if (gitSaveTimer !== undefined) {
			clearTimeout(gitSaveTimer);
			gitSaveTimer = undefined;
			void saveGitStore().catch(() => {});
		}
	}, "dsh-raindrop-plugin: session git store flush");

	//#region OpenCode model sync
	/**
	 * Plugin config under "opencodeSync". The sync is on by default: it is a
	 * no-op unless OpenCode's catalog and a matching DSH provider route both
	 * exist. Set "enabled: false" to opt out, or "providers" to pin a DSH route
	 * to one OpenCode provider id.
	 */
	const opencodeOptions = config !== null && typeof config === "object" && config.opencodeSync !== null && typeof config.opencodeSync === "object" ? config.opencodeSync : {};
	const opencodeEnabled = config?.opencodeSync !== false && opencodeOptions.enabled !== false;
	const opencodeIncludeDisabled = opencodeOptions.includeDisabled === true;
	const opencodeMapping = opencodeOptions.providers !== null && typeof opencodeOptions.providers === "object" ? opencodeOptions.providers : undefined;
	const opencodeIntervalMs = opencodeIntervalMinutes(opencodeOptions.intervalMinutes) * 60 * 1000;
	const opencodeSourcePaths = opencodePaths();
	const opencodeStatePath = join(process.env.DSH_HOME ?? join(homedir(), ".dsh"), "storages", OPENCODE_STORE_FILE);

	/** Sync bookkeeping: known ids are never re-added after the user deletes them. */
	let opencodeState = { version: 1, routes: {} };
	/** Last sync outcome, served to the model picker and the status route. */
	let opencodeLast = null;
	let opencodeBusy = false;
	let opencodeQueued = false;
	let opencodeDisposed = false;
	let opencodeTimer;
	let opencodeWatchTimer;
	const opencodeWatchers = [];

	/** Read the durable bookkeeping once per Host life. */
	const opencodeStateReady = (async () => {
		try {
			const raw = JSON.parse(await readFile(opencodeStatePath, "utf8"));
			if (raw?.version !== 1 || raw.routes === null || typeof raw.routes !== "object") return;
			opencodeState = { version: 1, routes: raw.routes };
		} catch {
			// First run, or an unreadable file: start empty.
		}
	})();

	/** Write the whole bookkeeping map atomically. */
	const saveOpencodeState = async () => {
		await mkdir(dirname(opencodeStatePath), { recursive: true });
		const temporary = opencodeStatePath + "." + process.pid + ".tmp";
		await writeFile(temporary, JSON.stringify(opencodeState), "utf8");
		await rename(temporary, opencodeStatePath);
	};

	/** Locate the running llm-pi-ai entry regardless of its profile id. */
	const findLlmEntry = () => {
		const editor = ctx.get("configEditor");
		if (editor === undefined || typeof editor.entries !== "function") return undefined;
		try {
			return editor.entries().find((entry) => {
				const options = entry?.options;
				const name = options?.name;
				return name === "@deepseek-ai/dsh-llm-pi-ai" || (typeof name === "string" && name.endsWith("dsh-llm-pi-ai")) || options?.id === "llm-pi-ai";
			});
		} catch {
			return undefined;
		}
	};

	/** Compact provider facts for the status route; never includes credentials or model profiles. */
	const summarizeOpencodePlan = (plan) => plan.changes.map((change) => ({
		route: change.route,
		provider: change.provider,
		added: change.added,
		updated: change.updated,
	}));

	/** Source paths and parse diagnostics, without file contents. */
	const summarizeOpencodeSources = (sources) => ({
		catalogPath: sources.catalogPath,
		configPath: sources.configPath,
		errors: sources.errors,
	});

	/**
	 * Run one sync pass. Serialized: a manual run during a background pass is
	 * queued and reported from the next pass instead of racing the settings
	 * write.
	 * @param reason - "startup" | "interval" | "catalog-changed" | "manual".
	 * @returns the outcome stored for the status route.
	 */
	const syncOpencodeModels = async (reason) => {
		if (!opencodeEnabled) return { status: "disabled", at: Date.now() };
		if (opencodeBusy) {
			opencodeQueued = true;
			return opencodeLast === null ? { status: "busy", at: Date.now() } : { ...opencodeLast, busy: true };
		}
		opencodeBusy = true;
		try {
			await opencodeStateReady;
			const sources = await readOpencodeSources(opencodeSourcePaths);
			const providers = collectOpencodeProviders({
				catalog: sources.catalog,
				config: sources.config,
				includeDisabled: opencodeIncludeDisabled,
			});
			if (Object.keys(providers).length === 0) {
				opencodeLast = { status: "no-opencode", reason, at: Date.now(), sources: summarizeOpencodeSources(sources) };
				return opencodeLast;
			}
			for (let attempt = 0; attempt < 3; attempt += 1) {
				const settings = ctx.get("settings");
				const entry = findLlmEntry();
				if (entry === undefined || settings === undefined || typeof settings.describe !== "function" || typeof settings.mutate !== "function") {
					opencodeLast = { status: "unavailable", reason, at: Date.now(), sources: summarizeOpencodeSources(sources) };
					return opencodeLast;
				}
				const namespace = entry.options.id;
				const descriptor = settings.describe({ redactSecrets: true }).find((row) => row.ns === namespace);
				const routes = descriptor?.value?.providers;
				if (routes === null || typeof routes !== "object") {
					opencodeLast = { status: "no-routes", reason, at: Date.now(), sources: summarizeOpencodeSources(sources) };
					return opencodeLast;
				}
				const plan = planOpencodeSync({ routes, providers, state: opencodeState, mapping: opencodeMapping });
				if (plan.matched.length === 0) {
					opencodeLast = { status: "no-routes", reason, at: Date.now(), sources: summarizeOpencodeSources(sources) };
					return opencodeLast;
				}
				if (plan.changes.length === 0) {
					if (!equalJson(plan.state, opencodeState)) {
						opencodeState = plan.state;
						await saveOpencodeState();
					}
					opencodeLast = { status: "ok", reason, at: Date.now(), added: 0, updated: 0, providers: [], sources: summarizeOpencodeSources(sources) };
					return opencodeLast;
				}
				const operations = plan.changes.map((change) => ({ op: "set", path: ["providers", change.route, "models"], value: change.models }));
				try {
					await settings.mutate(namespace, operations, descriptor.revision);
				} catch (error) {
					if (error?.code === "SETTINGS_CONFLICT" && attempt < 2) continue;
					throw error;
				}
				opencodeState = plan.state;
				await saveOpencodeState();
				opencodeLast = {
					status: "ok",
					reason,
					at: Date.now(),
					added: plan.added,
					updated: plan.updated,
					providers: summarizeOpencodePlan(plan),
					sources: summarizeOpencodeSources(sources),
				};
				ctx.logger.info("dsh-raindrop-plugin: OpenCode model sync added " + String(plan.added) + " and updated " + String(plan.updated) + " model(s)");
				return opencodeLast;
			}
			opencodeLast = { status: "conflict", reason, at: Date.now() };
			return opencodeLast;
		} catch (error) {
			opencodeLast = { status: "error", reason, at: Date.now(), error: error instanceof Error ? error.message : String(error) };
			ctx.logger.warn("dsh-raindrop-plugin: OpenCode model sync failed: " + String(error));
			return opencodeLast;
		} finally {
			opencodeBusy = false;
			if (opencodeQueued && !opencodeDisposed) {
				opencodeQueued = false;
				void syncOpencodeModels("queued");
			}
		}
	};

	/** Debounce catalog/config change events into one sync. */
	const scheduleOpencodeWatchSync = () => {
		if (opencodeWatchTimer !== undefined) clearTimeout(opencodeWatchTimer);
		opencodeWatchTimer = setTimeout(() => {
			opencodeWatchTimer = undefined;
			if (!opencodeDisposed) void syncOpencodeModels("catalog-changed");
		}, OPENCODE_WATCH_DEBOUNCE_MS);
		opencodeWatchTimer.unref?.();
	};

	/** Watch the OpenCode cache and config directories; missing directories stay silent. */
	const watchOpencodeSources = () => {
		const directories = new Set([dirname(opencodeSourcePaths.catalogPath), ...opencodeSourcePaths.configPaths.map((path) => dirname(path))]);
		for (const directory of directories) {
			try {
				const watcher = watch(directory, { persistent: false }, (_event, filename) => {
					const name = typeof filename === "string" ? filename : "";
					if (name !== "" && name !== "models.json" && name !== "opencode.json" && name !== "opencode.jsonc") return;
					scheduleOpencodeWatchSync();
				});
				watcher.on("error", () => {});
				opencodeWatchers.push(watcher);
			} catch {
				// OpenCode has not created that directory yet.
			}
		}
	};

	/** First pass plus the periodic safety net and file watches. */
	const startOpencodeSync = () => {
		if (opencodeDisposed || !opencodeEnabled) return;
		void syncOpencodeModels("startup");
		opencodeTimer = setInterval(() => void syncOpencodeModels("interval"), opencodeIntervalMs);
		opencodeTimer.unref?.();
		watchOpencodeSources();
	};

	ctx.effect(() => () => {
		opencodeDisposed = true;
		if (opencodeTimer !== undefined) clearInterval(opencodeTimer);
		if (opencodeWatchTimer !== undefined) clearTimeout(opencodeWatchTimer);
		for (const watcher of opencodeWatchers) {
			try {
				watcher.close();
			} catch {
				// Already closed.
			}
		}
		opencodeWatchers.length = 0;
	}, "dsh-raindrop-plugin: OpenCode model sync teardown");

	const opencodeLoader = ctx.get("loader");
	if (opencodeLoader !== undefined && typeof opencodeLoader.await === "function") {
		void opencodeLoader.await().then(startOpencodeSync, startOpencodeSync);
	} else {
		const startupTimer = setTimeout(startOpencodeSync, 2000);
		startupTimer.unref?.();
	}

	/**
	 * Serve GET /opencode-models/status behind the browser session cookie.
	 * @param req - incoming request.
	 * @param res - response owning the request lifecycle.
	 */
	const opencodeStatusHandler = (req, res) => {
		if (req.method !== "GET") {
			res.writeHead(405, { allow: "GET" });
			res.end();
			return;
		}
		if (!ctx.connection.authorizeIndex(req, res)) return;
		sendJson(res, 200, {
			enabled: opencodeEnabled,
			busy: opencodeBusy,
			last: opencodeLast,
			catalogPath: opencodeSourcePaths.catalogPath,
			configPaths: opencodeSourcePaths.configPaths,
		});
	};

	/**
	 * Serve POST /opencode-models/sync behind the browser session cookie.
	 * @param req - incoming request.
	 * @param res - response owning the request lifecycle.
	 */
	const opencodeSyncHandler = async (req, res) => {
		if (req.method !== "POST") {
			res.writeHead(405, { allow: "POST" });
			res.end();
			return;
		}
		if (!ctx.connection.authorizeIndex(req, res)) return;
		sendJson(res, 200, await syncOpencodeModels("manual"));
	};
	//#endregion

	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: ROUTE, handler }), "dsh-raindrop-plugin: creation-time route");
	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: VERSION_ROUTE, handler: versionHandler }), "dsh-raindrop-plugin: latest-version route");
	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: GIT_ROUTE, handler: gitHandler }), "dsh-raindrop-plugin: session git branches route");
	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: GIT_LIST_ROUTE, handler: gitListHandler }), "dsh-raindrop-plugin: session git list route");
	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: GIT_SWITCH_ROUTE, handler: gitSwitchHandler }), "dsh-raindrop-plugin: session git switch route");
	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: GIT_RECORD_ROUTE, handler: gitRecordHandler }), "dsh-raindrop-plugin: session git record route");
	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: OPENCODE_STATUS_ROUTE, handler: opencodeStatusHandler }), "dsh-raindrop-plugin: OpenCode model status route");
	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: OPENCODE_SYNC_ROUTE, handler: opencodeSyncHandler }), "dsh-raindrop-plugin: OpenCode model sync route");
}
