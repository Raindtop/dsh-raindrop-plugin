/**
 * dsh-raindrop-plugin — browser half.
 *
 * The sidebar's session rows print a compact *relative* age ("刚刚", "5分钟",
 * "3天", "2个月"). This plugin replaces that label with the session's calendar
 * day and adds a date-view panel next to the sidebar's view-options button:
 *
 * - Show either the last-activity day (`updatedAt`, always available) or the
 *   first-conversation day (the Session header's `createdAt`, served by this
 *   package's Host half at `/session-date/dates`).
 * - Sort the visible list by the selected date, newest or oldest first.
 * - Filter the visible list to a date range (today / last 7 days / last 30
 *   days / custom).
 *
 * Why this shape:
 * - src for ui-workspace is not shipped, and neither the row clock nor the
 *   header action list is a slot: the only stable seam a plugin has is the
 *   row's DOM. The built row carries `data-row-key="session:<id>"` and one
 *   CSS-module span whose local name ends in `_time`, so this plugin locates
 *   that span and stamps it with a `data-dsh-session-date` attribute. A small
 *   injected stylesheet hides the relative text (`font-size: 0`) and renders
 *   the stamped date from `attr()` — React can keep re-rendering its own text
 *   underneath without fighting us, and no text node is ever replaced.
 * - Sorting uses the list's own DOM contract: the rows' direct parent becomes
 *   a flex column (only while date sorting is on) and each wrapper gets a CSS
 *   `order`. React keeps owning document order; no node is ever moved.
 * - Filtering hides row wrappers with one attribute and hides workspace
 *   sections whose sessions all fell outside the range.
 * - The date-view button is cloned from the native view-options button, so it
 *   inherits the sidebar's icon-button styling; its panel is a plain-DOM
 *   popover styled with the same design tokens as native menus.
 *
 * Pending-activity rows replace the clock with a status label
 * ("待审批"/"Plan review"). Those spans carry `aria-hidden="true"`; the plugin
 * leaves them untouched and lifts its stamp when the row returns to the clock.
 *
 * Tuning: the date style is the two constants below. Edit them in place (the
 * package is installed as a link, so a browser refresh picks a change up):
 *   localised words ("10月29日" / "Oct 29") or "numeric" ("10-29") or "iso".
 *   "auto" adds the year only for sessions outside the displayed year.
 */

window.__ModuleLoader__.load({
	id: "dsh-raindrop-plugin",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		//#region constants and formatting
		/** Attribute carrying the rendered day; also the stylesheet's hook. */
		const DATE_ATTRIBUTE = "data-dsh-session-date";
		/** Marker distinguishing this plugin's injected stylesheet. */
		const STYLE_ATTRIBUTE = "data-dsh-session-date-style";
		/** Row wrapper hidden by the active date range. */
		const HIDDEN_ATTRIBUTE = "data-dsh-date-hidden";
		/** Workspace section whose every Session fell outside the range. */
		const GROUP_HIDDEN_ATTRIBUTE = "data-dsh-date-group-hidden";
		/** Parent container currently rendered as a sorted flex column. */
		const SORTED_ATTRIBUTE = "data-dsh-date-sorted";
		/** Header button opening the date-view panel. */
		const TRIGGER_ATTRIBUTE = "data-dsh-date-trigger";
		/** Header button toggling hover-reveal mode. */
		const HOVER_PIN_ATTRIBUTE = "data-dsh-hover-pin";
		/** The floating date-view panel. */
		const PANEL_ATTRIBUTE = "data-dsh-date-panel";
		/** Empty-range notice inside the list. */
		const EMPTY_ATTRIBUTE = "data-dsh-date-empty";
		/** Search field injected into the workspace picker menu. */
		const WS_INPUT_ATTRIBUTE = "data-dsh-ws-search";
		/** Workspace row hidden by the picker filter. */
		const WS_HIDDEN_ATTRIBUTE = "data-dsh-ws-hidden";
		/** Matched workspace row highlighted by the picker filter. */
		const WS_MATCH_ATTRIBUTE = "data-dsh-ws-match";
		/** Matched row currently selected by the arrow keys. */
		const WS_ACTIVE_ATTRIBUTE = "data-dsh-ws-active";
		/** Project path drawn under a workspace row's name. */
		const WS_PATH_ATTRIBUTE = "data-dsh-ws-path";
		/** Fixed top strip warning that the selected model bills the user's own quota. */
		const QUOTA_ATTRIBUTE = "data-dsh-own-quota-banner";
		/** Root marker reserving the strip's height above the app frame. */
		const QUOTA_ROOT_ATTRIBUTE = "data-dsh-own-quota";
		/**
		 * Providers whose models spend the user's own DeepSeek account balance:
		 * the account-login route and the official API-key route. Third-party
		 * gateways keep their own billing and are intentionally excluded; add a
		 * provider id here to warn about it as well.
		 */
		const OWN_QUOTA_PROVIDERS = new Set(["deepseek-account", "deepseek-official"]);
		/** Sidebar footer block showing the running and latest DSH releases. */
		const VERSION_ATTRIBUTE = "data-dsh-version-row";
		/** Host route serving the latest published `@deepseek-ai/dsh` version. */
		const VERSION_HOST_ROUTE = "/dsh-version/latest";
		/** Public npm manifest used when the Host route is unavailable. */
		const VERSION_NPM_ROUTE = "https://registry.npmjs.org/@deepseek-ai/dsh/latest";
		/** Latest-version refresh interval while the page stays open. */
		const VERSION_REFRESH_MS = 5 * 60 * 1000;
		/** Floor between two foreground-triggered latest-version checks. */
		const VERSION_FOREGROUND_MS = 30 * 1000;
		/** Deadline for one browser-side version request. */
		const VERSION_TIMEOUT_MS = 8000;
		/** Attribute carrying the Session's recorded branch, drawn as a row badge. */
		const GIT_ATTRIBUTE = "data-dsh-session-git";
		/** Attribute marking a recorded branch that differs from the directory's current one. */
		const GIT_MISMATCH_ATTRIBUTE = "data-dsh-session-git-mismatch";
		/** Host route serving Session id → branch and each directory's current branch. */
		const GIT_ROUTE = "/session-git/branches";
		/** Host route listing the local branches of one Session's directory. */
		const GIT_LIST_ROUTE = "/session-git/list";
		/** Host route switching one Session to a chosen local branch. */
		const GIT_SWITCH_ROUTE = "/session-git/switch";
		/** Host route re-recording one Session's branch without switching. */
		const GIT_RECORD_ROUTE = "/session-git/record";
		/** Row-action button that opens the session branch picker. */
		const GIT_ACTION_ATTRIBUTE = "data-dsh-git-switch";
		/** Composer-toolbar button that opens the same branch picker. */
		const COMPOSER_ATTRIBUTE = "data-dsh-git-composer";
		/** Floating branch picker. */
		const GIT_PANEL_ATTRIBUTE = "data-dsh-git-panel";
		/** Host route reporting the OpenCode model sync state. */
		const OPENCODE_STATUS_ROUTE = "/opencode-models/status";
		/** Host route running one OpenCode model sync. */
		const OPENCODE_SYNC_ROUTE = "/opencode-models/sync";
		/** Branch-map refresh interval while the page stays open. */
		const GIT_REFRESH_MS = 15000;
		/** Minimum gap between two branch re-records of the same blank Session. */
		const GIT_BLANK_RECORD_MS = 10000;
		/** Attribute carrying the Session's workspace/project label, drawn before the title. */
		const PROJECT_ATTRIBUTE = "data-dsh-session-project";
		/** Root attribute selecting how much of the project label the row can afford. */
		const PROJECT_MODE_ATTRIBUTE = "data-dsh-session-project-mode";
		/** Sidebar width at or above which the full project name fits beside the title. */
		const PROJECT_FULL_MIN_WIDTH = 350;
		/** Sidebar width at or above which a truncated project name still reads. */
		const PROJECT_SHORT_MIN_WIDTH = 300;
		/** Every top-level session row in the sidebar tree (search rows have no key). */
		const ROW_SELECTOR = "[data-row-key^='session:']";
		/** Prefix of the row key that addresses one Session id. */
		const SESSION_KEY_PREFIX = "session:";
		/** Host route serving Session creation instants. */
		const ROUTE = "/session-date/dates";
		/** Persisted date-view preferences (legacy key kept across the rename). */
		const STORAGE_KEY = "dsh-session-date:view";
		/** localStorage key for the remembered left-sidebar width. */
		const SIDEBAR_WIDTH_KEY = "dsh-raindrop-plugin:sidebar-width";
		/** Sidebar width range enforced by the layout store. */
		const SIDEBAR_MIN_WIDTH = 264;
		const SIDEBAR_MAX_WIDTH = 420;
		/** Default expanded width when no width has been saved yet. */
		const SIDEBAR_DEFAULT_WIDTH = 360;
		/** One-time marker that lifts widths saved before the wider default. */
		const SIDEBAR_WIDTH_MIGRATION_KEY = "dsh-raindrop-plugin:sidebar-width:min-360";
		/** localStorage key for hover-reveal mode ("1" auto-hide, "0" pinned). */
		const SIDEBAR_HOVER_KEY = "dsh-raindrop-plugin:sidebar-hover";
		/** Delay before collapsing after the pointer leaves the sidebar. */
		const SIDEBAR_HOVER_LEAVE_MS = 120;
		/** Let the restored width repaint before saving later changes. */
		const SIDEBAR_RESTORE_SETTLE_MS = 300;
		/** Debounce for writing a dragged width. */
		const SIDEBAR_SAVE_DEBOUNCE_MS = 200;
		/** One day in milliseconds (range presets only; day bounds use calendar dates). */
		const DAY_MS = 86400000;

		const CSS = `
[data-row-key^='session:'] [${DATE_ATTRIBUTE}] {
	font-size: 0 !important;
	letter-spacing: 0 !important;
}
[data-row-key^='session:'] [${DATE_ATTRIBUTE}]::after {
	content: attr(${DATE_ATTRIBUTE});
	display: inline;
	font-size: 10px;
	line-height: 16px;
	color: var(--dsw-alias-label-tertiary, #8a8f98);
	font-variant-numeric: tabular-nums;
	letter-spacing: 0;
	white-space: nowrap;
}
/* Session git version: a compact branch pill lives in the same clock cell, left
   of the date. The cell is hidden while the row shows its hover actions, so the
   badge never competes with them. */
[data-row-key^='session:'] [${GIT_ATTRIBUTE}]::before {
	content: attr(${GIT_ATTRIBUTE});
	display: inline-block;
	max-width: 88px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	vertical-align: bottom;
	margin-right: 4px;
	padding: 0 4px;
	border-radius: 4px;
	background: rgba(76, 175, 114, .14);
	color: #3f9e68;
	font-size: 9px;
	line-height: 14px;
	letter-spacing: 0;
}
[data-row-key^='session:'] [${GIT_MISMATCH_ATTRIBUTE}]::before {
	background: var(--dsw-alias-state-warn-primary, #f59e0b);
	color: #1b1200;
}
[class*="_collapsed"] [${GIT_ATTRIBUTE}]::before { display: none; }

/* The time cell (and the branch pill inside it) hides on row hover. A matching
   clickable chip in the row actions stays visible so the picker is reachable. */
.dsh-git-switch {
	display: inline-flex;
	align-items: center;
	box-sizing: border-box;
	max-width: 88px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	margin-right: 4px;
	padding: 0 4px;
	border: 0;
	border-radius: 4px;
	background: rgba(76, 175, 114, .14);
	color: #3f9e68;
	font-family: inherit;
	font-size: 9px;
	line-height: 14px;
	letter-spacing: 0;
	cursor: pointer;
}
.dsh-git-switch:hover { filter: brightness(.96); }
.dsh-git-switch:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4f9bd9); outline-offset: 1px; }
.dsh-git-switch[${GIT_MISMATCH_ATTRIBUTE}] {
	background: var(--dsw-alias-state-warn-primary, #f59e0b);
	color: #1b1200;
}
[class*="_collapsed"] [${GIT_ACTION_ATTRIBUTE}] { display: none !important; }

/* Composer branch switcher: a compact toolbar button right of the mode pills. */
.dsh-git-composer {
	display: inline-flex;
	align-items: center;
	min-width: 0;
}
.dsh-git-composer[hidden] { display: none !important; }
.dsh-git-composer-trigger {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	box-sizing: border-box;
	max-width: 170px;
	height: 28px;
	padding: 0 8px;
	border: 0;
	border-radius: var(--dsw-radius-sm, 8px);
	background: transparent;
	color: var(--dsw-alias-label-secondary, #5f6368);
	font-family: inherit;
	font-size: 12px;
	line-height: 16px;
	letter-spacing: 0;
	cursor: pointer;
}
.dsh-git-composer-trigger:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, .05)); }
.dsh-git-composer-trigger:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4f9bd9); outline-offset: 1px; }
.dsh-git-composer-trigger svg { flex: none; }
.dsh-git-composer-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-git-composer-trigger[${GIT_MISMATCH_ATTRIBUTE}]::after {
	content: "";
	flex: none;
	width: 5px;
	height: 5px;
	border-radius: 50%;
	background: var(--dsw-alias-state-warn-primary, #f59e0b);
}

.dsh-git-panel {
	position: fixed;
	z-index: 1250;
	display: flex;
	flex-direction: column;
	gap: 4px;
	box-sizing: border-box;
	width: 248px;
	max-height: min(360px, calc(100vh - 16px));
	padding: 6px;
	border-radius: var(--dsw-radius-lg, 16px);
	background: var(--dsw-alias-bg-base, #fff);
	box-shadow: 0 0 0 .5px rgba(0, 0, 0, .06), 0 8px 24px rgba(0, 0, 0, .10);
	color: var(--dsw-alias-label-primary, #0f1115);
	font-size: 12px;
	line-height: 18px;
	user-select: none;
}
.dsh-git-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 4px 8px 0;
}
.dsh-git-title { font-weight: 500; }
.dsh-git-close {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 22px;
	height: 22px;
	padding: 0;
	border: 0;
	border-radius: 6px;
	background: transparent;
	color: var(--dsw-alias-label-tertiary, #8a8f98);
	font: inherit;
	font-size: 15px;
	line-height: 1;
	cursor: pointer;
}
.dsh-git-close:hover { background: var(--dsw-alias-bg-secondary, rgba(0, 0, 0, .05)); }
.dsh-git-meta {
	padding: 0 8px 4px;
	color: var(--dsw-alias-label-tertiary, #8a8f98);
	font-size: 10px;
	line-height: 15px;
	word-break: break-all;
}
.dsh-git-filter {
	box-sizing: border-box;
	width: calc(100% - 8px);
	height: 28px;
	margin: 0 4px;
	padding: 0 8px;
	border: 1px solid var(--dsw-alias-border-secondary, rgba(0, 0, 0, .10));
	border-radius: 7px;
	background: var(--dsw-alias-bg-base, #fff);
	color: inherit;
	font: inherit;
	font-size: 12px;
	outline: none;
}
.dsh-git-filter:focus { border-color: var(--dsw-alias-state-business-primary, #4f9bd9); }
.dsh-git-list {
	display: flex;
	flex-direction: column;
	gap: 2px;
	overflow-y: auto;
	max-height: 240px;
}
.dsh-git-branch {
	display: flex;
	align-items: center;
	gap: 6px;
	box-sizing: border-box;
	width: 100%;
	padding: 5px 8px;
	border: 0;
	border-radius: 8px;
	background: transparent;
	color: inherit;
	font: inherit;
	text-align: left;
	cursor: pointer;
}
.dsh-git-branch:hover { background: var(--dsw-alias-bg-secondary, rgba(0, 0, 0, .05)); }
.dsh-git-branch[data-active='true'] { background: var(--dsw-alias-bg-secondary, rgba(0, 0, 0, .06)); }
.dsh-git-branch:disabled { cursor: default; opacity: .55; }
.dsh-git-branch[data-busy='true'] { opacity: 1; }
.dsh-git-branch-name {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 12px;
}
.dsh-git-tag {
	flex: none;
	padding: 0 4px;
	border-radius: 4px;
	font-size: 9px;
	line-height: 14px;
}
.dsh-git-tag[data-kind='current'] { background: rgba(76, 175, 114, .14); color: #3f9e68; }
.dsh-git-tag[data-kind='session'] { background: rgba(91, 155, 213, .14); color: #4f9bd9; }
.dsh-git-loading,
.dsh-git-empty {
	padding: 10px 8px;
	color: var(--dsw-alias-label-tertiary, #8a8f98);
	font-size: 11px;
	line-height: 16px;
}
.dsh-git-note {
	padding: 2px 8px 4px;
	color: var(--dsw-alias-label-tertiary, #8a8f98);
	font-size: 10px;
	line-height: 15px;
}

/* Session project label: a compact chip opening the Session title line, so the
   row stays one line tall and the title keeps its full 20px line. The chip
   takes at most a share of the cell; the title ellipsizes after it. Nothing is
   inserted into the React-owned nodes: the name lives in an attribute and the
   chip is that attribute's pseudo-element. */
[data-row-key^='session:'] [${PROJECT_ATTRIBUTE}] {
	line-height: 20px;
}
[data-row-key^='session:'] [${PROJECT_ATTRIBUTE}]::before {
	content: attr(${PROJECT_ATTRIBUTE});
	display: inline-block;
	vertical-align: 1px;
	max-width: 50%;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	margin: 0 6px 0 0;
	padding: 0 4px;
	border-radius: 3px;
	box-shadow: inset 0 0 0 .5px rgba(79, 155, 217, .32);
	background: rgba(79, 155, 217, .16);
	background: color-mix(in oklab, var(--dsw-alias-state-business-primary, #4f9bd9) 16%, transparent);
	color: #2f6db0;
	color: color-mix(in oklab, var(--dsw-alias-state-business-primary, #4f9bd9) 60%, var(--dsw-alias-label-primary, #0f1115));
	font-size: 10px;
	font-weight: 600;
	line-height: 14px;
	letter-spacing: 0;
}
/* A narrower sidebar keeps the name but gives it less of the line. */
:root[${PROJECT_MODE_ATTRIBUTE}='short'] [data-row-key^='session:'] [${PROJECT_ATTRIBUTE}]::before {
	max-width: 30%;
}
/* At the narrowest widths even a truncated name reads as noise, so the label
   degrades to a colour dot: the "this row has a project" cue without the cost. */
:root[${PROJECT_MODE_ATTRIBUTE}='dot'] [data-row-key^='session:'] [${PROJECT_ATTRIBUTE}]::before {
	content: "";
	width: 6px;
	height: 6px;
	max-width: none;
	margin: 0 5px 0 0;
	padding: 0;
	border-radius: 50%;
	box-shadow: none;
	background: var(--dsw-alias-state-business-primary, #4f9bd9);
	vertical-align: 2px;
}

/* Hover-reveal pin: the pinned state uses the same blue as the project tag. */
[${HOVER_PIN_ATTRIBUTE}][aria-pressed='true'] {
	color: var(--dsw-alias-state-business-primary, #4f9bd9);
}
[class*="_collapsed"] [${HOVER_PIN_ATTRIBUTE}] { display: none !important; }
/* The rail is the app's native icon strip; our date button is a header action,
   so keep it out of the rail and show it only once the sidebar is expanded. */
[class*="_collapsed"] [${TRIGGER_ATTRIBUTE}] { display: none !important; }
/* Keep the collapsed rail to the brand and the account. Its shortcuts live in
   the full sidebar, which appears on hover or when pinned. */
[class*="_collapsed"] [class*="_newSession"],
[class*="_collapsed"] [class*="_panelList"],
[class*="_collapsed"] [class*="_headerActions"],
[class*="_collapsed"] [class*="_search"] {
	display: none !important;
}
/* The app caps the expanded header action strip at 60px. Our date and pin
   buttons share that strip with the native view-options trigger, so without
   more room the trigger is clipped and the workspace/session grouping menu
   becomes unreachable. Keep the app's search-expanded hidden state intact. */
[class*="_headerActions"]:not([class*="_headerActionsHidden"]) {
	max-width: none !important;
}

/* Transient git notice: branch restored, or why the restore was skipped. */
/* Conflict confirmation: a modal above the picker, never above the toast. */
.dsh-git-confirm {
	position: fixed;
	inset: 0;
	z-index: 1400;
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 16px;
	background: rgba(0, 0, 0, .32);
}
.dsh-git-confirm-card {
	display: flex;
	flex-direction: column;
	box-sizing: border-box;
	width: min(440px, 100%);
	max-height: calc(100vh - 32px);
	border-radius: var(--dsw-radius-lg, 16px);
	background: var(--dsw-alias-bg-base, #fff);
	box-shadow: 0 12px 40px rgba(0, 0, 0, .22);
	color: var(--dsw-alias-label-primary, #0f1115);
}
.dsh-git-confirm-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 14px 14px 6px;
	font-size: 14px;
	font-weight: 600;
	line-height: 20px;
}
.dsh-git-confirm-close {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 24px;
	height: 24px;
	border: 0;
	border-radius: 6px;
	background: transparent;
	color: var(--dsw-alias-label-tertiary, #8a8f98);
	font-size: 16px;
	line-height: 1;
	cursor: pointer;
}
.dsh-git-confirm-close:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, .05)); }
.dsh-git-confirm-body {
	overflow: auto;
	padding: 2px 14px 8px;
	font-size: 12px;
	line-height: 18px;
}
.dsh-git-confirm-files {
	box-sizing: border-box;
	max-height: 190px;
	margin: 6px 0 8px;
	padding: 6px 8px;
	overflow: auto;
	border-radius: 8px;
	background: var(--dsw-alias-bg-l2, #f5f6f7);
	list-style: none;
	font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
	font-size: 11px;
	line-height: 17px;
	color: var(--dsw-alias-label-secondary, #5f6368);
}
.dsh-git-confirm-files li { overflow-wrap: anywhere; }
.dsh-git-confirm-warn {
	margin: 0;
	color: var(--dsw-alias-state-error-primary, #dc2626);
	font-size: 11px;
	line-height: 16px;
}
.dsh-git-confirm-actions {
	display: flex;
	justify-content: flex-end;
	gap: 8px;
	padding: 8px 14px 14px;
}
.dsh-git-confirm-actions button {
	height: 30px;
	padding: 0 12px;
	border-radius: 8px;
	font-family: inherit;
	font-size: 12px;
	line-height: 18px;
	cursor: pointer;
}
.dsh-git-confirm-cancel {
	border: .5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .14));
	background: transparent;
	color: var(--dsw-alias-label-primary, #0f1115);
}
.dsh-git-confirm-cancel:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, .05)); }
.dsh-git-confirm-ok {
	border: 0;
	background: var(--dsw-alias-state-error-primary, #dc2626);
	color: #fff;
}
.dsh-git-confirm-ok:hover { filter: brightness(.96); }
.dsh-git-confirm-actions button:disabled { opacity: .5; cursor: default; filter: none; }
.dsh-git-confirm-close:focus-visible,
.dsh-git-confirm-actions button:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4f9bd9); outline-offset: 1px; }

.dsh-git-toast {
	position: fixed;
	left: 50%;
	bottom: 24px;
	z-index: 1300;
	transform: translateX(-50%);
	max-width: min(560px, calc(100vw - 32px));
	box-sizing: border-box;
	padding: 8px 14px;
	border-radius: 999px;
	box-shadow: 0 6px 24px rgba(0, 0, 0, .18);
	background: var(--dsw-alias-bg-base, #fff);
	color: var(--dsw-alias-label-primary, #0f1115);
	font-size: 12px;
	line-height: 18px;
	user-select: none;
}
.dsh-git-toast[data-tone='switched'] { background: var(--dsw-alias-state-success-primary, #16a34a); color: #fff; }
.dsh-git-toast[data-tone='warn'] { background: var(--dsw-alias-state-warn-primary, #f59e0b); color: #1b1200; }
[${HIDDEN_ATTRIBUTE}] { display: none !important; }
[${GROUP_HIDDEN_ATTRIBUTE}] { display: none !important; }
[${SORTED_ATTRIBUTE}] { display: flex !important; flex-direction: column; }
[${SORTED_ATTRIBUTE}] > * { flex: none; }

.dsh-sd-panel {
	position: fixed;
	z-index: 1200;
	box-sizing: border-box;
	width: 264px;
	padding: 6px;
	border-radius: var(--dsw-radius-lg, 16px);
	background: var(--dsw-alias-bg-base, #fff);
	backdrop-filter: var(--dsw-menu-backdrop-filter, blur(18px));
	box-shadow: 0 0 0 .5px rgba(0, 0, 0, .06), 0 8px 24px rgba(0, 0, 0, .10);
	color: var(--dsw-alias-label-primary, #0f1115);
	font-size: 13px;
	line-height: 20px;
	user-select: none;
}
.dsh-sd-panel[hidden] { display: none !important; }
.dsh-sd-head { display: flex; align-items: center; justify-content: space-between; padding: 4px 8px 6px; }
.dsh-sd-title { font-weight: 500; }
.dsh-sd-icon { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-tertiary, #81858c); font: inherit; font-size: 16px; line-height: 1; cursor: pointer; }
.dsh-sd-icon:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, .05)); }
.dsh-sd-label { padding: 6px 8px 3px; font-size: 11px; line-height: 15px; color: var(--dsw-alias-label-tertiary, #81858c); }
.dsh-sd-sep { height: .5px; margin: 4px 2px; background: var(--dsw-alias-border-l2, rgba(0, 0, 0, .08)); }
.dsh-sd-item { display: flex; align-items: center; gap: 6px; width: 100%; min-height: 30px; padding: 4px 8px; border: 0; border-radius: 12px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.dsh-sd-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, .05)); }
.dsh-sd-check { display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; flex: none; color: var(--dsw-alias-label-primary, #0f1115); font-size: 12px; }
.dsh-sd-item-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-sd-chips { display: flex; flex-wrap: wrap; gap: 4px; padding: 2px 4px 6px; }
.dsh-sd-chip { padding: 3px 8px; border: .5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .12)); border-radius: 999px; background: transparent; color: inherit; font: inherit; font-size: 12px; line-height: 16px; cursor: pointer; }
.dsh-sd-chip:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, .05)); }
.dsh-sd-chip[aria-pressed='true'] { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, .06)); border-color: transparent; }
.dsh-sd-range { display: flex; gap: 6px; padding: 2px 4px 6px; }
.dsh-sd-field { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0; font-size: 10px; line-height: 14px; color: var(--dsw-alias-label-tertiary, #81858c); }
.dsh-sd-field input { box-sizing: border-box; width: 100%; padding: 3px 6px; border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .12)); border-radius: 8px; background: transparent; color: inherit; font: inherit; font-size: 12px; color-scheme: light dark; }
.dsh-sd-clear { margin: 2px 4px 0; padding: 4px 8px; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-tertiary, #81858c); font: inherit; font-size: 12px; cursor: pointer; }
.dsh-sd-clear:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, .05)); color: var(--dsw-alias-label-primary, #0f1115); }
.dsh-sd-empty { order: -2; padding: 14px 10px 6px; color: var(--dsw-alias-label-tertiary, #81858c); font-size: 12px; line-height: 18px; text-align: center; }
[${WS_HIDDEN_ATTRIBUTE}] { display: none !important; }
button[${WS_ACTIVE_ATTRIBUTE}] { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, .05)); }
.dsh-ws-search {
	position: sticky;
	top: 0;
	z-index: 2;
	box-sizing: border-box;
	width: 100%;
	margin: 0 0 4px;
	padding: 5px 8px;
	border: 0;
	border-bottom: .5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .08));
	background: var(--dsw-alias-bg-base, #fff);
	backdrop-filter: var(--dsw-menu-backdrop-filter, blur(18px));
	color: inherit;
	font: inherit;
	font-size: 13px;
	line-height: 20px;
	outline: none;
}
.dsh-ws-search::placeholder { color: var(--dsw-alias-label-tertiary, #81858c); }
.dsh-ws-search[data-dsh-ws-nomatch] { border-bottom-color: var(--dsw-alias-state-warning-primary, #d97757); }
/* Workspace picker rows: the project's path on a second, muted line under the
   name. The text rides on a pseudo-element (the attribute is the only thing this
   plugin writes), so React keeps owning every node it rendered. */
[class*="_itemLabel"][${WS_PATH_ATTRIBUTE}]::after {
	content: attr(${WS_PATH_ATTRIBUTE});
	display: block;
	margin-top: 1px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	color: var(--dsw-alias-label-tertiary, #81858c);
	font-size: 11px;
	line-height: 14px;
	font-weight: 400;
	letter-spacing: 0;
}

/* The footer's bottom row: the account stays on the left, the release block
   sits on the right at every sidebar width. The block remains a direct child of
   the footer so React keeps owning the account row; grid placement moves it
   without moving any React-owned node. The version value ellipsizes instead of
   wrapping the block below the account. */
[class*="_footArea"]:has(> [${VERSION_ATTRIBUTE}]) {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr);
	align-items: end;
	column-gap: 10px;
}
[class*="_footArea"]:has(> [${VERSION_ATTRIBUTE}]) > [class*="_footerActions"] { grid-column: 1 / -1; }
[class*="_footArea"]:has(> [${VERSION_ATTRIBUTE}]) > [${VERSION_ATTRIBUTE}] {
	grid-column: 2;
	grid-row: 2;
	width: 100%;
	border-top: none;
}
[class*="_footArea"]:has(> [${VERSION_ATTRIBUTE}]) > [class*="_settingsArea"] {
	grid-column: 1;
	grid-row: 2;
}
/* Sidebar footer release block: running version and npm's latest. */
[${VERSION_ATTRIBUTE}] {
	display: flex;
	flex-direction: column;
	gap: 1px;
	box-sizing: border-box;
	width: 100%;
	flex: none;
	padding: 5px 4px 7px;
	border-top: none;
	color: var(--dsw-alias-label-tertiary, #81858c);
	font-size: 11px;
	line-height: 15px;
	letter-spacing: 0;
	user-select: text;
}
[${VERSION_ATTRIBUTE}] .dsh-version-line {
	display: grid;
	grid-template-columns: 4.4em minmax(0, 1fr) auto;
	align-items: center;
	gap: 6px;
	min-width: 0;
}
[${VERSION_ATTRIBUTE}] .dsh-version-label { flex: none; }
[${VERSION_ATTRIBUTE}] .dsh-version-value {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	color: var(--dsw-alias-label-secondary, #5f6368);
	font-variant-numeric: tabular-nums;
}
[${VERSION_ATTRIBUTE}] .dsh-version-badge {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	flex: none;
	white-space: nowrap;
	font-size: 10px;
	line-height: 14px;
}
[${VERSION_ATTRIBUTE}] .dsh-version-badge::before {
	content: "";
	width: 5px;
	height: 5px;
	border-radius: 50%;
	background: currentColor;
}
[${VERSION_ATTRIBUTE}] .dsh-version-badge[data-state='current'] { color: var(--dsw-alias-state-success-primary, #16a34a); }
[${VERSION_ATTRIBUTE}] .dsh-version-badge[data-state='update'] { color: var(--dsw-alias-state-warn-label, #dd8629); }
[${VERSION_ATTRIBUTE}] .dsh-version-badge[data-state='failed'] { color: var(--dsw-alias-state-error-primary, #dc2626); }
[class*="_collapsed"] [${VERSION_ATTRIBUTE}] { display: none !important; }

/* Own-quota warning: a fixed strip over the top band that #root reserves. */
[${QUOTA_ATTRIBUTE}] {
	position: fixed;
	inset: 0 0 auto;
	z-index: 15;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	box-sizing: border-box;
	height: 32px;
	padding: 0 16px;
	border-bottom: 1px solid rgba(0, 0, 0, .12);
	background: var(--dsw-alias-state-warn-primary, #f59e0b);
	color: #1b1200;
	font-size: 13px;
	font-weight: 500;
	line-height: 20px;
	letter-spacing: 0;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
[${QUOTA_ATTRIBUTE}][hidden] { display: none !important; }
[${QUOTA_ATTRIBUTE}] .dsh-sdq-icon { display: inline-flex; flex: none; align-items: center; }
[${QUOTA_ATTRIBUTE}] .dsh-sdq-text { overflow: hidden; text-overflow: ellipsis; }
#root[${QUOTA_ROOT_ATTRIBUTE}] { box-sizing: border-box; padding-top: 32px; }
`;

		/** Comment-less tuning knobs: localized | numeric | iso, and when the year appears. */
		const FORMAT = "localized";
		const SHOW_YEAR = "auto"; // auto | always | never

		/** Panel copy, both shipped UI languages. */
		const STRINGS = {
			zh: {
				trigger: "日期视图",
				hoverPin: "固定侧栏",
				hoverReveal: "启用悬停展开",
				title: "日期视图",
				close: "关闭",
				show: "显示日期",
				updated: "最后活动",
				created: "首次对话",
				sort: "按日期排序",
				def: "默认（侧栏排序）",
				desc: "日期：新 → 旧",
				asc: "日期：旧 → 新",
				filter: "筛选日期",
				all: "全部",
				today: "今天",
				week: "近 7 天",
				month: "近 30 天",
				from: "从",
				to: "到",
				clear: "清除筛选",
				empty: "没有符合日期范围的会话",
				wsPlaceholder: "搜索工作区…",
				wsEmpty: "无匹配工作区",
				wsDefault: "默认工作区",
				ownQuota: "正在使用自己的额度！",
				currentVersion: "当前",
				latestVersion: "最新",
				upToDate: "已是最新",
				updateAvailable: "可更新",
				checking: "检查中…",
				checkFailed: "获取失败",
				gitTitle: "会话 git 版本：{branch}",
				gitMismatchTitle: "会话版本 {branch}，当前分支 {current}",
				gitSwitchTitle: "切换会话分支",
				gitSwitchHint: "悬停会话行后点绿色分支徽标切换",
				gitSwitchSearch: "筛选分支…",
				gitSwitchCurrent: "当前",
				gitSwitchSession: "会话",
				gitSwitchMeta: "当前：{current} · 会话：{branch}",
				gitSwitchLoading: "读取分支…",
				gitSwitchNoMatch: "没有匹配的分支",
				gitSwitchNoBranches: "没有本地分支",
				gitSwitchError: "读取分支失败",
				gitSwitchNotGit: "这个目录不是 git 仓库",
				gitSwitchUnknown: "没有这个会话的分支记录",
				gitConflictTitle: "无法切换：有本地改动",
				gitConflictBody: "切换到 {branch} 需要覆盖以下文件的本地改动：",
				gitConflictEmpty: "git 没有返回具体文件；切换仍被本地改动阻止。",
				gitConflictWarn: "确认后这些改动会被丢弃，且无法恢复。先提交或暂存（stash）更安全。",
				gitConflictCancel: "取消",
				gitConflictConfirm: "丢弃并切换",
				gitConflictBusy: "切换中…",
				gitConflictRetry: "仍然无法切换。如果刚更新过插件，请重启 DSH 加载新版 Host。",
				gitSwitchForced: "已丢弃本地改动，切换到 {branch}",
				gitSwitchMissing: "本地不存在分支 {branch}",
				gitSwitchFailed: "无法切换到 {branch}",
				gitSwitchDone: "会话已切换到 {branch}",
				gitSwitchSame: "会话分支已更新为 {branch}",
				gitSwitchNote: "切换只更新这个会话的记录；同一目录下的其他会话共享工作区。",
				ocSync: "同步 OpenCode 模型",
				ocSyncing: "同步中…",
				ocSynced: "已同步 {count} 个模型",
				ocNoChange: "已是最新",
				ocFailed: "同步失败",
				ocUnavailable: "没有可同步的 OpenCode 模型",
			},
			en: {
				trigger: "Date view",
				hoverPin: "Pin sidebar open",
				hoverReveal: "Enable hover reveal",
				title: "Date view",
				close: "Close",
				show: "Show date",
				updated: "Last activity",
				created: "First message",
				sort: "Sort by date",
				def: "Default (sidebar order)",
				desc: "Date: newest first",
				asc: "Date: oldest first",
				filter: "Filter by date",
				all: "All",
				today: "Today",
				week: "Last 7 days",
				month: "Last 30 days",
				from: "From",
				to: "To",
				clear: "Clear filter",
				empty: "No sessions in this date range",
				wsPlaceholder: "Search workspaces…",
				wsEmpty: "No matching workspaces",
				wsDefault: "Default workspace",
				ownQuota: "You are using your own quota!",
				currentVersion: "Current",
				latestVersion: "Latest",
				upToDate: "Up to date",
				updateAvailable: "Update",
				checking: "Checking…",
				checkFailed: "Failed",
				gitTitle: "Session git version: {branch}",
				gitMismatchTitle: "Session version {branch}, current branch {current}",
				gitSwitchTitle: "Switch session branch",
				gitSwitchHint: "Hover the row and click the green branch chip to switch",
				gitSwitchSearch: "Filter branches…",
				gitSwitchCurrent: "current",
				gitSwitchSession: "session",
				gitSwitchMeta: "Current: {current} · Session: {branch}",
				gitSwitchLoading: "Loading branches…",
				gitSwitchNoMatch: "No matching branches",
				gitSwitchNoBranches: "No local branches",
				gitSwitchError: "Could not read branches",
				gitSwitchNotGit: "This directory is not a git repository",
				gitSwitchUnknown: "No branch record for this session",
				gitConflictTitle: "Cannot switch: local changes",
				gitConflictBody: "Switching to {branch} would overwrite local changes in these files:",
				gitConflictEmpty: "git did not list the files, but local changes still block the switch.",
				gitConflictWarn: "Confirming discards these changes permanently. Committing or stashing them first is safer.",
				gitConflictCancel: "Cancel",
				gitConflictConfirm: "Discard and switch",
				gitConflictBusy: "Switching…",
				gitConflictRetry: "The switch is still refused. If you just updated the plugin, restart DSH to load the new Host.",
				gitSwitchForced: "Discarded local changes; switched to {branch}",
				gitSwitchMissing: "Branch {branch} does not exist locally",
				gitSwitchFailed: "Could not switch to {branch}",
				gitSwitchDone: "Session switched to {branch}",
				gitSwitchSame: "Session branch updated to {branch}",
				gitSwitchNote: "Switching updates only this session's record; other sessions in the same directory share the working tree.",
				ocSync: "Sync OpenCode models",
				ocSyncing: "Syncing…",
				ocSynced: "Synced {count} model(s)",
				ocNoChange: "Already up to date",
				ocFailed: "Sync failed",
				ocUnavailable: "No OpenCode models to sync",
			},
		};

		/** Styles for the model-picker OpenCode sync row. */
		const OPENCODE_CSS = `
.dsh-opencode-sync {
	box-sizing: border-box;
	display: flex;
	align-items: center;
	gap: 6px;
	width: auto;
	min-width: 100%;
	min-height: 34px;
	margin: 0;
	padding: 5px 7px;
	border: 0;
	border-radius: var(--dsw-radius-md, 8px);
	background: transparent;
	color: inherit;
	font: inherit;
	text-align: left;
	cursor: pointer;
}
.dsh-opencode-sync:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, .05)); }
.dsh-opencode-sync:disabled { color: var(--dsw-alias-label-dimmed, #999); cursor: default; }
.dsh-opencode-sync-icon { flex: none; color: var(--dsw-alias-label-caption, #8a8f98); font-size: 13px; line-height: 1; }
.dsh-opencode-sync-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.dsh-opencode-sync-state { flex: none; color: var(--dsw-alias-label-caption, #8a8f98); font-size: 10px; }
`;

		/** Calendar glyph matching the sidebar's 16px outline icon set. */
		const BRANCH_SVG = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="4.7" cy="3.6" r="1.6" stroke="currentColor" stroke-width="1.2"/><circle cx="4.7" cy="12.4" r="1.6" stroke="currentColor" stroke-width="1.2"/><circle cx="11.3" cy="6.1" r="1.6" stroke="currentColor" stroke-width="1.2"/><path d="M4.7 5.2v5.6M11.3 7.7c0 2.3-2.6 2.7-4.6 3.2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
		const CALENDAR_SVG = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="10" rx="2"></rect><path d="M2.5 6.5h11M5.5 2.5v2M10.5 2.5v2"></path></svg>`;
		/** Pin glyph for the hover-reveal toggle. */
		const PIN_SVG = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2.5h4l-.5 3 2 2v1H8.5V13h-1V8.5H4.5v-1l2-2z"></path></svg>`;

		/** Filled warning triangle; the amber cutout matches the strip background. */
		const WARNING_SVG = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M7.13 1.93a1 1 0 0 1 1.74 0l6.2 10.74a1 1 0 0 1-.87 1.5H1.8a1 1 0 0 1-.87-1.5z" fill="currentColor"></path><path d="M8 5.4v4.2" stroke="#f59e0b" stroke-width="1.4" stroke-linecap="round"></path><circle cx="8" cy="12" r=".8" fill="#f59e0b"></circle></svg>`;

		/** Cached `Intl.DateTimeFormat` instances keyed by language + year presence. */
		const FORMATTERS = new Map();

		/** Zero-pad a one-digit number. @param value - non-negative integer. @returns two characters. */
		function pad2(value) {
			return value < 10 ? `0${value}` : String(value);
		}

		/**
		* Format one instant with the browser's locale data ("10月29日", "Oct 29").
		* @param epochMs - Instant in epoch milliseconds.
		* @param withYear - Whether the year participates.
		* @param language - Active locale id (a BCP 47 tag).
		* @returns The localized calendar day.
		*/
		function localizedDay(epochMs, withYear, language) {
			const key = `${language}|${withYear ? 1 : 0}`;
			let formatter = FORMATTERS.get(key);
			if (formatter === undefined) {
				const options = withYear ? { year: "numeric", month: "short", day: "numeric" } : { month: "short", day: "numeric" };
				try {
					formatter = new Intl.DateTimeFormat(language, options);
				} catch {
					// An unregistered tag still gets a sensible day rather than no label.
					formatter = new Intl.DateTimeFormat(undefined, options);
				}
				FORMATTERS.set(key, formatter);
			}
			return formatter.format(epochMs);
		}

		/**
		* Format one instant as a calendar day, in the app's language.
		* @param epochMs - Session timestamp in epoch milliseconds.
		* @param nowMs - Current instant, deciding whether the year is needed.
		* @param language - Lowercased active locale id (or browser language).
		* @returns Display label, or "" for an unusable timestamp.
		*/
		function formatDay(epochMs, nowMs, language) {
			const date = new Date(epochMs);
			if (!Number.isFinite(date.getTime())) return "";
			const year = date.getFullYear();
			const month = date.getMonth() + 1;
			const day = date.getDate();
			if (FORMAT === "iso") return `${year}-${pad2(month)}-${pad2(day)}`;
			const withYear = SHOW_YEAR === "always" || (SHOW_YEAR === "auto" && year !== new Date(nowMs).getFullYear());
			if (FORMAT === "numeric") return `${withYear ? `${year}-` : ""}${pad2(month)}-${pad2(day)}`;
			return localizedDay(epochMs, withYear, language);
		}

		/**
		* Read the active UI language without requiring the locale service.
		* @param ctx - Client root context (locale may or may not be loaded).
		* @returns Lowercased language id, never empty.
		*/
		function activeLanguage(ctx) {
			try {
				const active = ctx.get("locale")?.getSnapshot?.().active;
				if (typeof active === "string" && active !== "") return active.toLowerCase();
			} catch {
				// Locale is optional here; fall through to the document.
			}
			if (typeof document !== "undefined" && typeof document.documentElement.lang === "string" && document.documentElement.lang !== "") {
				return document.documentElement.lang.toLowerCase();
			}
			if (typeof navigator !== "undefined" && typeof navigator.language === "string" && navigator.language !== "") {
				return navigator.language.toLowerCase();
			}
			return "en";
		}

		/** Start of the local calendar day containing `ms`. @param ms - instant. @returns midnight epoch ms. */
		function startOfDay(ms) {
			const date = new Date(ms);
			return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
		}

		/** End of the local calendar day containing `ms`. @param ms - instant. @returns last millisecond. */
		function endOfDay(ms) {
			const date = new Date(ms);
			return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime() - 1;
		}

		/**
		* Parse a `YYYY-MM-DD` input value as local midnight.
		* @param value - input value.
		* @returns epoch ms, or undefined for an incomplete value.
		*/
		function parseDay(value) {
			const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
			if (match === null) return undefined;
			const ms = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime();
			return Number.isFinite(ms) ? ms : undefined;
		}
		//#endregion

		//#region DOM helpers
		/**
		* Whether one direct child is the row's clock cell (CSS-module local `time`).
		* @param element - Direct child of a session row.
		* @returns true for the clock span.
		*/
		function isTimeSpan(element) {
			if (element.tagName !== "SPAN") return false;
			const className = typeof element.className === "string" ? element.className : "";
			for (const token of className.split(/\s+/)) {
				if (token.endsWith("_time")) return true;
			}
			return false;
		}

		/**
		* Find the clock span inside one row, tolerating a renamed CSS-module hash.
		* @param row - `data-row-key="session:<id>"` element.
		* @returns The clock span, or undefined when the row has no clock (blank row).
		*/
		function findTimeSpan(row) {
			for (const child of row.children) {
				if (isTimeSpan(child)) return child;
			}
			// Fallback for a build whose CSS-module local no longer ends in `_time`:
			// the row renders slot, title, clock, [pin], actions as direct spans.
			const spans = [];
			for (const child of row.children) {
				if (child.tagName === "SPAN") spans.push(child);
			}
			const candidate = spans[2];
			if (candidate === undefined) return undefined;
			if (candidate.querySelector("button, svg") !== null) return undefined;
			const text = (candidate.textContent ?? "").trim();
			return text.length <= 12 ? candidate : undefined;
		}

		/**
		* Find the title span inside one row, tolerating a renamed CSS-module hash.
		* @param row - `data-row-key="session:<id>"` element.
		* @returns The title span, or undefined when the row has no title cell.
		*/
		function findTitleSpan(row) {
			for (const child of row.children) {
				if (child.tagName !== "SPAN") continue;
				const className = typeof child.className === "string" ? child.className : "";
				for (const token of className.split(/\s+/)) {
					if (token.endsWith("_title")) return child;
				}
			}
			// Fallback for a build whose CSS-module local no longer ends in `_title`:
			// the row renders slot, title, clock, [pin], actions as direct spans.
			const spans = [];
			for (const child of row.children) {
				if (child.tagName === "SPAN") spans.push(child);
			}
			return spans[1];
		}

		/** Session id carried by one row. @param row - session row. @returns id or undefined. */
		function sessionIdOf(row) {
			const key = row.getAttribute("data-row-key") ?? "";
			return key.startsWith(SESSION_KEY_PREFIX) ? key.slice(SESSION_KEY_PREFIX.length) : undefined;
		}
		//#endregion

		//#region plugin
		/**
		* Model-picker row that runs the Host OpenCode sync on demand.
		*
		* The row stays out of the menu until the Host reports a syncable
		* OpenCode catalog, so installs without OpenCode see the native picker
		* unchanged. Successful syncs refresh the model catalog through the
		* Host's own settings events, which is why the menu updates in place.
		*
		* @param react - React module supplied by the module loader.
		* @param ctx - client context used for the active language.
		* @param props - slot props: locked, dismiss, reportFailure.
		* @returns a React element, or null while the row should stay hidden.
		*/
		function OpenCodeSyncOption(react, ctx, props) {
			const [phase, setPhase] = react.useState("idle");
			const [detail, setDetail] = react.useState("");
			const [visible, setVisible] = react.useState(false);
			const copy = STRINGS[activeLanguage(ctx).startsWith("zh") ? "zh" : "en"];
			react.useEffect(() => {
				let cancelled = false;
				const controller = new AbortController();
				fetch(OPENCODE_STATUS_ROUTE, { signal: controller.signal, credentials: "same-origin", headers: { accept: "application/json" } })
					.then((response) => (response.ok ? response.json() : null))
					.then((body) => {
						if (cancelled || body === null) return;
						const status = body.last?.status;
						setVisible(body.enabled === true && (status === "ok" || status === "error" || status === "conflict"));
					})
					.catch(() => {});
				return () => {
					cancelled = true;
					controller.abort();
				};
			}, []);
			if (!visible) return null;
			const busy = phase === "busy";
			const disabled = props.locked === true || busy;
			const run = async () => {
				if (disabled) return;
				setPhase("busy");
				setDetail("");
				try {
					const response = await fetch(OPENCODE_SYNC_ROUTE, { method: "POST", credentials: "same-origin", headers: { accept: "application/json" } });
					const body = await response.json().catch(() => null);
					if (!response.ok || body === null) throw new Error(String(response.status));
					if (body.status === "ok") {
						const count = (body.added ?? 0) + (body.updated ?? 0);
						setPhase("done");
						setDetail(count > 0 ? copy.ocSynced.replace("{count}", String(count)) : copy.ocNoChange);
						return;
					}
					if (body.status === "no-opencode" || body.status === "no-routes" || body.status === "unavailable" || body.status === "disabled") {
						setPhase("idle");
						setDetail(copy.ocUnavailable);
						return;
					}
					throw new Error(body.error ?? body.status);
				} catch (error) {
					setPhase("idle");
					setDetail(copy.ocFailed);
					props.reportFailure?.(copy.ocFailed + ": " + (error instanceof Error ? error.message : String(error)));
				}
			};
			return react.createElement(
				"button",
				{
					type: "button",
					role: "menuitem",
					className: "dsh-opencode-sync",
					disabled,
					onClick: () => {
						void run();
					},
					title: copy.ocSync,
				},
				react.createElement("span", { className: "dsh-opencode-sync-icon", "aria-hidden": "true" }, "⟳"),
				react.createElement("span", { className: "dsh-opencode-sync-label" }, busy ? copy.ocSyncing : copy.ocSync),
				detail === "" ? null : react.createElement("span", { className: "dsh-opencode-sync-state" }, detail),
			);
		}

		/** Required service: the public sessions store this plugin reads timestamps from. */
		const inject = ["sessions"];

		/**
		* Install the date labels and the date-view panel.
		* @param ctx - Client root context with `sessions` injected.
		*/
		function apply(ctx) {
			if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
			const sessions = ctx.get("sessions");
			if (sessions === undefined || sessions.list === undefined) return;

			const state = loadState();
			let frame = 0;
			let fetching = false;
			let lastAppliedKey = "";
			let panel = null;
			let trigger = null;
			let triggerHolder = null;
			let emptyHint = null;
			let sortedParents = new Set();
			let disposed = false;
			let quotaBanner = null;
			let quotaShown = false;
			let lastProvider;
			let versionRow = null;
			let versionKey = "";
			let versionTimer = 0;
			let fetchingVersion = false;
			const versionInfo = { latest: undefined, checkedAt: 0, attemptedAt: 0, loading: true, failed: false };
			/** Session id → recorded branch, and cwd → current branch, from the Host half. */
			const gitInfo = { sessions: new Map(), current: new Map(), at: 0 };
			/** True while one branch-map request is in flight. */
			let fetchingGit = false;
			/** Blank Session id → last branch re-record instant. */
			const blankRecordAt = new Map();
			let gitToast = null;
			let gitToastTimer = 0;
			/** Open session branch picker, or null. */
			let gitPicker = null;
			/** Open conflict-confirmation dialog, or null. */
			let gitConfirm = null;
			/** Composer-toolbar branch switcher, its label, and its wrapper. */
			let composerTrigger = null;
			let composerLabel = null;
			let composerWrap = null;

			/** Current dictionary. @returns the panel strings for the active language. */
			const t = () => (activeLanguage(ctx).startsWith("zh") ? STRINGS.zh : STRINGS.en);

			/** Coalesce DOM work into one animation frame. */
			const schedule = () => {
				if (frame !== 0) return;
				frame = typeof requestAnimationFrame === "function"
					? requestAnimationFrame(() => {
						frame = 0;
						applyView();
					})
					: setTimeout(() => {
						frame = 0;
						applyView();
					}, 0);
			};

			//#region persistence
			/**
			* Read persisted preferences; unknown values fall back to defaults.
			* @returns Mutable view state (createdAt cache included).
			*/
			function loadState() {
				const next = { source: "updated", sort: "default", range: "all", from: "", to: "", createdAt: new Map(), createdAtAt: 0 };
				try {
					const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
					if (raw !== null && typeof raw === "object") {
						if (raw.source === "created") next.source = "created";
						if (raw.sort === "desc" || raw.sort === "asc") next.sort = raw.sort;
						if (raw.range === "today" || raw.range === "week" || raw.range === "month" || raw.range === "custom") next.range = raw.range;
						if (typeof raw.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.from)) next.from = raw.from;
						if (typeof raw.to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.to)) next.to = raw.to;
					}
				} catch {
					// Storage may be unavailable; defaults still work.
				}
				if (next.range === "custom" && next.from === "" && next.to === "") next.range = "all";
				return next;
			}

			/** Persist the preference slice (never the transient caches). */
			function saveState() {
				try {
					localStorage.setItem(STORAGE_KEY, JSON.stringify({
						source: state.source,
						sort: state.sort,
						range: state.range,
						from: state.from,
						to: state.to,
					}));
				} catch {
					// Persistence is best-effort.
				}
			}
			//#endregion

			//#region own-quota alert
			/**
			* Provider id selected for the conversation on screen. The composer's model
			* trigger is the live source (its label carries `data-provider-id`); when no
			* composer is mounted (entry pages, plugin manager) the selected Session's
			* durable model-selection projection stands in.
			* @returns provider id, or undefined when neither source knows one.
			*/
			function providerIdNow() {
				const trigger = document.querySelector('button[aria-haspopup="menu"] [data-provider-id]')
					?? document.querySelector('[class*="_triggerLabel"] [data-provider-id]');
				if (trigger !== null) {
					const id = trigger.getAttribute("data-provider-id");
					if (typeof id === "string" && id !== "") return id;
				}
				const snapshot = sessions.list.getSnapshot();
				for (const row of Object.values(snapshot.byId ?? {})) {
					if ((row.retainedBy?.mainView ?? 0) <= 0) continue;
					const selection = row.projectionValues?.modelSelection;
					const provider = selection?.next?.provider ?? selection?.lastUsed?.provider;
					if (typeof provider === "string" && provider !== "") return provider;
				}
				return undefined;
			}

			/**
			* Create the fixed top strip once. Its text is filled in by
			* {@link updateQuotaBanner}; the stylesheet owns its appearance.
			* @returns the banner element.
			*/
			function ensureQuotaBanner() {
				if (quotaBanner !== null && quotaBanner.isConnected) return quotaBanner;
				quotaBanner = document.createElement("div");
				quotaBanner.setAttribute(QUOTA_ATTRIBUTE, "");
				quotaBanner.setAttribute("role", "alert");
				const icon = document.createElement("span");
				icon.className = "dsh-sdq-icon";
				icon.innerHTML = WARNING_SVG;
				const text = document.createElement("span");
				text.className = "dsh-sdq-text";
				quotaBanner.append(icon, text);
				document.body.appendChild(quotaBanner);
				return quotaBanner;
			}

			/**
			* Show or hide the own-quota strip from the last known provider. The last
			* provider is retained while no composer or projection is available, so
			* opening the plugin manager does not dismiss the warning.
			*/
			function updateQuotaBanner() {
				if (disposed) return;
				const provider = providerIdNow();
				if (provider !== undefined) lastProvider = provider;
				const own = lastProvider !== undefined && OWN_QUOTA_PROVIDERS.has(lastProvider);
				if (own) {
					const strings = t();
					const banner = ensureQuotaBanner();
					if (banner.hidden) banner.hidden = false;
					const text = banner.querySelector(".dsh-sdq-text");
					if (text !== null && text.textContent !== strings.ownQuota) text.textContent = strings.ownQuota;
					if (banner.getAttribute("aria-label") !== strings.ownQuota) banner.setAttribute("aria-label", strings.ownQuota);
					const root = document.getElementById("root");
					if (root !== null && !root.hasAttribute(QUOTA_ROOT_ATTRIBUTE)) root.setAttribute(QUOTA_ROOT_ATTRIBUTE, "");
					quotaShown = true;
					return;
				}
				if (!quotaShown) return;
				quotaShown = false;
				if (quotaBanner !== null) quotaBanner.hidden = true;
				document.getElementById("root")?.removeAttribute(QUOTA_ROOT_ATTRIBUTE);
			}
			//#endregion

			//#region version row
			/**
			* Running release from the page's boot manifest.
			* @returns `{ version, commit? }`, or undefined for an unversioned graph.
			*/
			function currentRelease() {
				try {
					const release = window.__DSH_BOOT__?.release;
					if (release !== null && typeof release === "object" && typeof release.version === "string" && release.version !== "") return release;
				} catch {
					// A build without a readable boot graph simply shows no current version.
				}
				return undefined;
			}

			/**
			* Add the display prefix once.
			* @param value - version string, or undefined.
			* @returns displayed version text.
			*/
			function formatVersion(value) {
				if (typeof value !== "string" || value === "") return "—";
				return value.startsWith("v") ? value : `v${value}`;
			}

			/**
			* Ensure the footer release block exists. It stays a direct child of the
			* footer; the stylesheet places it beside the account at the bottom.
			* @returns the block, or null before the sidebar footer mounts.
			*/
			function ensureVersionRow() {
				if (versionRow !== null && versionRow.isConnected) return versionRow;
				versionRow = null;
				versionKey = "";
				const foot = document.querySelector('[class*="_footArea"]');
				if (foot === null) return null;
				const row = document.createElement("div");
				row.setAttribute(VERSION_ATTRIBUTE, "");
				row.className = "dsh-version";
				const settings = foot.querySelector(':scope > [class*="_settingsArea"]');
				if (settings !== null) foot.insertBefore(row, settings);
				else foot.appendChild(row);
				versionRow = row;
				return row;
			}

			/**
			* Draw the running and latest versions into the footer. Rebuilds only when
			* a displayed value, state, or language changed.
			*/
			function updateVersionRow() {
				if (disposed) return;
				const row = ensureVersionRow();
				if (row === null) return;
				const strings = t();
				const release = currentRelease();
				const current = release?.version;
				const latest = versionInfo.latest;
				const language = activeLanguage(ctx);
				const key = `${current ?? ""}|${latest ?? ""}|${versionInfo.loading ? 1 : 0}|${versionInfo.failed ? 1 : 0}|${versionInfo.checkedAt}|${language}`;
				if (key === versionKey) return;
				versionKey = key;

				const currentLine = document.createElement("div");
				currentLine.className = "dsh-version-line";
				const currentLabel = document.createElement("span");
				currentLabel.className = "dsh-version-label";
				currentLabel.textContent = strings.currentVersion;
				const currentValue = document.createElement("span");
				currentValue.className = "dsh-version-value";
				currentValue.textContent = formatVersion(current);
				if (typeof release?.commit === "string" && release.commit !== "") currentValue.title = `${formatVersion(current)} (${release.commit})`;
				currentLine.append(currentLabel, currentValue);

				const latestLine = document.createElement("div");
				latestLine.className = "dsh-version-line";
				const latestLabel = document.createElement("span");
				latestLabel.className = "dsh-version-label";
				latestLabel.textContent = strings.latestVersion;
				const latestValue = document.createElement("span");
				latestValue.className = "dsh-version-value";
				latestValue.textContent = formatVersion(latest);
				if (latest !== undefined) {
					const checked = versionInfo.checkedAt > 0 ? ` · ${new Date(versionInfo.checkedAt).toLocaleString(language)}` : "";
					latestValue.title = `${formatVersion(latest)}${checked}`;
				}
				latestLine.append(latestLabel, latestValue);

				let state;
				let badgeText;
				if (latest === undefined) {
					state = versionInfo.loading ? "unknown" : "failed";
					badgeText = versionInfo.loading ? strings.checking : strings.checkFailed;
				} else if (current === undefined) {
					state = "unknown";
					badgeText = "";
				} else if (latest === current) {
					state = "current";
					badgeText = strings.upToDate;
				} else {
					state = "update";
					badgeText = strings.updateAvailable;
				}
				if (badgeText !== "") {
					const badge = document.createElement("span");
					badge.className = "dsh-version-badge";
					badge.dataset.state = state;
					badge.textContent = badgeText;
					latestLine.append(badge);
				}
				row.replaceChildren(currentLine, latestLine);
			}

			/**
			* One JSON GET with a deadline; failures resolve to undefined.
			* @param url - request URL.
			* @param options - fetch options.
			* @returns parsed JSON, or undefined on any failure.
			*/
			async function fetchJson(url, options = {}) {
				const controller = new AbortController();
				const timer = setTimeout(() => controller.abort(), VERSION_TIMEOUT_MS);
				try {
					const response = await fetch(url, { ...options, signal: controller.signal });
					if (!response.ok) return undefined;
					return await response.json();
				} catch {
					return undefined;
				} finally {
					clearTimeout(timer);
				}
			}

			/**
			* Refresh npm's latest version. The Host route is preferred because it is
			* cached and unaffected by browser CORS/proxy rules; the public npm
			* manifest is a fallback for an older Host half.
			*/
			async function refreshLatestVersion(force = false) {
				if (disposed || fetchingVersion) return;
				const now = Date.now();
				if (force && now - versionInfo.attemptedAt < VERSION_FOREGROUND_MS) return;
				fetchingVersion = true;
				versionInfo.attemptedAt = now;
				versionInfo.loading = true;
				updateVersionRow();
				try {
					let latest;
					const url = force ? `${VERSION_HOST_ROUTE}?refresh=1` : VERSION_HOST_ROUTE;
					const host = await fetchJson(url, { credentials: "same-origin", headers: { accept: "application/json" } });
					if (typeof host?.latest === "string" && host.latest !== "") latest = host.latest;
					if (latest === undefined) {
						const npm = await fetchJson(VERSION_NPM_ROUTE, { headers: { accept: "application/json" } });
						if (typeof npm?.version === "string" && npm.version !== "") latest = npm.version;
					}
					if (latest !== undefined) {
						versionInfo.latest = latest;
						versionInfo.failed = false;
						versionInfo.checkedAt = Date.now();
					} else {
						versionInfo.failed = versionInfo.latest === undefined;
					}
				} finally {
					versionInfo.loading = false;
					fetchingVersion = false;
					updateVersionRow();
				}
			}
			//#endregion

			//#region creation times
			/**
			* Fetch the id → createdAt map from the Host half (throttled unless forced).
			* @param force - ignore the throttle interval.
			*/
			async function refreshCreatedAt(force = false) {
				const now = Date.now();
				if (fetching) return;
				if (!force && now - state.createdAtAt < 15000) return;
				fetching = true;
				try {
					const response = await fetch(ROUTE, { credentials: "same-origin", headers: { accept: "application/json" } });
					if (!response.ok) return;
					const body = await response.json();
					if (body === null || typeof body !== "object" || body.sessions === null || typeof body.sessions !== "object") return;
					const next = new Map();
					for (const [id, value] of Object.entries(body.sessions)) {
						if (typeof value === "number" && Number.isFinite(value)) next.set(id, value);
					}
					state.createdAt = next;
					schedule();
				} catch {
					// The Host route appears after the plugin's Host half reloads; retry later.
				} finally {
					state.createdAtAt = Date.now();
					fetching = false;
				}
			}

			/**
			* The instant this row's selected source names.
			* @param id - Session id.
			* @param summary - current session summary, when listed.
			* @returns epoch ms, or undefined when unavailable.
			*/
			function dateFor(id, summary) {
				if (id !== undefined && state.source === "created") {
					const created = state.createdAt.get(id);
					if (typeof created === "number") return created;
				}
				return summary?.updatedAt;
			}
			//#endregion

			//#region session git versions
			/**
			* Fetch the Session id → branch map and each directory's current branch.
			* @param force - ignore the throttle interval.
			*/
			async function refreshGit(force = false) {
				if (disposed || fetchingGit) return;
				if (!force && Date.now() - gitInfo.at < GIT_REFRESH_MS) return;
				fetchingGit = true;
				try {
					const response = await fetch(GIT_ROUTE, { credentials: "same-origin", headers: { accept: "application/json" } });
					if (!response.ok) return;
					const body = await response.json();
					if (body === null || typeof body !== "object") return;
					const sessionsNext = new Map();
					for (const [id, value] of Object.entries(body.sessions ?? {})) {
						if (value === null || typeof value !== "object") continue;
						if (typeof value.branch !== "string" || value.branch === "") continue;
						sessionsNext.set(id, {
							branch: value.branch,
							cwd: typeof value.cwd === "string" ? value.cwd : "",
							inferred: value.inferred === true,
							detached: value.detached === true,
						});
					}
					const currentNext = new Map();
					for (const [cwd, value] of Object.entries(body.current ?? {})) {
						if (typeof value === "string" && value !== "") currentNext.set(cwd, value);
					}
					gitInfo.sessions = sessionsNext;
					gitInfo.current = currentNext;
					gitInfo.at = Date.now();
					schedule();
				} catch {
					// The Host route appears after the plugin's Host half reloads; retry later.
				} finally {
					fetchingGit = false;
					syncBlankRecord();
				}
			}

			/**
			* Id of the Session the main view currently shows.
			* @returns Session id, or undefined when no Session is retained.
			*/
			function activeSessionId() {
				const snapshot = sessions.list.getSnapshot();
				let active;
				for (const [id, row] of Object.entries(snapshot.byId ?? {})) {
					if ((row.retainedBy?.mainView ?? 0) > 0) active = id;
				}
				return active;
			}

			/**
			* Keep the badge of a reused blank Session honest: the app recycles a
			* blank Session for the next conversation, so its record can name an
			* older checkout. Only the record is refreshed from the current HEAD;
			* the working tree is never switched. All branch changes are explicit,
			* through the row's branch picker.
			*/
			function syncBlankRecord() {
				if (disposed) return;
				const active = activeSessionId();
				if (active === undefined) return;
				const summary = sessions.list.getSnapshot().byId?.[active];
				if (summary?.blank !== true) return;
				const last = blankRecordAt.get(active) ?? 0;
				if (Date.now() - last < GIT_BLANK_RECORD_MS) return;
				blankRecordAt.set(active, Date.now());
				void recordSessionCurrent(active);
			}

			/**
			* Ask the Host to re-record one Session's branch without switching.
			* @param id - Session id.
			*/
			async function recordSessionCurrent(id) {
				const body = await fetchJson(GIT_RECORD_ROUTE, {
					method: "POST",
					credentials: "same-origin",
					headers: { "content-type": "application/json", accept: "application/json" },
					body: JSON.stringify({ sessionId: id }),
				});
				if (body === undefined || body === null || typeof body !== "object" || disposed) return;
				if (body.status === "ok") await refreshGit(true);
			}

			/**
			* Ensure the composer toolbar's branch switcher. The app exposes the
			* `conversation.input.left` slot as a direct child of the input tools row;
			* the button is inserted after it, so it sits between the mode pills and
			* the model picker without touching a React-owned child list.
			* @returns the trigger button, or null when the composer is not mounted.
			*/
			function ensureComposerBranch() {
				const slot = document.querySelector('[data-slot="conversation.input.left"]');
				if (!(slot instanceof HTMLElement) || slot.parentElement === null) {
					composerWrap?.remove();
					composerWrap = null;
					composerTrigger = null;
					composerLabel = null;
					return null;
				}
				if (composerWrap !== null && composerWrap.isConnected && composerWrap.previousElementSibling === slot) return composerTrigger;
				composerWrap?.remove();
				composerWrap = document.createElement("div");
				composerWrap.className = "dsh-git-composer";
				const button = document.createElement("button");
				button.type = "button";
				button.className = "dsh-git-composer-trigger";
				button.setAttribute(COMPOSER_ATTRIBUTE, "");
				button.setAttribute("aria-haspopup", "dialog");
				button.innerHTML = BRANCH_SVG;
				const label = document.createElement("span");
				label.className = "dsh-git-composer-label";
				button.append(label);
				button.addEventListener("click", (event) => {
					event.preventDefault();
					event.stopPropagation();
					const active = activeSessionId();
					if (active === undefined) return;
					if (gitPicker !== null && gitPicker.anchor === button) {
						closeGitPicker();
						return;
					}
					openGitPicker(active, button);
				});
				composerWrap.append(button);
				slot.after(composerWrap);
				composerTrigger = button;
				composerLabel = label;
				return button;
			}

			/**
			* Point the composer switcher at the active Session's directory: label the
			* checkout's current branch, and hide it when the directory has no branch
			* or no Session is retained.
			*/
			function syncComposerBranch() {
				const button = ensureComposerBranch();
				if (button === null || composerLabel === null || composerWrap === null) return;
				const active = activeSessionId();
				const entry = active === undefined ? undefined : gitInfo.sessions.get(active);
				const current = entry === undefined ? undefined : gitInfo.current.get(entry.cwd);
				if (active === undefined || entry === undefined || current === undefined || current === "") {
					composerWrap.hidden = true;
					return;
				}
				composerWrap.hidden = false;
				if (composerLabel.textContent !== current) composerLabel.textContent = current;
				const strings = t();
				const mismatch = entry.branch !== current;
				const title = mismatch
					? strings.gitMismatchTitle.replace("{branch}", entry.branch).replace("{current}", current)
					: strings.gitTitle.replace("{branch}", entry.branch);
				const hint = `${title} · ${strings.gitSwitchTitle}`;
				if (button.title !== hint) button.title = hint;
				if (button.getAttribute("aria-label") !== hint) button.setAttribute("aria-label", hint);
				button.toggleAttribute(GIT_MISMATCH_ATTRIBUTE, mismatch);
			}

			/**
			* Show one transient git notice; a new notice replaces the previous one.
			* @param text - message.
			* @param tone - `switched` or `warn`.
			*/
			function showGitToast(text, tone) {
				if (disposed) return;
				if (gitToast !== null) gitToast.remove();
				if (gitToastTimer !== 0) clearTimeout(gitToastTimer);
				gitToast = document.createElement("div");
				gitToast.className = "dsh-git-toast";
				gitToast.dataset.tone = tone;
				gitToast.setAttribute("role", "status");
				gitToast.textContent = text;
				document.body.appendChild(gitToast);
				gitToastTimer = window.setTimeout(() => {
					gitToast?.remove();
					gitToast = null;
					gitToastTimer = 0;
				}, 6000);
			}

			/**
			* Stamp one row's clock span with the Session's recorded branch. A mismatch
			* with the directory's current branch turns the pill amber and explains both
			* versions in the native tooltip.
			* @param span - the row's clock span.
			* @param id - Session id.
			* @param language - active language id.
			*/
			function stampGit(span, id, language) {
				const entry = id === undefined ? undefined : gitInfo.sessions.get(id);
				const label = entry?.branch ?? "";
				const row = span.closest(ROW_SELECTOR);
				if (label === "") {
					if (span.hasAttribute(GIT_ATTRIBUTE)) {
						span.removeAttribute(GIT_ATTRIBUTE);
						span.removeAttribute(GIT_MISMATCH_ATTRIBUTE);
						span.removeAttribute("title");
					}
					row?.querySelector(`[${GIT_ACTION_ATTRIBUTE}]`)?.remove();
					return;
				}
				if (span.getAttribute(GIT_ATTRIBUTE) !== label) span.setAttribute(GIT_ATTRIBUTE, label);
				const current = entry.cwd === "" ? undefined : gitInfo.current.get(entry.cwd);
				const mismatch = typeof current === "string" && current !== entry.branch;
				if (mismatch) span.setAttribute(GIT_MISMATCH_ATTRIBUTE, current);
				else if (span.hasAttribute(GIT_MISMATCH_ATTRIBUTE)) span.removeAttribute(GIT_MISMATCH_ATTRIBUTE);
				const strings = language.startsWith("zh") ? STRINGS.zh : STRINGS.en;
				const title = mismatch
					? strings.gitMismatchTitle.replace("{branch}", entry.branch).replace("{current}", current)
					: strings.gitTitle.replace("{branch}", entry.branch);
				const titleWithHint = `${title} · ${strings.gitSwitchHint}`;
				if (span.title !== titleWithHint) span.title = titleWithHint;
				const action = ensureGitSwitch(row, id);
				if (action !== null) {
					if (action.textContent !== label) action.textContent = label;
					const actionTitle = `${strings.gitSwitchTitle} · ${label}`;
					if (action.title !== actionTitle) action.title = actionTitle;
					action.setAttribute("aria-label", `${strings.gitSwitchTitle}: ${label}`);
					if (mismatch) action.setAttribute(GIT_MISMATCH_ATTRIBUTE, current);
					else action.removeAttribute(GIT_MISMATCH_ATTRIBUTE);
				}
			}

			/**
			* Ensure the row-action branch chip. It lives in the hover action strip
			* because the row's clock cell (with the informational pill) is hidden
			* while the strip is visible.
			* @param row - session row.
			* @param id - session id.
			* @returns chip button, or null when the row has no action strip.
			*/
			function ensureGitSwitch(row, id) {
				if (!(row instanceof Element) || id === undefined) return null;
				const actions = row.querySelector('[class*="_rowActions"]');
				if (actions === null) return null;
				let button = actions.querySelector(`[${GIT_ACTION_ATTRIBUTE}]`);
				if (!(button instanceof HTMLButtonElement)) {
					button?.remove();
					button = document.createElement("button");
					button.type = "button";
					button.className = "dsh-git-switch";
					button.setAttribute(GIT_ACTION_ATTRIBUTE, "");
					button.setAttribute("aria-haspopup", "dialog");
					button.addEventListener("click", (event) => {
						event.preventDefault();
						event.stopPropagation();
						const sessionId = button instanceof HTMLElement ? button.dataset.sessionId : undefined;
						if (typeof sessionId === "string" && sessionId !== "") openGitPicker(sessionId, button);
					});
					actions.prepend(button);
				}
				button.dataset.sessionId = id;
				return button;
			}

			/** Close and discard the floating branch picker. */
			function closeGitPicker() {
				if (gitPicker === null) return;
				const picker = gitPicker;
				gitPicker = null;
				picker.cleanup?.();
				picker.panel.remove();
			}

			/**
			* Open the session branch picker next to one row-action chip.
			* @param sessionId - session id.
			* @param anchor - row-action chip.
			*/
			function openGitPicker(sessionId, anchor) {
				if (disposed) return;
				const entry = gitInfo.sessions.get(sessionId);
				const strings = t();
				if (entry === undefined) {
					showGitToast(strings.gitSwitchUnknown, "warn");
					return;
				}
				closeGitPicker();
				const panel = document.createElement("div");
				panel.className = "dsh-git-panel";
				panel.setAttribute(GIT_PANEL_ATTRIBUTE, "");
				panel.setAttribute("role", "dialog");
				panel.setAttribute("aria-label", strings.gitSwitchTitle);
				const head = document.createElement("div");
				head.className = "dsh-git-head";
				const title = document.createElement("span");
				title.className = "dsh-git-title";
				title.textContent = strings.gitSwitchTitle;
				const close = document.createElement("button");
				close.type = "button";
				close.className = "dsh-git-close";
				close.setAttribute("aria-label", strings.close);
				close.textContent = "×";
				close.addEventListener("click", () => closeGitPicker());
				head.append(title, close);
				const meta = document.createElement("div");
				meta.className = "dsh-git-meta";
				const filter = document.createElement("input");
				filter.type = "search";
				filter.className = "dsh-git-filter";
				filter.placeholder = strings.gitSwitchSearch;
				filter.setAttribute("aria-label", strings.gitSwitchSearch);
				const list = document.createElement("div");
				list.className = "dsh-git-list";
				list.setAttribute("role", "listbox");
				const note = document.createElement("div");
				note.className = "dsh-git-note";
				note.textContent = strings.gitSwitchNote;
				panel.append(head, meta, filter, list, note);
				document.body.appendChild(panel);
				const picker = {
					panel,
					anchor,
					anchorRect: anchor.getBoundingClientRect(),
					sessionId,
					entry,
					meta,
					filter,
					list,
					loading: true,
					error: undefined,
					branches: [],
					current: gitInfo.current.get(entry.cwd),
					recorded: entry.branch,
					filterValue: "",
					busy: false,
					busyBranch: undefined,
					active: undefined,
					visibleBranches: [],
					request: 0,
					cleanup: undefined,
				};
				gitPicker = picker;
				filter.addEventListener("input", () => {
					picker.filterValue = filter.value;
					picker.active = undefined;
					renderGitBranches();
				});
				filter.addEventListener("keydown", (event) => {
					if (gitPicker !== picker || picker.busy) return;
					if (event.key === "ArrowDown" || event.key === "ArrowUp") {
						event.preventDefault();
						event.stopPropagation();
						const visible = picker.visibleBranches;
						if (visible.length === 0) return;
						const delta = event.key === "ArrowDown" ? 1 : -1;
						const index = visible.indexOf(picker.active);
						const next = index < 0
							? (delta > 0 ? 0 : visible.length - 1)
							: (index + delta + visible.length) % visible.length;
						picker.active = visible[next];
						renderGitBranches();
						return;
					}
					if (event.key === "Enter") {
						event.preventDefault();
						event.stopPropagation();
						const branch = picker.active;
						if (typeof branch === "string" && branch !== "") void switchGitBranch(picker, branch);
					}
				});
				const onPointerDown = (event) => {
					const target = event.target;
					if (!(target instanceof Node)) return;
					if (panel.contains(target)) return;
					if (typeof anchor.contains === "function" && anchor.contains(target)) return;
					closeGitPicker();
				};
				const onKeyDown = (event) => {
					if (event.key !== "Escape") return;
					event.preventDefault();
					closeGitPicker();
				};
				const onResize = () => closeGitPicker();
				const cleanup = () => {
					document.removeEventListener("pointerdown", onPointerDown, true);
					document.removeEventListener("keydown", onKeyDown, true);
					window.removeEventListener("resize", onResize);
				};
				picker.cleanup = cleanup;
				document.addEventListener("pointerdown", onPointerDown, true);
				document.addEventListener("keydown", onKeyDown, true);
				window.addEventListener("resize", onResize);
				renderGitPickerMeta();
				renderGitBranches();
				positionGitPicker();
				filter.focus();
				void loadGitBranches(picker);
			}

			/** Update the picker's current/recorded subline. */
			function renderGitPickerMeta() {
				if (gitPicker === null) return;
				const picker = gitPicker;
				const strings = t();
				picker.meta.textContent = strings.gitSwitchMeta
					.replace("{current}", picker.current ?? "?")
					.replace("{branch}", picker.recorded ?? "?");
			}

			/** Render the filtered local-branch list. */
			function renderGitBranches() {
				if (gitPicker === null) return;
				const picker = gitPicker;
				const strings = t();
				renderGitPickerMeta();
				picker.list.replaceChildren();
				if (picker.loading) {
					const loading = document.createElement("div");
					loading.className = "dsh-git-loading";
					loading.textContent = strings.gitSwitchLoading;
					picker.list.append(loading);
					return;
				}
				if (picker.error !== undefined) {
					const error = document.createElement("div");
					error.className = "dsh-git-empty";
					error.textContent = picker.error === "not-git" ? strings.gitSwitchNotGit : strings.gitSwitchError;
					picker.list.append(error);
					positionGitPicker();
					return;
				}
				const filter = picker.filterValue.trim().toLocaleLowerCase();
				const branches = picker.branches.filter((branch) => filter === "" || branch.toLocaleLowerCase().includes(filter));
				picker.visibleBranches = branches;
				if (branches.length === 0) {
					picker.active = undefined;
				} else if (picker.active === undefined || !branches.includes(picker.active)) {
					picker.active = filter === ""
						? (branches.includes(picker.current) ? picker.current : (branches.includes(picker.recorded) ? picker.recorded : branches[0]))
						: branches[0];
				}
				if (branches.length === 0) {
					const empty = document.createElement("div");
					empty.className = "dsh-git-empty";
					empty.textContent = picker.branches.length === 0 ? strings.gitSwitchNoBranches : strings.gitSwitchNoMatch;
					picker.list.append(empty);
					positionGitPicker();
					return;
				}
				const active = picker.active;
				for (const branch of branches) {
					const button = document.createElement("button");
					button.type = "button";
					button.className = "dsh-git-branch";
					button.dataset.branch = branch;
					button.setAttribute("role", "option");
					button.setAttribute("aria-selected", String(branch === active));
					if (branch === active) button.dataset.active = "true";
					button.disabled = picker.busy;
					if (picker.busyBranch === branch) {
						button.dataset.busy = "true";
						button.setAttribute("aria-busy", "true");
					}
					const name = document.createElement("span");
					name.className = "dsh-git-branch-name";
					name.textContent = branch;
					button.append(name);
					if (branch === picker.current) {
						const tag = document.createElement("span");
						tag.className = "dsh-git-tag";
						tag.dataset.kind = "current";
						tag.textContent = strings.gitSwitchCurrent;
						button.append(tag);
					}
					if (branch === picker.recorded) {
						const tag = document.createElement("span");
						tag.className = "dsh-git-tag";
						tag.dataset.kind = "session";
						tag.textContent = strings.gitSwitchSession;
						button.append(tag);
					}
					button.title = branch;
					button.addEventListener("click", () => {
						void switchGitBranch(picker, branch);
					});
					picker.list.append(button);
				}
				if (picker.active !== undefined) {
					const activeButton = [...picker.list.querySelectorAll(".dsh-git-branch")].find((button) => button.dataset.branch === picker.active);
					activeButton?.scrollIntoView({ block: "nearest" });
				}
				positionGitPicker();
			}

			/** Position the fixed picker beside the frozen anchor rectangle. */
			function positionGitPicker() {
				if (gitPicker === null) return;
				const picker = gitPicker;
				const panel = picker.panel;
				const rect = picker.anchorRect;
				const width = panel.offsetWidth || 248;
				const height = panel.offsetHeight;
				const margin = 8;
				const left = Math.max(margin, Math.min(window.innerWidth - width - margin, rect.left));
				const below = rect.bottom + 6;
				const above = Math.max(margin, rect.top - height - 6);
				// The composer sits at the bottom of the window; opening downward
				// would cover the input itself. Low anchors therefore flip above.
				const preferAbove = rect.top > window.innerHeight * 0.55;
				let top = below;
				if (height > 0) {
					if (preferAbove) top = above;
					else if (below + height > window.innerHeight - margin) top = above;
				}
				panel.style.left = `${Math.round(left)}px`;
				panel.style.top = `${Math.round(top)}px`;
			}

			/**
			* Load the local branch list for one picker.
			* @param picker - open picker.
			*/
			async function loadGitBranches(picker) {
				const request = ++picker.request;
				const body = await fetchJson(`${GIT_LIST_ROUTE}?sessionId=${encodeURIComponent(picker.sessionId)}`, {
					credentials: "same-origin",
					headers: { accept: "application/json" },
				});
				if (gitPicker !== picker || request !== picker.request || disposed) return;
				picker.loading = false;
				if (body === undefined || body === null || typeof body !== "object") {
					picker.error = "error";
					picker.branches = [];
				} else if (body.status === "ok") {
					picker.error = undefined;
					picker.branches = Array.isArray(body.branches)
						? body.branches.filter((branch) => typeof branch === "string" && branch !== "")
						: [];
					picker.current = typeof body.current === "string" ? body.current : undefined;
					picker.recorded = typeof body.branch === "string" ? body.branch : picker.recorded;
				} else {
					picker.error = typeof body.status === "string" ? body.status : "error";
					picker.branches = [];
				}
				renderGitBranches();
			}

			/**
			* Ask the Host to switch one picker's session to a local branch, then
			* refresh the row map or keep the picker open with a warning.
			* @param picker - open picker.
			* @param branch - chosen local branch.
			*/
			async function switchGitBranch(picker, branch) {
				if (gitPicker !== picker || picker.busy) return;
				picker.busy = true;
				picker.busyBranch = branch;
				renderGitBranches();
				const strings = t();
				const body = await fetchJson(GIT_SWITCH_ROUTE, {
					method: "POST",
					credentials: "same-origin",
					headers: { "content-type": "application/json", accept: "application/json" },
					body: JSON.stringify({ sessionId: picker.sessionId, branch }),
				});
				if (gitPicker !== picker || disposed) return;
				picker.busy = false;
				picker.busyBranch = undefined;
				if (body === undefined || body === null || typeof body !== "object") {
					showGitToast(strings.gitSwitchFailed.replace("{branch}", branch), "warn");
					renderGitBranches();
					return;
				}
				const label = typeof body.branch === "string" ? body.branch : branch;
				if (body.status === "switched") {
					showGitToast(strings.gitSwitchDone.replace("{branch}", label), "switched");
					closeGitPicker();
					void refreshGit(true);
					return;
				}
				if (body.status === "same") {
					showGitToast(strings.gitSwitchSame.replace("{branch}", label), "switched");
					closeGitPicker();
					void refreshGit(true);
					return;
				}
				if (body.status === "dirty") {
					const files = Array.isArray(body.files)
						? body.files.filter((file) => typeof file === "string" && file !== "")
						: [];
					closeGitPicker();
					openGitConfirm(picker.sessionId, label, files);
					return;
				}
				if (body.status === "missing") {
					showGitToast(strings.gitSwitchMissing.replace("{branch}", label), "warn");
					renderGitBranches();
					return;
				}
				if (body.status === "unknown") {
					showGitToast(strings.gitSwitchUnknown, "warn");
					closeGitPicker();
					return;
				}
				if (body.status === "not-git") {
					showGitToast(strings.gitSwitchNotGit, "warn");
					renderGitBranches();
					return;
				}
				showGitToast(strings.gitSwitchFailed.replace("{branch}", label), "warn");
				renderGitBranches();
			}

			/** Close and discard the conflict-confirmation dialog. */
			function closeGitConfirm() {
				if (gitConfirm === null) return;
				const current = gitConfirm;
				gitConfirm = null;
				current.cleanup?.();
				current.overlay.remove();
			}

			/**
			* Ask the user to choose between cancelling and discarding the local
			* changes that block a switch. The dialog lists exactly what git refused
			* to overwrite; confirming re-runs the switch with `force`, which discards
			* those changes.
			* @param sessionId - Session id.
			* @param branch - target branch.
			* @param files - conflicting paths reported by git.
			*/
			function openGitConfirm(sessionId, branch, files) {
				closeGitConfirm();
				if (disposed) return;
				const strings = t();
				const overlay = document.createElement("div");
				overlay.className = "dsh-git-confirm";
				overlay.setAttribute("role", "dialog");
				overlay.setAttribute("aria-modal", "true");
				overlay.setAttribute("aria-label", strings.gitConflictTitle);
				const card = document.createElement("div");
				card.className = "dsh-git-confirm-card";

				const head = document.createElement("div");
				head.className = "dsh-git-confirm-head";
				const title = document.createElement("span");
				title.textContent = strings.gitConflictTitle;
				const closeButton = document.createElement("button");
				closeButton.type = "button";
				closeButton.className = "dsh-git-confirm-close";
				closeButton.setAttribute("aria-label", strings.close);
				closeButton.textContent = "×";
				closeButton.addEventListener("click", () => closeGitConfirm());
				head.append(title, closeButton);

				const body = document.createElement("div");
				body.className = "dsh-git-confirm-body";
				const intro = document.createElement("p");
				intro.style.margin = "0 0 4px";
				intro.textContent = strings.gitConflictBody.replace("{branch}", branch);
				body.append(intro);
				if (files.length === 0) {
					const empty = document.createElement("p");
					empty.style.margin = "0 0 8px";
					empty.textContent = strings.gitConflictEmpty;
					body.append(empty);
				} else {
					const list = document.createElement("ul");
					list.className = "dsh-git-confirm-files";
					for (const file of files) {
						const item = document.createElement("li");
						item.textContent = file;
						list.append(item);
					}
					body.append(list);
				}
				const warn = document.createElement("p");
				warn.className = "dsh-git-confirm-warn";
				warn.textContent = strings.gitConflictWarn;
				body.append(warn);

				const actions = document.createElement("div");
				actions.className = "dsh-git-confirm-actions";
				const cancel = document.createElement("button");
				cancel.type = "button";
				cancel.className = "dsh-git-confirm-cancel";
				cancel.textContent = strings.gitConflictCancel;
				cancel.addEventListener("click", () => closeGitConfirm());
				const confirm = document.createElement("button");
				confirm.type = "button";
				confirm.className = "dsh-git-confirm-ok";
				confirm.textContent = strings.gitConflictConfirm;
				actions.append(cancel, confirm);
				card.append(head, body, actions);
				overlay.append(card);

				const onKeyDown = (event) => {
					if (event.key !== "Escape") return;
					event.preventDefault();
					closeGitConfirm();
				};
				const onPointerDown = (event) => {
					if (event.target === overlay) closeGitConfirm();
				};
				document.addEventListener("keydown", onKeyDown, true);
				overlay.addEventListener("pointerdown", onPointerDown);
				document.body.appendChild(overlay);
				const current = { overlay, sessionId, branch, busy: false, cleanup: () => document.removeEventListener("keydown", onKeyDown, true) };
				gitConfirm = current;

				confirm.addEventListener("click", async () => {
					if (gitConfirm !== current || current.busy) return;
					current.busy = true;
					cancel.disabled = true;
					closeButton.disabled = true;
					confirm.disabled = true;
					confirm.textContent = strings.gitConflictBusy;
					const result = await fetchJson(GIT_SWITCH_ROUTE, {
						method: "POST",
						credentials: "same-origin",
						headers: { "content-type": "application/json", accept: "application/json" },
						body: JSON.stringify({ sessionId, branch, force: true }),
					});
					if (gitConfirm !== current || disposed) return;
					if (result !== undefined && result !== null && typeof result === "object" && (result.status === "switched" || result.status === "same")) {
						closeGitConfirm();
						const label = typeof result.branch === "string" ? result.branch : branch;
						showGitToast(strings.gitSwitchForced.replace("{branch}", label), "switched");
						void refreshGit(true);
						return;
					}
					current.busy = false;
					cancel.disabled = false;
					closeButton.disabled = false;
					confirm.disabled = false;
					confirm.textContent = strings.gitConflictConfirm;
					if (result?.status === "dirty") {
						warn.textContent = strings.gitConflictRetry;
						return;
					}
					showGitToast(strings.gitSwitchFailed.replace("{branch}", branch), "warn");
				});
				closeButton.focus();
			}
			//#endregion

			//#region session project
			/**
			* Final path segment of one directory.
			* @param value - path string.
			* @returns final segment, or "" for an unusable value.
			*/
			function pathBasename(value) {
				const parts = value.replace(/[\\/]+$/, "").split(/[\\/]/);
				return parts[parts.length - 1] ?? "";
			}

			/**
			* Display name of one workspace view.
			* @param item - workspace view with title and path.
			* @returns title, falling back to the directory name.
			*/
			function workspaceName(item) {
				const title = typeof item.title === "string" ? item.title.trim() : "";
				if (title !== "") return title;
				return pathBasename(typeof item.path === "string" ? item.path : "");
			}

			/**
			* Build the per-pass Session → workspace index and the workspace path list.
			* @returns `{ bySession, byPath }` from the optional public workspaces service.
			*/
			function projectIndexNow() {
				const bySession = new Map();
				const byPath = [];
				try {
					const items = ctx.get("workspaces")?.list?.getSnapshot?.().items;
					if (Array.isArray(items)) {
						for (const item of items) {
							if (item === null || typeof item !== "object") continue;
							const path = typeof item.path === "string" ? item.path : "";
							if (path !== "") byPath.push({ path, item });
							if (Array.isArray(item.sessionIds)) {
								for (const sessionId of item.sessionIds) {
									if (typeof sessionId === "string" && sessionId !== "") bySession.set(sessionId, item);
								}
							}
						}
					}
				} catch {
					// The workspace service is optional; cwd and group headers still identify a project.
				}
				return { bySession, byPath };
			}

			/**
			* Resolve one row's project from the workspace view, its cwd, or the
			* workspace group header around the row.
			* @param row - session row.
			* @param id - Session id.
			* @param summary - current Session summary, when listed.
			* @param index - index returned by {@link projectIndexNow}.
			* @returns `{ name, path }`, or undefined when no project is known.
			*/
			function projectFor(row, id, summary, index) {
				const owned = id === undefined ? undefined : index.bySession.get(id);
				if (owned !== undefined) {
					const name = workspaceName(owned);
					if (name !== "") return { name, path: typeof owned.path === "string" ? owned.path : "" };
				}
				const cwd = typeof summary?.cwd === "string" ? summary.cwd : "";
				if (cwd !== "") {
					let best;
					for (const entry of index.byPath) {
						const path = entry.path.replace(/[\\/]+$/, "");
						if (path === "") continue;
						if (cwd === path || cwd.startsWith(`${path}/`) || cwd.startsWith(`${path}\\`)) {
							if (best === undefined || path.length > best.path.length) best = { path, item: entry.item };
						}
					}
					if (best !== undefined) {
						const name = workspaceName(best.item);
						if (name !== "") return { name, path: best.path };
					}
				}
				const section = row.closest?.('[class*="_groupSection"]');
				const projectRow = section?.querySelector?.('[data-row-key^="workspace:"]');
				const groupName = projectRow?.textContent?.trim().split(/\n/)[0]?.trim() ?? "";
				if (groupName !== "") return { name: groupName, path: cwd };
				if (cwd !== "") {
					const name = pathBasename(cwd);
					if (name !== "") return { name, path: cwd };
				}
				return undefined;
			}

			/**
			* Stamp one row's title span with its workspace/project label.
			* @param row - session row.
			* @param id - Session id.
			* @param summary - current Session summary, when listed.
			* @param index - index returned by {@link projectIndexNow}.
			*/
			function stampProject(row, id, summary, index) {
				const title = findTitleSpan(row);
				if (title === undefined) return;
				const project = projectFor(row, id, summary, index);
				if (project === undefined) {
					if (title.hasAttribute(PROJECT_ATTRIBUTE)) {
						title.removeAttribute(PROJECT_ATTRIBUTE);
						title.removeAttribute("title");
					}
					return;
				}
				const tooltip = project.path !== "" ? project.path : project.name;
				if (title.title !== tooltip) title.title = tooltip;
				if (title.getAttribute(PROJECT_ATTRIBUTE) !== project.name) title.setAttribute(PROJECT_ATTRIBUTE, project.name);
			}
			//#endregion

			//#region view application
			/**
			* Bounds of the active range, or undefined when no filter applies.
			* @returns inclusive epoch-ms bounds.
			*/
			function rangeBounds() {
				const now = Date.now();
				const today = startOfDay(now);
				if (state.range === "today") return { from: today, to: endOfDay(now) };
				if (state.range === "week") return { from: startOfDay(today - 6 * DAY_MS), to: endOfDay(now) };
				if (state.range === "month") return { from: startOfDay(today - 29 * DAY_MS), to: endOfDay(now) };
				if (state.range === "custom") {
					const from = parseDay(state.from);
					const to = parseDay(state.to);
					if (from === undefined && to === undefined) return undefined;
					return { from: from ?? -Infinity, to: to === undefined ? Infinity : endOfDay(to) };
				}
				return undefined;
			}

			/**
			* Order one row's sort bucket: blank draft, pinned, then ordinary rows.
			* @param row - session row.
			* @param blank - whether the row has no clock.
			* @returns bucket index.
			*/
			function bucketOf(row, blank) {
				if (blank) return 0;
				return row.querySelector('[class*="_pinIndicator"]') === null ? 2 : 1;
			}

			/**
			* Stamp every rendered row, apply the range, and order each container.
			*/
			function applyView() {
				if (disposed) return;
				ensureTrigger();
				if (state.open && (trigger === null || !trigger.isConnected)) closePanel();
				if (state.open) positionPanel();
				const snapshot = sessions.list.getSnapshot();
				const projectIndex = projectIndexNow();
				const bounds = rangeBounds();
				const language = activeLanguage(ctx);
				const now = Date.now();
				const containers = new Map();
				const sections = new Map();
				let visible = 0;
				let index = 0;

				for (const row of document.querySelectorAll(ROW_SELECTOR)) {
					const span = findTimeSpan(row);
					const id = sessionIdOf(row);
					const summary = id === undefined ? undefined : snapshot.byId[id];
					const blank = span === undefined;
					const dateMs = blank ? undefined : dateFor(id, summary);
					if (span !== undefined) {
						const label = dateMs !== undefined && Number.isFinite(dateMs) ? formatDay(dateMs, now, language) : "";
						if (label === "") {
							if (span.hasAttribute(DATE_ATTRIBUTE)) span.removeAttribute(DATE_ATTRIBUTE);
						} else if (span.getAttribute(DATE_ATTRIBUTE) !== label) {
							span.setAttribute(DATE_ATTRIBUTE, label);
						}
						stampGit(span, id, language);
					}
					stampProject(row, id, summary, projectIndex);
					const wrapper = row.parentElement;
					if (wrapper === null) continue;
					const hidden = !blank && bounds !== undefined && dateMs !== undefined && Number.isFinite(dateMs) && !(dateMs >= bounds.from && dateMs <= bounds.to);
					if (hidden) wrapper.setAttribute(HIDDEN_ATTRIBUTE, "");
					else wrapper.removeAttribute(HIDDEN_ATTRIBUTE);
					if (!hidden && !blank) visible += 1;

					const container = wrapper.parentElement;
					if (container === null) continue;
					const entry = {
						wrapper,
						bucket: bucketOf(row, blank),
						dateMs: dateMs !== undefined && Number.isFinite(dateMs) ? dateMs : (summary?.updatedAt ?? 0),
						index: index++,
					};
					const list = containers.get(container);
					if (list === undefined) containers.set(container, [entry]);
					else list.push(entry);

					const section = container.closest?.('[class*="_groupSection"]');
					if (section !== null && section !== undefined) {
						const record = sections.get(section) ?? { rows: 0, visible: 0 };
						record.rows += 1;
						if (!hidden) record.visible += 1;
						sections.set(section, record);
					}
				}

				applySorting(containers);
				applySectionVisibility(sections, bounds !== undefined);
				applyEmptyHint(visible, bounds !== undefined);

				const key = `${state.source}|${state.sort}|${state.range}|${state.from}|${state.to}`;
				if (key !== lastAppliedKey) {
					lastAppliedKey = key;
					if (state.sort !== "default" || bounds !== undefined) scrollListTop();
				}
				schedule();
				updateQuotaBanner();
				updateVersionRow();
			}

			/**
			* Order every container by the active sort, or restore document order.
			* @param containers - wrapper-parent → entries map from {@link applyView}.
			*/
			function applySorting(containers) {
				if (state.sort === "default") {
					for (const parent of sortedParents) clearSorting(parent);
					sortedParents = new Set();
					return;
				}
				const next = new Set();
				for (const [parent, entries] of containers) {
					next.add(parent);
					parent.setAttribute(SORTED_ATTRIBUTE, "");
					entries.sort((left, right) => {
						if (left.bucket !== right.bucket) return left.bucket - right.bucket;
						if (state.sort === "asc") return left.dateMs - right.dateMs || left.index - right.index;
						return right.dateMs - left.dateMs || left.index - right.index;
					});
					const ordered = new Set(entries.map((entry) => entry.wrapper));
					for (const child of parent.children) {
						if (ordered.has(child)) continue;
						if (child.hasAttribute(EMPTY_ATTRIBUTE)) child.style.order = "-2";
						else if (child.querySelector?.('[data-row-key^="workspace:"]') !== null) child.style.order = "-1";
						else if (child.tagName === "BUTTON") child.style.order = "10000";
						else child.style.order = "0";
					}
					entries.forEach((entry, order) => {
						const value = String(order);
						if (entry.wrapper.style.order !== value) entry.wrapper.style.order = value;
					});
				}
				for (const parent of sortedParents) if (!next.has(parent)) clearSorting(parent);
				sortedParents = next;
				syncComposerBranch();
			}

			/** Restore one container's document order. @param parent - flex column container. */
			function clearSorting(parent) {
				parent.removeAttribute(SORTED_ATTRIBUTE);
				for (const child of parent.children) {
					if (child.style.order !== "") child.style.order = "";
				}
			}

			/**
			* Hide workspace sections whose sessions all fell outside the range.
			* @param sections - section → counts map from {@link applyView}.
			* @param filtered - whether a range is active.
			*/
			function applySectionVisibility(sections, filtered) {
				for (const section of document.querySelectorAll('[class*="_groupSection"]')) {
					const record = sections.get(section);
					const hide = filtered && record !== undefined && record.rows > 0 && record.visible === 0;
					if (hide) section.setAttribute(GROUP_HIDDEN_ATTRIBUTE, "");
					else section.removeAttribute(GROUP_HIDDEN_ATTRIBUTE);
				}
			}

			/**
			* Show a notice when the range excluded every dated session.
			* @param visible - visible non-blank rows.
			* @param filtered - whether a range is active.
			*/
			function applyEmptyHint(visible, filtered) {
				const list = document.querySelector(ROW_SELECTOR)?.closest?.('[class*="_list"]');
				if (list === null || list === undefined) return;
				if (!filtered || visible > 0) {
					if (emptyHint !== null) emptyHint.hidden = true;
					return;
				}
				if (emptyHint === null || !emptyHint.isConnected) {
					emptyHint = document.createElement("div");
					emptyHint.setAttribute(EMPTY_ATTRIBUTE, "");
					emptyHint.className = "dsh-sd-empty";
					list.insertBefore(emptyHint, list.firstChild);
				}
				emptyHint.textContent = t().empty;
				emptyHint.hidden = false;
			}

			/** Put the session list back at its top after an order/filter change. */
			function scrollListTop() {
				const list = document.querySelector(ROW_SELECTOR)?.closest?.('[class*="_list"]');
				if (list !== null && list !== undefined) list.scrollTop = 0;
			}
			//#endregion

			//#region trigger + panel
			/** Clone the native view-options button into a date-view trigger. */
			function ensureTrigger() {
				const strings = t();
				if (trigger !== null && trigger.isConnected) {
					if (trigger.getAttribute("aria-label") !== strings.trigger) {
						trigger.setAttribute("aria-label", strings.trigger);
						trigger.setAttribute("title", strings.trigger);
					}
					return;
				}
				trigger = null;
				triggerHolder = null;
				const actions = document.querySelector('[class*="_headerActions"]');
				if (actions === null) return;
				const native = [...actions.querySelectorAll("button")].find((candidate) => !candidate.hasAttribute(TRIGGER_ATTRIBUTE) && !candidate.hasAttribute(HOVER_PIN_ATTRIBUTE)) ?? actions.querySelector("button");
				if (native === null) return;
				const holder = native.parentElement?.tagName === "SPAN" ? native.parentElement : native;
				const clone = holder.cloneNode(true);
				const button = clone.tagName === "BUTTON" ? clone : clone.querySelector("button");
				if (button === null) return;
				button.removeAttribute("aria-keyshortcuts");
				button.removeAttribute("aria-describedby");
				button.removeAttribute(HOVER_PIN_ATTRIBUTE);
				button.setAttribute(TRIGGER_ATTRIBUTE, "");
				button.setAttribute("aria-label", strings.trigger);
				button.setAttribute("title", strings.trigger);
				button.innerHTML = CALENDAR_SVG;
				button.addEventListener("click", (event) => {
					event.preventDefault();
					event.stopPropagation();
					if (state.open) closePanel();
					else openPanel();
				});
				if (holder.parentElement === actions) actions.insertBefore(clone, holder);
				else actions.appendChild(clone);
				trigger = button;
				triggerHolder = clone;
			}

			/** Create the floating panel once and bind its delegated controls. */
			function ensurePanel() {
				if (panel !== null && panel.isConnected) return;
				panel = document.createElement("div");
				panel.setAttribute(PANEL_ATTRIBUTE, "");
				panel.className = "dsh-sd-panel";
				panel.setAttribute("role", "dialog");
				panel.hidden = true;
				panel.addEventListener("click", (event) => {
					const target = event.target instanceof Element ? event.target.closest("[data-action]") : null;
					if (target === null || !panel.contains(target)) return;
					const action = target.dataset.action;
					const value = target.dataset.value;
					if (action === "close") return closePanel();
					if (action === "source" && (value === "updated" || value === "created")) state.source = value;
					else if (action === "sort" && (value === "default" || value === "desc" || value === "asc")) state.sort = value;
					else if (action === "range") {
						state.range = value ?? "all";
						if (state.range !== "custom") {
							state.from = "";
							state.to = "";
						}
					} else if (action === "clear") {
						state.range = "all";
						state.from = "";
						state.to = "";
					}
					saveState();
					applyView();
					renderPanel();
					positionPanel();
				});
				panel.addEventListener("change", (event) => {
					const input = event.target;
					if (!(input instanceof HTMLInputElement) || input.dataset.field === undefined) return;
					if (input.dataset.field === "from") state.from = input.value;
					else state.to = input.value;
					state.range = state.from === "" && state.to === "" ? "all" : "custom";
					saveState();
					applyView();
					syncPanelState();
					positionPanel();
				});
				document.body.appendChild(panel);
			}

			/** Rebuild the panel's controls from the current state. */
			function renderPanel() {
				if (panel === null) return;
				const strings = t();
				panel.setAttribute("aria-label", strings.title);
				const head = document.createElement("div");
				head.className = "dsh-sd-head";
				const title = document.createElement("span");
				title.className = "dsh-sd-title";
				title.textContent = strings.title;
				const close = document.createElement("button");
				close.type = "button";
				close.className = "dsh-sd-icon";
				close.dataset.action = "close";
				close.setAttribute("aria-label", strings.close);
				close.textContent = "×";
				head.append(title, close);

				const body = document.createElement("div");
				body.append(labelRow(strings.show));
				body.append(optionRow("source", "updated", strings.updated, state.source === "updated"));
				body.append(optionRow("source", "created", strings.created, state.source === "created"));
				body.append(separator());
				body.append(labelRow(strings.sort));
				body.append(optionRow("sort", "default", strings.def, state.sort === "default"));
				body.append(optionRow("sort", "desc", strings.desc, state.sort === "desc"));
				body.append(optionRow("sort", "asc", strings.asc, state.sort === "asc"));
				body.append(separator());
				body.append(labelRow(strings.filter));
				const chips = document.createElement("div");
				chips.className = "dsh-sd-chips";
				for (const [range, label] of [["all", strings.all], ["today", strings.today], ["week", strings.week], ["month", strings.month]]) {
					const chip = document.createElement("button");
					chip.type = "button";
					chip.className = "dsh-sd-chip";
					chip.dataset.action = "range";
					chip.dataset.value = range;
					chip.setAttribute("aria-pressed", String(state.range === range));
					chip.textContent = label;
					chips.append(chip);
				}
				body.append(chips);
				const rangeRow = document.createElement("div");
				rangeRow.className = "dsh-sd-range";
				rangeRow.append(dateField(strings.from, "from", state.from), dateField(strings.to, "to", state.to));
				body.append(rangeRow);
				const clear = document.createElement("button");
				clear.type = "button";
				clear.className = "dsh-sd-clear";
				clear.dataset.action = "clear";
				clear.textContent = strings.clear;
				body.append(clear);
				panel.replaceChildren(head, body);
			}

			/** Reflect state changes in the existing controls without replacing focused inputs. */
			function syncPanelState() {
				if (panel === null) return;
				for (const button of panel.querySelectorAll("[data-action='source'], [data-action='sort']")) {
					const current = button.dataset.action === "source" ? state.source : state.sort;
					const active = button.dataset.value === current;
					button.setAttribute("aria-pressed", String(active));
					const check = button.querySelector(".dsh-sd-check");
					if (check !== null) check.textContent = active ? "✓" : "";
				}
				for (const chip of panel.querySelectorAll("[data-action='range']")) {
					chip.setAttribute("aria-pressed", String(chip.dataset.value === state.range));
				}
			}

			/** One section label. @param text - label copy. @returns the element. */
			function labelRow(text) {
				const element = document.createElement("div");
				element.className = "dsh-sd-label";
				element.textContent = text;
				return element;
			}

			/** One hairline separator. @returns the element. */
			function separator() {
				const element = document.createElement("div");
				element.className = "dsh-sd-sep";
				return element;
			}

			/**
			* One radio row.
			* @param action - dataset action (`source` or `sort`).
			* @param value - option value.
			* @param label - visible copy.
			* @param checked - whether the option is active.
			* @returns the button.
			*/
			function optionRow(action, value, label, checked) {
				const button = document.createElement("button");
				button.type = "button";
				button.className = "dsh-sd-item";
				button.dataset.action = action;
				button.dataset.value = value;
				button.setAttribute("aria-pressed", String(checked));
				const check = document.createElement("span");
				check.className = "dsh-sd-check";
				check.textContent = checked ? "✓" : "";
				const text = document.createElement("span");
				text.className = "dsh-sd-item-label";
				text.textContent = label;
				button.append(check, text);
				return button;
			}

			/**
			* One date input.
			* @param label - field label.
			* @param field - `from` or `to`.
			* @param value - current `YYYY-MM-DD` value.
			* @returns the label element.
			*/
			function dateField(label, field, value) {
				const wrapper = document.createElement("label");
				wrapper.className = "dsh-sd-field";
				const text = document.createElement("span");
				text.textContent = label;
				const input = document.createElement("input");
				input.type = "date";
				input.dataset.field = field;
				input.value = value;
				wrapper.append(text, input);
				return wrapper;
			}

			/** Open the panel next to the trigger. */
			function openPanel() {
				if (trigger === null) return;
				ensurePanel();
				state.open = true;
				renderPanel();
				panel.hidden = false;
				positionPanel();
				document.addEventListener("pointerdown", onPointerDown, true);
				document.addEventListener("keydown", onKeyDown, true);
				window.addEventListener("resize", closePanel);
				void refreshCreatedAt(true);
			}

			/** Close the panel and release its global listeners. */
			function closePanel() {
				state.open = false;
				if (panel !== null) panel.hidden = true;
				document.removeEventListener("pointerdown", onPointerDown, true);
				document.removeEventListener("keydown", onKeyDown, true);
				window.removeEventListener("resize", closePanel);
			}

			/** Close on a pointer press outside the trigger and panel. @param event - pointer event. */
			function onPointerDown(event) {
				const target = event.target;
				if (!(target instanceof Node)) return;
				if (panel !== null && panel.contains(target)) return;
				if (trigger !== null && trigger.contains(target)) return;
				closePanel();
			}

			/** Close on Escape. @param event - key event. */
			function onKeyDown(event) {
				if (event.key === "Escape") closePanel();
			}

			/** Place the panel under the trigger, flipping and clamping at the viewport edges. */
			function positionPanel() {
				if (panel === null || trigger === null || panel.hidden) return;
				const rect = trigger.getBoundingClientRect();
				const width = panel.offsetWidth;
				const height = panel.offsetHeight;
				const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
				const below = rect.bottom + 6;
				const top = below + height <= window.innerHeight - 8 ? below : Math.max(8, rect.top - height - 6);
				panel.style.left = `${Math.round(left)}px`;
				panel.style.top = `${Math.round(top)}px`;
			}
			//#endregion

			//#region lifecycle
			ctx.effect(() => {
				const style = document.createElement("style");
				style.setAttribute(STYLE_ATTRIBUTE, "");
				style.textContent = CSS;
				document.head.appendChild(style);
				const opencodeStyle = document.createElement("style");
				opencodeStyle.setAttribute("data-dsh-opencode-style", "");
				opencodeStyle.textContent = OPENCODE_CSS;
				document.head.appendChild(opencodeStyle);
				return () => {
					style.remove();
					opencodeStyle.remove();
				};
			}, "dsh-raindrop-plugin: inject stylesheet");

			ctx.effect(() => {
				// Only mutations that can change the sidebar matter: chat streaming must
				// not re-run the scan on every token. Header mutations matter because
				// React may drop the injected trigger on a re-render.
				const touchesSidebar = (records) => {
					for (const record of records) {
						const target = record.target instanceof Element ? record.target : record.target.parentElement;
						if (target !== null) {
							if (target.closest(ROW_SELECTOR) !== null) return true;
							if (target.closest('[class*="_headerActions"]') !== null) return true;
						}
						if (record.type !== "childList") continue;
						for (const node of record.addedNodes) {
							if (node instanceof Element && (node.matches(ROW_SELECTOR) || node.querySelector(ROW_SELECTOR) !== null)) return true;
						}
						for (const node of record.removedNodes) {
							if (!(node instanceof Element)) continue;
							if (node.matches(`[${TRIGGER_ATTRIBUTE}]`) || node.querySelector(`[${TRIGGER_ATTRIBUTE}]`) !== null) return true;
						}
					}
					return false;
				};
				// The composer's model trigger carries `data-provider-id`; watch it (and
				// its mount/unmount) so a model switch updates the own-quota strip at once.
				const touchesComposer = (records) => {
					for (const record of records) {
						const target = record.target instanceof Element ? record.target : record.target.parentElement;
						if (target !== null && (target.closest("[data-provider-id]") !== null || target.closest('button[aria-haspopup="menu"]') !== null)) return true;
						if (record.type !== "childList") continue;
						for (const node of record.addedNodes) {
							if (!(node instanceof Element)) continue;
							if (node.matches('[data-provider-id], button[aria-haspopup="menu"]')) return true;
							if (node.querySelector('[data-provider-id], button[aria-haspopup="menu"]') !== null) return true;
						}
						for (const node of record.removedNodes) {
							if (!(node instanceof Element)) continue;
							if (node.matches('[data-provider-id], button[aria-haspopup="menu"]')) return true;
							if (node.querySelector('[data-provider-id], button[aria-haspopup="menu"]') !== null) return true;
						}
					}
					return false;
				};
				// The composer is React-owned and re-renders on its own; a re-render
				// can drop the injected branch button without touching the sidebar,
				// so watch its tools row separately and re-ensure the button.
				const touchesComposerBranch = (records) => {
					for (const record of records) {
						const target = record.target instanceof Element ? record.target : record.target.parentElement;
						if (target !== null) {
							if (target.matches?.('[data-slot="conversation.input.left"]')) return true;
							if (target.querySelector?.('[data-slot="conversation.input.left"], .dsh-git-composer') !== null) return true;
						}
						if (record.type !== "childList") continue;
						for (const node of [...record.addedNodes, ...record.removedNodes]) {
							if (!(node instanceof Element)) continue;
							if (node.matches?.('[data-slot="conversation.input.left"], .dsh-git-composer') === true) return true;
							if (node.querySelector?.('[data-slot="conversation.input.left"], .dsh-git-composer') !== null) return true;
						}
					}
					return false;
				};
				// Footer re-renders can drop the version block; re-ensure it without
				// paying for a full row scan.
				const touchesFooter = (records) => {
					for (const record of records) {
						const target = record.target instanceof Element ? record.target : record.target.parentElement;
						if (target !== null && target.closest('[class*="_footArea"]') !== null) return true;
						if (record.type !== "childList") continue;
						for (const node of record.addedNodes) {
							if (!(node instanceof Element)) continue;
							if (node.matches('[class*="_footArea"]') || node.querySelector('[class*="_footArea"]') !== null) return true;
						}
					}
					return false;
				};
				const observer = new MutationObserver((records) => {
					if (touchesSidebar(records)) schedule();
					if (touchesComposer(records)) updateQuotaBanner();
					if (touchesComposerBranch(records)) syncComposerBranch();
					if (touchesFooter(records)) updateVersionRow();
				});
				observer.observe(document.body, {
					childList: true,
					subtree: true,
					characterData: true,
					attributes: true,
					attributeFilter: ["aria-hidden", "data-row-key", "data-provider-id", "data-model-id"],
				});
				const unsubscribe = sessions.list.subscribe(() => {
					schedule();
					updateQuotaBanner();
					void refreshCreatedAt(false);
					void refreshGit(false);
					syncBlankRecord();
				});
				let unsubscribeWorkspaces;
				try {
					unsubscribeWorkspaces = ctx.get("workspaces")?.list?.subscribe?.(() => schedule());
				} catch {
					// Workspace titles are optional; the row group header and cwd still identify a project.
				}
				const offLocale = ctx.on("locale/change", () => {
					if (state.open) renderPanel();
					updateQuotaBanner();
					updateVersionRow();
					schedule();
				});
				schedule();
				updateQuotaBanner();
				updateVersionRow();
				void refreshLatestVersion();
				// A periodic poll alone leaves the footer up to one interval stale
				// after the tab was hidden or the machine slept; re-check as soon as
				// the page is in front again.
				const refreshOnForeground = () => {
					if (document.visibilityState === "visible") void refreshLatestVersion(true);
				};
				document.addEventListener("visibilitychange", refreshOnForeground);
				window.addEventListener("focus", refreshOnForeground);
				window.addEventListener("online", refreshOnForeground);
				versionTimer = window.setInterval(() => {
					if (document.visibilityState !== "hidden") void refreshLatestVersion(true);
				}, VERSION_REFRESH_MS);
				void refreshCreatedAt(true);
				void refreshGit(true);
				return () => {
					disposed = true;
					observer.disconnect();
					unsubscribe();
					unsubscribeWorkspaces?.();
					offLocale?.();
					if (frame !== 0) {
						if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
						else clearTimeout(frame);
					}
					if (versionTimer !== 0) clearInterval(versionTimer);
					versionTimer = 0;
					document.removeEventListener("visibilitychange", refreshOnForeground);
					window.removeEventListener("focus", refreshOnForeground);
					window.removeEventListener("online", refreshOnForeground);
					closePanel();
					if (panel !== null) panel.remove();
					panel = null;
					if (triggerHolder !== null) triggerHolder.remove();
					triggerHolder = null;
					trigger = null;
					if (emptyHint !== null) emptyHint.remove();
					emptyHint = null;
					if (quotaBanner !== null) quotaBanner.remove();
					quotaBanner = null;
					quotaShown = false;
					if (versionRow !== null) versionRow.remove();
					versionRow = null;
					versionKey = "";
					closeGitPicker();
					closeGitConfirm();
					composerWrap?.remove();
					composerWrap = null;
					composerTrigger = null;
					composerLabel = null;
					if (gitToast !== null) gitToast.remove();
					gitToast = null;
					if (gitToastTimer !== 0) clearTimeout(gitToastTimer);
					gitToastTimer = 0;
					document.getElementById("root")?.removeAttribute(QUOTA_ROOT_ATTRIBUTE);
					for (const parent of sortedParents) clearSorting(parent);
					sortedParents = new Set();
					for (const element of document.querySelectorAll(`[${DATE_ATTRIBUTE}], [${HIDDEN_ATTRIBUTE}], [${GROUP_HIDDEN_ATTRIBUTE}]`)) {
						element.removeAttribute(DATE_ATTRIBUTE);
						element.removeAttribute(HIDDEN_ATTRIBUTE);
						element.removeAttribute(GROUP_HIDDEN_ATTRIBUTE);
					}
					for (const element of document.querySelectorAll(`[${GIT_ATTRIBUTE}], [${GIT_MISMATCH_ATTRIBUTE}]`)) {
						element.removeAttribute(GIT_ATTRIBUTE);
						element.removeAttribute(GIT_MISMATCH_ATTRIBUTE);
						element.removeAttribute("title");
					}
					for (const element of document.querySelectorAll(`[${GIT_ACTION_ATTRIBUTE}]`)) element.remove();
					for (const element of document.querySelectorAll(`[${PROJECT_ATTRIBUTE}]`)) {
						element.removeAttribute(PROJECT_ATTRIBUTE);
						element.removeAttribute("title");
					}
				};
			}, "dsh-raindrop-plugin: sidebar dates and date view");

			ctx.effect(() => {
				const queries = new WeakMap();

				/**
				* Whether one portal menu is the workspace picker (its footer carries the
				* localized "Add workspace…" entry; no other menu has that footer).
				* @param menu - candidate `[role="menu"]` element.
				* @returns true for the workspace picker menu.
				*/
				const isPickerMenu = (menu) => {
					if (!(menu instanceof Element) || menu.getAttribute("role") !== "menu") return false;
					const footer = menu.querySelector(':scope > [class*="_footer"]');
					return footer !== null && /添加工作区|Add workspace/i.test(footer.textContent ?? "");
				};

				/** Lazily created 2D context used to measure the path line. */
				let measureContext;

				/**
				* Width of one string in the path line's font, via a scratch canvas.
				* @param font - CSS font shorthand of the path line.
				* @param text - string to measure.
				* @returns width in CSS pixels.
				*/
				const measureWidth = (font, text) => {
					if (measureContext === undefined) measureContext = document.createElement("canvas").getContext("2d");
					if (measureContext === null) return text.length * 6;
					measureContext.font = font;
					return measureContext.measureText(text).width;
				};

				/**
				* Fit one path into the line: keep the root and the directory's own name
				* and elide whole segments from the middle, so both ends stay readable.
				* Falls back to the tail alone when even the root cannot be kept.
				* @param text - the absolute path.
				* @param maxWidth - available width in CSS pixels.
				* @param measure - measures a candidate string in the path line's font.
				* @returns the path as it should read in the menu.
				*/
				const fitPath = (text, maxWidth, measure) => {
					if (maxWidth <= 8 || measure(text) <= maxWidth) return text;
					const separators = [];
					for (let index = 0; index < text.length; index += 1) {
						const char = text[index];
						if (char === "/" || char === "\\") separators.push(index);
					}
					if (separators.length < 2) return text;
					const last = separators[separators.length - 1];
					const separator = text[last];
					const leaf = text.slice(last);
					for (let index = separators.length - 2; index >= 0; index -= 1) {
						const candidate = `${text.slice(0, separators[index])}${separator}…${leaf}`;
						if (measure(candidate) <= maxWidth) return candidate;
					}
					// Nothing of the root fits: keep the trailing characters of the name.
					let tail = text.slice(last + 1);
					while (tail.length > 1 && measure(`${separator}…${separator}${tail}`) > maxWidth) tail = tail.slice(1);
					return `${separator}…${separator}${tail}`;
				};

				/**
				* Listed workspaces as the picker names them: the display title (the
				* localized default name for the built-in workspace), the directory name
				* as a fallback, and the absolute path.
				* @returns `{ names, path }` per workspace from the optional public service.
				*/
				const workspacePaths = () => {
					const rows = [];
					try {
						const items = ctx.get("workspaces")?.list?.getSnapshot?.().items;
						if (!Array.isArray(items)) return rows;
						for (const item of items) {
							if (item === null || typeof item !== "object") continue;
							const path = typeof item.path === "string" ? item.path : "";
							if (path === "") continue;
							const names = new Set();
							const title = typeof item.title === "string" ? item.title.trim() : "";
							if (title === "default-workspace") names.add(t().wsDefault);
							else if (title !== "") names.add(title);
							const base = pathBasename(path);
							if (base !== "") names.add(base);
							rows.push({ names: [...names], path });
						}
					} catch {
						// The workspace service is optional; rows without a path keep their name.
					}
					return rows;
				};

				/**
				* Resolve the path one picker row names. Two workspaces may share a title;
				* the row then carries the disambiguating path suffix the picker added.
				* @param rows - index returned by {@link workspacePaths}.
				* @param name - the row's displayed name.
				* @param suffix - the row's distinguishing path suffix, or "".
				* @returns the path, or undefined when the row cannot be identified.
				*/
				const pathForRow = (rows, name, suffix) => {
					if (name === "") return undefined;
					const hits = rows.filter((row) => row.names.includes(name));
					if (hits.length === 1) return hits[0].path;
					const trimmed = hits.filter((row) => row.path.replace(/[\\/]+$/, "").endsWith(suffix));
					return trimmed.length === 1 ? trimmed[0].path : undefined;
				};

				/**
				* Write the project path under each workspace name. Only an attribute is
				* touched — never a node — and the stylesheet draws the line from it.
				* @param viewport - the picker menu's scrolling body.
				*/
				const stampPaths = (viewport) => {
					const rows = workspacePaths();
					for (const button of viewport.querySelectorAll('button[role="menuitem"]')) {
						const label = button.querySelector('[class*="_itemLabel"]');
						if (label === null) continue;
						const title = label.querySelector('[class*="_title"]');
						const suffix = label.querySelector('[class*="_pathSuffix"]')?.textContent?.trim() ?? "";
						const name = (title ?? label).textContent?.trim() ?? "";
						const path = pathForRow(rows, name, suffix);
						if (path === undefined) {
							if (label.hasAttribute(WS_PATH_ATTRIBUTE)) {
								label.removeAttribute(WS_PATH_ATTRIBUTE);
								label.removeAttribute("title");
							}
							continue;
						}
						const font = `11px ${getComputedStyle(label).fontFamily}`;
						const shown = fitPath(path, label.clientWidth, (value) => measureWidth(font, value));
						if (label.getAttribute(WS_PATH_ATTRIBUTE) !== shown) label.setAttribute(WS_PATH_ATTRIBUTE, shown);
						if (label.title !== path) label.title = path;
					}
				};

				/**
				* Filter the picker to workspace labels containing the typed text.
				* Only row attributes change; never add a foreign child to the menu root
				* (that trips React's reconcile and freezes the page). The no-match
				* feedback rides on the input's own attributes instead.
				* @param menu - the enhanced picker menu.
				*/
				const filterMenu = (menu) => {
					const viewport = menu.querySelector(':scope > [class*="_viewport"]');
					if (viewport === null) return;
					const input = viewport.querySelector(`[${WS_INPUT_ATTRIBUTE}]`);
					if (!(input instanceof HTMLInputElement)) return;
					const query = (queries.get(menu) ?? input.value).trim().toLowerCase();
					const entries = [];
					for (const child of viewport.children) {
						if (child === input) continue;
						const button = child.querySelector?.('button[role="menuitem"]');
						if (button === null || button === undefined) continue;
						const label = button.querySelector('[class*="_itemLabel"]')?.textContent ?? button.textContent ?? "";
						entries.push({ child, button, label });
					}
					let matches = 0;
					let firstMatch;
					for (const entry of entries) {
						const hit = query === "" || entry.label.toLowerCase().includes(query);
						if (hit) matches += 1;
						if (query === "") {
							entry.child.removeAttribute(WS_HIDDEN_ATTRIBUTE);
							entry.button.removeAttribute(WS_MATCH_ATTRIBUTE);
						} else if (hit) {
							entry.child.removeAttribute(WS_HIDDEN_ATTRIBUTE);
							entry.button.setAttribute(WS_MATCH_ATTRIBUTE, "");
							if (firstMatch === undefined) firstMatch = entry;
						} else {
							entry.child.setAttribute(WS_HIDDEN_ATTRIBUTE, "");
							entry.button.removeAttribute(WS_MATCH_ATTRIBUTE);
							entry.button.removeAttribute(WS_ACTIVE_ATTRIBUTE);
						}
					}
					const noMatch = query !== "" && matches === 0;
					if (noMatch) {
						input.setAttribute("data-dsh-ws-nomatch", "");
						input.setAttribute("aria-invalid", "true");
						input.title = t().wsEmpty;
					} else {
						input.removeAttribute("data-dsh-ws-nomatch");
						input.removeAttribute("aria-invalid");
						input.removeAttribute("title");
					}
					if (firstMatch !== undefined) {
						const menuRect = menu.getBoundingClientRect();
						const buttonRect = firstMatch.button.getBoundingClientRect();
						if (buttonRect.top < menuRect.top || buttonRect.bottom > menuRect.bottom) {
							firstMatch.button.scrollIntoView({ block: "nearest" });
						}
					}
					fitMenuHeight(menu, matches, input);
				};

				/**
				* Cap the picker at five workspace rows and let the viewport scroll; the
				* search field stays sticky at the top and the add footer stays put.
				* @param menu - the enhanced picker menu.
				* @param matches - number of visible workspaces.
				* @param input - the injected search field.
				*/
				const fitMenuHeight = (menu, matches, input) => {
					const viewport = menu.querySelector(':scope > [class*="_viewport"]');
					if (viewport === null) return;
					const footer = menu.querySelector(':scope > [class*="_footer"]');
					const menuStyle = getComputedStyle(menu);
					const inputStyle = getComputedStyle(input);
					const footerStyle = footer === null ? null : getComputedStyle(footer);
					const padding = (parseFloat(menuStyle.paddingTop) || 0) + (parseFloat(menuStyle.paddingBottom) || 0);
					const inputHeight = input.getBoundingClientRect().height + (parseFloat(inputStyle.marginBottom) || 0);
					const footerHeight = footer === null ? 0 : footer.getBoundingClientRect().height + (parseFloat(footerStyle?.marginTop ?? "0") || 0);
					const rows = Math.min(5, Math.max(0, matches));
					// Rows grew a path line; measure one so five rows still fit exactly.
					const sample = viewport.querySelector(`[class*="_itemWrap"]:not([${WS_HIDDEN_ATTRIBUTE}])`);
					const rowHeight = sample === null ? 34 : Math.max(28, sample.getBoundingClientRect().height || 34);
					const desired = Math.ceil(padding + inputHeight + rows * rowHeight + footerHeight + 2);
					const height = Math.max(48, Math.min(desired, window.innerHeight - 24));
					menu.style.height = `${height}px`;
					menu.style.maxHeight = `${height}px`;
					menu.style.overflow = "hidden";
				};

				/**
				* Insert the search field into one picker menu and keep its filter applied.
				* Re-runs after React re-renders the menu; the query survives in the WeakMap.
				* @param menu - candidate `[role="menu"]` element.
				*/
				const ensureMenu = (menu) => {
					if (!isPickerMenu(menu)) return;
					const viewport = menu.querySelector(':scope > [class*="_viewport"]');
					if (viewport === null) return;
					let input = viewport.querySelector(`[${WS_INPUT_ATTRIBUTE}]`);
					if (input === null) {
						input = document.createElement("input");
						input.setAttribute(WS_INPUT_ATTRIBUTE, "");
						input.type = "text";
						input.className = "dsh-ws-search";
						input.placeholder = t().wsPlaceholder;
						input.setAttribute("aria-label", t().wsPlaceholder);
						input.value = queries.get(menu) ?? "";
						viewport.prepend(input);

						const matchButtons = () => [...viewport.querySelectorAll(`button[${WS_MATCH_ATTRIBUTE}]`)];
						const setActive = (button) => {
							for (const active of viewport.querySelectorAll(`button[${WS_ACTIVE_ATTRIBUTE}]`)) active.removeAttribute(WS_ACTIVE_ATTRIBUTE);
							if (button instanceof HTMLElement) {
								button.setAttribute(WS_ACTIVE_ATTRIBUTE, "");
								button.scrollIntoView({ block: "nearest" });
							}
						};
						const moveActive = (delta) => {
							const buttons = matchButtons();
							if (buttons.length === 0) return;
							const current = buttons.findIndex((button) => button.hasAttribute(WS_ACTIVE_ATTRIBUTE));
							const next = current < 0 ? (delta > 0 ? 0 : buttons.length - 1) : Math.min(Math.max(current + delta, 0), buttons.length - 1);
							setActive(buttons[next]);
						};
						// The menu's own document-capture handler would focus the first
						// button and then walk into hidden rows. Intercept arrows at the
						// window capture phase, before that handler, and keep focus in the
						// input so typing can continue.
						const onWindowKeyDown = (event) => {
							if (!input.isConnected) {
								window.removeEventListener("keydown", onWindowKeyDown, true);
								return;
							}
							if (document.activeElement !== input) return;
							if (event.isComposing) return;
							if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
							if (input.value.trim() === "") return;
							event.preventDefault();
							event.stopImmediatePropagation();
							if (event.key === "Home") setActive(matchButtons()[0]);
							else if (event.key === "End") setActive(matchButtons().at(-1));
							else moveActive(event.key === "ArrowDown" ? 1 : -1);
						};
						const addWindowKeyDown = () => window.addEventListener("keydown", onWindowKeyDown, true);
						const removeWindowKeyDown = () => window.removeEventListener("keydown", onWindowKeyDown, true);
						input.addEventListener("focus", addWindowKeyDown);
						input.addEventListener("blur", removeWindowKeyDown);
						input.addEventListener("input", () => {
							queries.set(menu, input.value);
							setActive(null);
							filterMenu(menu);
							viewport.scrollTop = 0;
						});
						input.addEventListener("keydown", (event) => {
							const query = input.value.trim().toLowerCase();
							if (event.key === "Enter" && !event.isComposing) {
								if (query === "") return;
								event.preventDefault();
								const buttons = matchButtons();
								const exact = buttons.find((button) => {
									const label = button.querySelector('[class*="_itemLabel"]')?.textContent ?? button.textContent ?? "";
									return label.trim().toLowerCase() === query;
								});
								const active = viewport.querySelector(`button[${WS_ACTIVE_ATTRIBUTE}]`);
								(active ?? exact ?? buttons[0])?.click();
							}
						});
						requestAnimationFrame(() => {
							if (input.isConnected) input.focus();
							if (document.activeElement === input) addWindowKeyDown();
						});
					} else {
						input.placeholder = t().wsPlaceholder;
					}
					stampPaths(viewport);
					filterMenu(menu);
				};

				const observer = new MutationObserver((records) => {
					for (const record of records) {
						if (record.type !== "childList") continue;
						const target = record.target instanceof Element ? record.target : record.target.parentElement;
						const current = target?.closest?.('[role="menu"]');
						if (current !== null && current !== undefined) ensureMenu(current);
						for (const node of record.addedNodes) {
							if (!(node instanceof Element)) continue;
							if (node.matches?.('[role="menu"]')) ensureMenu(node);
							for (const nested of node.querySelectorAll?.('[role="menu"]') ?? []) ensureMenu(nested);
						}
					}
				});
				observer.observe(document.body, { childList: true, subtree: true });
				return () => {
					observer.disconnect();
					for (const input of document.querySelectorAll(`[${WS_INPUT_ATTRIBUTE}]`)) input.remove();
					for (const row of document.querySelectorAll(`[${WS_HIDDEN_ATTRIBUTE}], [${WS_MATCH_ATTRIBUTE}], [${WS_ACTIVE_ATTRIBUTE}]`)) {
						row.removeAttribute(WS_HIDDEN_ATTRIBUTE);
						row.removeAttribute(WS_MATCH_ATTRIBUTE);
						row.removeAttribute(WS_ACTIVE_ATTRIBUTE);
					}
					for (const label of document.querySelectorAll(`[${WS_PATH_ATTRIBUTE}]`)) {
						label.removeAttribute(WS_PATH_ATTRIBUTE);
						label.removeAttribute("title");
					}
				};
			}, "dsh-raindrop-plugin: workspace picker search");

			ctx.effect(() => {
				let disposed = false;
				let raf = 0;
				let retry = 0;
				let frame = null;
				let column = null;
				let actionsRef;
				let frameObserver = null;
				let sidebarObserver = null;
				let columnObserver = null;
				let observeTimer = 0;
				let saveTimer = 0;
				let leaveTimer = 0;
				/** True from the resize handle's pointerdown until the pointer is released. */
				let resizeActive = false;
				let restored = false;
				let hoverEnabled = true;
				let pinned = false;
				let hoverPin = null;
				let hoverPinHolder = null;

				const clampWidth = (value) => Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(value)));
				const readSavedWidth = () => {
					try {
						const raw = localStorage.getItem(SIDEBAR_WIDTH_KEY);
						if (raw === null) return undefined;
						const value = Number(raw);
						if (!Number.isFinite(value) || value < SIDEBAR_MIN_WIDTH || value > SIDEBAR_MAX_WIDTH) return undefined;
						return clampWidth(value);
					} catch {
						return undefined;
					}
				};
				const saveWidth = (value) => {
					if (!Number.isFinite(value) || value < SIDEBAR_MIN_WIDTH || value > SIDEBAR_MAX_WIDTH) return;
					try {
						localStorage.setItem(SIDEBAR_WIDTH_KEY, String(Math.round(value)));
					} catch {
						// Storage may be unavailable; the width then simply does not survive a reload.
					}
				};
				const readHover = () => {
					try {
						return localStorage.getItem(SIDEBAR_HOVER_KEY) !== "0";
					} catch {
						return true;
					}
				};
				const saveHover = (enabled) => {
					try {
						localStorage.setItem(SIDEBAR_HOVER_KEY, enabled ? "1" : "0");
					} catch {
						// Storage may be unavailable; hover mode then resets on reload.
					}
				};
				const widthOf = (target) => {
					if (target === null) return undefined;
					const match = /^\s*(\d+(?:\.\d+)?)px/.exec(target.style.gridTemplateColumns);
					return match === null ? undefined : Number(match[1]);
				};
				/**
				* Publish how much room the project chip has on the Session rows. The
				* chip lives in CSS, so the width only has to pick a mode on the root
				* element; every stamped row follows without being re-stamped.
				* @param width - current expanded sidebar width in pixels.
				*/
				const syncProjectMode = (width) => {
					if (width === undefined) return;
					const mode = width >= PROJECT_FULL_MIN_WIDTH ? "full" : width >= PROJECT_SHORT_MIN_WIDTH ? "short" : "dot";
					const root = document.documentElement;
					if (root.getAttribute(PROJECT_MODE_ATTRIBUTE) !== mode) root.setAttribute(PROJECT_MODE_ATTRIBUTE, mode);
				};
				/**
				* Lift widths saved before the default grew, once. Wider choices are
				* kept: only a narrower stored width is raised to the new default.
				*/
				const migrateWidth = () => {
					try {
						if (localStorage.getItem(SIDEBAR_WIDTH_MIGRATION_KEY) === "1") return;
						localStorage.setItem(SIDEBAR_WIDTH_MIGRATION_KEY, "1");
						const saved = readSavedWidth();
						if (saved === undefined || saved < SIDEBAR_DEFAULT_WIDTH) saveWidth(SIDEBAR_DEFAULT_WIDTH);
					} catch {
						// Storage may be unavailable; the wider default then applies per load.
					}
				};
				const findFrame = () => {
					for (const candidate of document.querySelectorAll('[class*="_frame"]')) {
						if (!(candidate instanceof HTMLElement)) continue;
						if (candidate.style.gridTemplateColumns === "") continue;
						if (candidate.querySelector('[class*="_sidebarCol"]') === null) continue;
						return candidate;
					}
					return null;
				};
				const layoutActions = (target) => {
					try {
						const key = Object.keys(target).find((name) => name.startsWith("__reactFiber$"));
						let fiber = key === undefined ? undefined : target[key];
						for (let depth = 0; fiber !== undefined && depth < 20; depth += 1, fiber = fiber.return) {
							const actions = fiber.memoizedProps?.actions;
							if (actions !== undefined && actions !== null && typeof actions.setSidebar === "function") return actions;
						}
					} catch {
						// The action bag is an internal seam; without it the width is left alone.
					}
					return undefined;
				};
				const collapseSidebar = () => {
					const width = widthOf(frame);
					if (width === undefined || width < SIDEBAR_MIN_WIDTH) return;
					try {
						actionsRef?.toggleSidebar();
					} catch {
						// Leave the app's current state alone.
					}
				};
				const syncPin = () => {
					if (hoverPin === null || !hoverPin.isConnected) return;
					const strings = t();
					const label = pinned ? strings.hoverReveal : strings.hoverPin;
					hoverPin.setAttribute("aria-pressed", String(pinned));
					if (hoverPin.getAttribute("aria-label") !== label) {
						hoverPin.setAttribute("aria-label", label);
						hoverPin.title = label;
					}
				};
				const toggleHover = () => {
					hoverEnabled = !hoverEnabled;
					pinned = !hoverEnabled;
					saveHover(hoverEnabled);
					if (!hoverEnabled) {
						const current = widthOf(frame);
						const saved = readSavedWidth();
						const width = current !== undefined && current >= SIDEBAR_MIN_WIDTH && current <= SIDEBAR_MAX_WIDTH
							? current
							: (saved ?? SIDEBAR_DEFAULT_WIDTH);
						try {
							actionsRef?.setSidebar(width);
						} catch {
							// Leave the app's current width alone.
						}
					}
					syncPin();
				};
				const ensurePin = () => {
					if (disposed) return;
					const actions = document.querySelector('[class*="_headerActions"]');
					if (actions === null) return;
					if (hoverPin !== null && hoverPin.isConnected) {
						syncPin();
						return;
					}
					hoverPin = null;
					hoverPinHolder = null;
					const native = [...actions.querySelectorAll("button")].find((candidate) => !candidate.hasAttribute(TRIGGER_ATTRIBUTE) && !candidate.hasAttribute(HOVER_PIN_ATTRIBUTE)) ?? actions.querySelector("button");
					if (native === null) return;
					const holder = native.parentElement?.tagName === "SPAN" ? native.parentElement : native;
					const clone = holder.cloneNode(true);
					const button = clone.tagName === "BUTTON" ? clone : clone.querySelector("button");
					if (button === null) return;
					for (const name of ["aria-keyshortcuts", "aria-describedby", "aria-haspopup", "aria-expanded", "aria-controls"]) button.removeAttribute(name);
					button.setAttribute(HOVER_PIN_ATTRIBUTE, "");
					button.removeAttribute(TRIGGER_ATTRIBUTE);
					button.innerHTML = PIN_SVG;
					button.addEventListener("click", (event) => {
						event.preventDefault();
						event.stopPropagation();
						toggleHover();
					});
					const date = actions.querySelector(`[${TRIGGER_ATTRIBUTE}]`);
					const dateHolder = date?.parentElement?.parentElement === actions ? date.parentElement : null;
					const nativeHolder = native.parentElement?.parentElement === actions ? native.parentElement : (native.parentElement === actions ? native : null);
					if (dateHolder !== null) dateHolder.after(clone);
					else if (nativeHolder !== null) actions.insertBefore(clone, nativeHolder);
					else actions.appendChild(clone);
					hoverPin = button;
					hoverPinHolder = clone;
					syncPin();
				};
				const onPointerDown = (event) => {
					const target = event.target;
					if (target instanceof Element && target.closest('[class*="_handle"]') !== null) resizeActive = true;
				};
				const endResize = () => {
					resizeActive = false;
				};
				const cancelLeave = () => {
					if (leaveTimer === 0) return;
					clearTimeout(leaveTimer);
					leaveTimer = 0;
				};
				/**
				* Whether any menu or popover is currently open. The auto-collapse must
				* wait for it to close, even when the pointer moves into the main area.
				* Hidden menus stay in the DOM, so visible layout boxes are required.
				*/
				const hasOpenPopover = () => {
					const selectors = [
						'[role="menu"]',
						'[role="dialog"]',
						`[${PANEL_ATTRIBUTE}]:not([hidden])`,
						`[${GIT_PANEL_ATTRIBUTE}]`,
					];
					for (const selector of selectors) {
						for (const element of document.querySelectorAll(selector)) {
							if (!(element instanceof HTMLElement)) continue;
							if (element.hidden || element.getAttribute("aria-hidden") === "true") continue;
							if (element.getClientRects().length === 0) continue;
							return true;
						}
					}
					return false;
				};
				const scheduleLeave = () => {
					if (leaveTimer !== 0) return;
					leaveTimer = window.setTimeout(() => {
						leaveTimer = 0;
						if (!hoverEnabled) return;
						if (resizeActive) return;
						if (hasOpenPopover()) return;
						const width = widthOf(frame);
						if (width === undefined || width < SIDEBAR_MIN_WIDTH) return;
						collapseSidebar();
					}, SIDEBAR_HOVER_LEAVE_MS);
				};
				const enterHover = () => {
					if (!hoverEnabled) return;
					cancelLeave();
					const width = widthOf(frame);
					if (width === undefined || width >= SIDEBAR_MIN_WIDTH) return;
					const expand = readSavedWidth() ?? SIDEBAR_DEFAULT_WIDTH;
					try {
						actionsRef?.setSidebar(expand);
					} catch {
						// Leave the app's current width alone.
					}
				};
				const onPointerMove = (event) => {
					if (!hoverEnabled || frame === null || column === null) return;
					const width = widthOf(frame);
					if (width === undefined || width < SIDEBAR_MIN_WIDTH) return;
					if (resizeActive) {
						cancelLeave();
						return;
					}
					if (hasOpenPopover()) {
						cancelLeave();
						return;
					}
					const target = event.target;
					const overlay = target instanceof Element && target.closest(`[role="menu"], [${PANEL_ATTRIBUTE}], [${GIT_PANEL_ATTRIBUTE}]`) !== null;
					const columnRect = column.getBoundingClientRect();
					const inside = event.clientX >= columnRect.left && event.clientX <= columnRect.right && event.clientY >= columnRect.top && event.clientY <= columnRect.bottom;
					const handle = frame.querySelector('[class*="_handle"]');
					const handleRect = handle === null ? undefined : handle.getBoundingClientRect();
					const overHandle = handleRect !== undefined && event.clientX >= handleRect.left - 8 && event.clientX <= handleRect.right + 8 && event.clientY >= handleRect.top && event.clientY <= handleRect.bottom;
					if (inside || overHandle || overlay) {
						cancelLeave();
						return;
					}
					scheduleLeave();
				};
				const observe = (target) => {
					if (disposed) return;
					frameObserver?.disconnect();
					frameObserver = new MutationObserver(() => {
						if (disposed) return;
						const width = widthOf(target);
						syncProjectMode(width);
						if (width !== undefined && width >= SIDEBAR_MIN_WIDTH && width <= SIDEBAR_MAX_WIDTH) {
							if (saveTimer !== 0) clearTimeout(saveTimer);
							saveTimer = window.setTimeout(() => {
								saveTimer = 0;
								saveWidth(width);
							}, SIDEBAR_SAVE_DEBOUNCE_MS);
						}
						ensurePin();
					});
					frameObserver.observe(target, { attributes: true, attributeFilter: ["style"] });
				};
				const bind = (target) => {
					const col = target.querySelector('[class*="_sidebarCol"]');
					if (col === null) return;
					column = col;
					column.addEventListener("pointerenter", enterHover);
					document.addEventListener("pointermove", onPointerMove, { passive: true });
					document.addEventListener("pointerdown", onPointerDown, true);
					document.addEventListener("pointerup", endResize, true);
					document.addEventListener("pointercancel", endResize, true);
					window.addEventListener("blur", endResize);
					sidebarObserver = new MutationObserver(() => ensurePin());
					sidebarObserver.observe(column, { childList: true, subtree: true });
					// The column's own width is the most direct signal for the project
					// chip's tier: it fires for hover expansion, dragging, and collapse,
					// including changes that land before the frame observer is attached.
					if (typeof ResizeObserver === "function") {
						columnObserver = new ResizeObserver((entries) => {
							for (const entry of entries) syncProjectMode(Math.round(entry.contentRect.width));
						});
						columnObserver.observe(column);
					}
					ensurePin();
				};
				const start = () => {
					if (disposed) return;
					const current = findFrame();
					if (current === null) {
						if (retry < 240) {
							retry += 1;
							raf = requestAnimationFrame(start);
						}
						return;
					}
					frame = current;
					actionsRef = layoutActions(current);
					migrateWidth();
					syncProjectMode(widthOf(current));
					hoverEnabled = readHover();
					pinned = !hoverEnabled;
					const saved = readSavedWidth();
					const currentWidth = widthOf(current);
					if (hoverEnabled) {
						if (actionsRef !== undefined) {
							collapseSidebar();
							restored = true;
						}
					} else if (saved !== undefined && currentWidth !== undefined && currentWidth >= SIDEBAR_MIN_WIDTH && currentWidth <= SIDEBAR_MAX_WIDTH && actionsRef !== undefined) {
						try {
							actionsRef.setSidebar(saved);
							restored = true;
						} catch {
							restored = false;
						}
					}
					bind(current);
					observeTimer = window.setTimeout(() => {
						observeTimer = 0;
						if (frame !== null) observe(frame);
					}, restored ? SIDEBAR_RESTORE_SETTLE_MS : 0);
				};
				const offLocale = ctx.on("locale/change", () => syncPin());
				start();
				return () => {
					disposed = true;
					offLocale?.();
					if (raf !== 0) cancelAnimationFrame(raf);
					if (observeTimer !== 0) clearTimeout(observeTimer);
					if (saveTimer !== 0) clearTimeout(saveTimer);
					if (leaveTimer !== 0) clearTimeout(leaveTimer);
					frameObserver?.disconnect();
					sidebarObserver?.disconnect();
					columnObserver?.disconnect();
					if (column !== null) {
						column.removeEventListener("pointerenter", enterHover);
					}
					document.removeEventListener("pointermove", onPointerMove);
					document.removeEventListener("pointerdown", onPointerDown, true);
					document.removeEventListener("pointerup", endResize, true);
					document.removeEventListener("pointercancel", endResize, true);
					window.removeEventListener("blur", endResize);
					hoverPinHolder?.remove();
					hoverPin = null;
					hoverPinHolder = null;
					document.documentElement.removeAttribute(PROJECT_MODE_ATTRIBUTE);
				};
			}, "dsh-raindrop-plugin: sidebar width and hover");

			//#region OpenCode model picker
			ctx.inject(["slots"], (scope) => {
				let react;
				try {
					const loaded = require("react");
					react = loaded?.createElement !== undefined ? loaded : loaded?.default;
				} catch {
					return;
				}
				if (react === undefined || react === null || typeof react.createElement !== "function" || typeof react.useState !== "function" || typeof react.useEffect !== "function") return;
				const slots = scope.slots;
				if (slots === undefined || typeof slots.inject !== "function" || typeof slots.register !== "function") return;
				try {
					slots.inject("conversation.input.model.options", () => slots.register({
						name: "conversation.input.model.options",
						id: "opencode-sync",
						order: 100,
					}, (props) => OpenCodeSyncOption(react, ctx, props)));
				} catch (error) {
					console.warn("dsh-raindrop-plugin: OpenCode model picker row unavailable", error);
				}
			});
			//#endregion
		}

		exports.apply = apply;
		exports.inject = inject;
		//#endregion
		return module.exports;
	},
});
