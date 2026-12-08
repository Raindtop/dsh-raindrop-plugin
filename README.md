# dsh-raindrop-plugin

A DSH web GUI plugin that shows each sidebar session's **calendar day** instead of a relative age ("just now / 5 min / 3 days"), plus a **Date view** panel in the sidebar header (pick which date the row shows, sort by date, filter by date range), a **search field in the new-session workspace picker**, a **project label at the start of each sidebar Session title**, a **per-session git branch badge with a manual branch picker**, a **branch switcher in the composer toolbar** (the plugin never switches branches by itself), a **top alert while the selected model spends your own DeepSeek quota**, a **sidebar footer with the running and latest DSH versions**, a **remembered sidebar width that survives refresh**, a **hover-reveal sidebar with a pin**, and an **automatic OpenCode model sync** that fills the model picker from OpenCode's local catalog (existing routes only; hand-tuned entries are never overwritten).

![Sidebar date view](docs/preview.png)

```
before:  刚刚   5分钟   3小时   3天   2个月
after:   10月29日 10月29日 10月29日 10月26日 8月30日
```

Sessions outside the current year include the year (`2025年10月29日`); the English UI renders `Oct 29` / `Oct 29, 2025`.

## Features

- **Inline dates**: every session row ends with a calendar day (last activity by default, switchable to first conversation).
- **Workspace picker search**: opening the new-session workspace menu adds a search field at the top. The picker shows at most five workspaces at a time; the rest scroll, with the search field and the add-workspace footer staying visible. Typing filters the list to matching workspaces. `↑`/`↓` move the highlight, `Home`/`End` jump to the first/last match, and `Enter` switches to the highlighted row (or, when nothing is highlighted, the exact label, then the first match). With no match the field's underline turns orange and `Enter` does nothing. Every row also prints the project's full path on a second, muted line; a path too long for the menu drops whole middle directories and keeps the root and the project name, and hovering reveals the full path.
- **Own-quota alert**: while the model selected for the conversation on screen is served by your own DeepSeek account (`deepseek-account` login route or `deepseek-official` API-key route), a fixed amber strip at the top of the window reads **“正在使用自己的额度！”** / **“You are using your own quota!”**. It disappears as soon as another provider is selected and never blocks the UI. Third-party gateways such as `qz` keep their own billing and do not trigger it.
- **DSH versions**: the sidebar footer's bottom row shows the **running** release (`当前` / `Current`) and npm's **latest** `@deepseek-ai/dsh` release (`最新` / `Latest`) beside the account, with a green `已是最新` / `Up to date` or amber `可更新` / `Update` badge (npm's `latest` tag). It refreshes every 5 minutes, re-checks as soon as the page is visible again, the window regains focus, or the network returns, and hides when the sidebar is collapsed.
- **Sidebar width memory**: drag the left sidebar to any width between 264px and 420px; the plugin saves it and restores it after a refresh, so the session list keeps the column size you chose. The plugin's own default expanded width is 360px. Collapsed or narrow-mode widths are ignored, and the app's default remains the fallback.
- **Hover sidebar**: the sidebar starts collapsed to its 56px rail; hovering the rail or the sidebar expands it to the remembered width, and leaving collapses it after 120ms. A pin button in the sidebar header keeps it open; click it again to return to hover reveal. The pin state is remembered; hover reveal is on by default. While collapsed, the rail keeps only the app logo/toggle and the account trigger; the new-session, plugin, automation, more, add-workspace, and search shortcuts are hidden and come back with the full sidebar.
- **Project label**: each Session row opens its title line with its workspace/project name as a small blue chip (a 10px semibold label on a soft blue fill), so a flat session list reads `dsh-raindrop-plugin` / `DeepseekChatBack` / `SuperFish` at a glance. The full directory path is the hover title. The label shares the title's single line, so the row keeps its 32px height and the title keeps the app's full 20px line.
- **Session git version**: each Session records the git branch of its working directory when it is created, and its row shows a small light-green branch badge (the mismatch warning stays amber). The plugin never switches branches by itself; hovering the row exposes a green branch chip in the action strip whose picker switches this Session to another local branch and updates its recorded branch. The composer toolbar offers the same switcher. Local modifications that do not conflict are carried over by git; when git refuses because changes would be overwritten, a dialog lists the conflicting files and only an explicit "discard and switch" forces the checkout.
- **OpenCode model sync**: reads OpenCode's `models.json` and `opencode.jsonc` and appends missing models to the matching DSH provider route. It only adds, never creates a route, never overwrites an entry you tuned, and a model you delete stays deleted. The model menu also offers a manual sync. See [OpenCode model sync](#opencode-model-sync).
- **Date view panel**: the calendar button in the sidebar header (shown while the sidebar is expanded), left of the native view-options sliders.
  - Show date: `Last activity` / `First message`
  - Sort by date: `Default (sidebar order)` / `Date: newest first` / `Date: oldest first`
  - Filter by date: `All` / `Today` / `Last 7 days` / `Last 30 days` + a custom `from`/`to` range
  - `Clear filter`
- Preferences persist in `localStorage` across reloads.
- Sorting and filtering apply to the rows currently rendered. In workspace-grouped mode, each expanded workspace is sorted internally; collapsed workspaces are not expanded automatically.
- "First message" is the Session header's `createdAt` (read on the Host). If a blank draft is left unused for days before its first prompt, that day can precede the first message. Exact first-user-message time would require scanning the full log and is not implemented.

## Own-quota alert

![Own-quota alert](docs/own-quota.png)

The alert follows the **model selected for the conversation on screen**, not a global account state: switch the model to a third-party provider and it goes away; switch back to a `DeepSeek 账号` model and it returns. The same strip stays visible while you visit the plugin manager or other entry pages, so navigating around the app does not hide the fact that the next request will spend your own balance.

The providers that count as “own quota” are one constant at the top of [`lib/client.js`](lib/client.js):

```js
const OWN_QUOTA_PROVIDERS = new Set(["deepseek-account", "deepseek-official"]);
```

`deepseek-account` is the DeepSeek account-login route and `deepseek-official` is the official API-key route. Add a provider id (for example `"qz"`) to warn about a third-party account as well, or remove one to stop warning about it. The ids are the same `data-provider-id` values the model picker exposes; the plugin never reads an API key, an account token, or the account balance.

## DSH versions

![DSH versions](docs/dsh-versions.png)

The sidebar footer's bottom row shows both releases beside the account at every sidebar width (narrow sidebars ellipsize the version value):

- **Current** comes from the open page's boot manifest (`window.__DSH_BOOT__.release`), so it names exactly the build the tab is running, including its commit in the hover title.
- **Latest** comes from npm's `latest` dist-tag. The Host half serves it at `GET /dsh-version/latest` with a 10-minute cache and reuses a stale successful read when npm is temporarily unreachable; if that route is absent, the browser falls back to the public npm manifest.
- A green `已是最新` / `Up to date` badge means the two strings match; amber `可更新` / `Update` means they differ; `检查中…` / `Checking…` is the first request; `获取失败` / `Failed` means neither source answered. The row refreshes every 5 minutes while the page stays open, and immediately when the tab becomes visible, the window gains focus, or the network returns (at most once per 30 seconds); it follows the interface language. The `Current` version comes from the page's boot manifest, so only a page reload changes it.
- The block is hidden while the sidebar is collapsed. It only reads version strings — it never installs, updates, or touches account data.

## Sidebar width

The left sidebar can be dragged between 264px and 420px, but the app's layout store starts at 280px on every load. The plugin remembers the width you last dragged in `localStorage` (`dsh-raindrop-plugin:sidebar-width`) and restores it after the frame mounts, so a refresh does not squeeze the session list back to the default. The plugin's own default expanded width is 360px; a width saved before that default grew is lifted to 360px once after the upgrade, while wider choices are kept.

- A drag saves the clamped width after a 200ms debounce. Values outside 264–420 (collapsed or narrow mode) are ignored, so a saved width never forces the sidebar open.
- The restore uses the layout frame's `setSidebar` action; the public `ctx.layout` service only exposes the collapse toggle. If the frame shape changes, the feature no-ops and the app keeps its default width.
- Clearing site storage forgets the remembered width.

### Hover reveal

By default the sidebar starts on its 56px rail. Hover the rail or the sidebar to expand it to the remembered width; moving the pointer away collapses it after 120ms. The small pin button in the sidebar header fixes it open; click it again to go back to hover reveal. The pin state is stored in `localStorage` (`dsh-raindrop-plugin:sidebar-hover`); hover reveal is on by default.

- The sidebar stays open while the resize handle is in use or any menu/popover is open (native view options, the date-view panel, the branch picker, the workspace picker, the account/model menus), even after the pointer moves into the main area. It collapses only after those close and the pointer is outside.
- The collapsed rail keeps only the app logo/toggle and the account trigger. The app's rail shortcuts (new session, plugins, automation, more, add workspace, search) and the plugin's pin/date controls are hidden; hover the rail to bring back the full sidebar and all controls.
- The pin and the date-view button are hidden while the sidebar is collapsed; hover the rail to reveal the full sidebar and both controls. The pin's tooltip is `固定侧栏` / `Pin sidebar open` while hovering, and `启用悬停展开` / `Enable hover reveal` while pinned.

## Project label

![Session project label](docs/session-project.png)

*Style rendering of the real row CSS at a 360px sidebar, full-name tier.*

Every Session row opens its title line with a small blue project chip: 10px semibold text on a soft blue fill. The label answers the question a flat, cross-workspace session list cannot: which project does this conversation belong to?

- **Name source**: the Session's workspace title first (workspace membership in the public `workspaces` store), then the longest matching workspace path for the Session's `cwd`, then the workspace group header already around the row, then the final segment of `cwd`.
- **Full path**: hover the title line; its native tooltip is the workspace (or session) directory. The label never exposes prompts, messages, or credentials.
- **Layout**: the chip sits inline at the start of the title, before the title text, so the row stays exactly one line tall and the title gets the app's full 20px line back. The chip takes at most 50% of the title cell, ellipsizes its own name, and the title ellipsizes after it.
- **Width tiers**: at a sidebar of 350px or more the chip shows the whole project name, 300-350px tightens it to 30% (a prefix), and anything narrower degrades to a 6px dot that only says "this row has a project". The tier is a single root attribute, `data-dsh-session-project-mode`, so a width change never re-stamps rows.
- **Colour**: the text and fill are mixed from theme tokens (`color-mix` of `--dsw-alias-state-business-primary` with `--dsw-alias-label-primary`): dark blue in light mode, brighter blue in dark mode, above 4.5:1 contrast in both. Browsers without `color-mix` fall back to a fixed dark blue.
- **On hover**: the app marquee-scrolls a clipped title while the row is hovered, and the chip scrolls with it; leaving the row returns it to the start.
- **Updates**: the label is re-stamped when the sessions list or the workspaces list changes, and on locale or layout re-render. A session without a workspace or a usable `cwd` simply has no label; nothing else changes.

## Session git version

When a Session is created, the Host half reads the branch of its `cwd` and stores it in `$DSH_HOME/storages/raindrop-plugin-session-git.json`. The file only maps `sessionId → { branch, directory }`; it holds no commits, files, or prompts.

- **Badge**: a small light-green branch pill (for example `dev-20261011`) sits left of the clock cell in the Session row; hovering shows the full name. While the row is hovered the cell makes way for the native action buttons.
- **Mismatch**: when the directory's current branch differs from the recorded one, the pill turns amber and its tooltip names both branches.
- **Manual switching only**: the plugin **never switches branches by itself**. Creating a Session, reloading the page, clicking a Session row, a shortcut, or a list change never runs `git switch`; the branch picker below is the only entry point that changes the checkout.
- **Blank Sessions**: the app reuses a blank Session for the next conversation, so its old record can name a previous checkout. The plugin only **re-records** the current HEAD for a blank Session (`POST /session-git/record`) and never switches for it; once you actually send a message, the record is the current branch. This refreshes the badge and never touches the working tree.
- **Switch branch**: hovering a Session row replaces the clock cell with the native action strip; a matching green branch chip appears at the left of that strip. Click it to open a picker of the directory's local branches (filterable, with `current` / `session` tags; type to filter, `↑`/`↓` to highlight, `Enter` to switch). Choosing a branch updates this Session's record and runs `git switch`; local modifications are carried over when they do not conflict; when git refuses because they would be overwritten, a confirmation dialog lists the conflicting files, and only "discard and switch" runs the forced checkout; a missing branch or a non-repository directory only shows a notice.
- **Composer switcher**: the composer toolbar (right of the `+` and the mode pills) shows the active Session directory's current branch; clicking it opens the same branch picker. It acts on that Session's directory with the same rules (non-conflicting local changes are carried over; a refused overwrite opens the conflict-file dialog; a missing branch or a non-repository shows a notice).
- The picker is per Session, but the working directory is shared: switching one Session changes the checkout for every Session in that directory; other Sessions keep their own recorded branch, and their badges show the difference without ever switching back automatically.
- Switching only addresses Sessions this plugin recorded: the request carries a `sessionId` and a local branch name, and the directory comes from the Host's own store, so it cannot be used to check out an arbitrary directory or ref.
- Recording happens at creation time, when a blank Session becomes current (re-recorded from HEAD), or when the branch picker switches a Session. Sessions that predate the plugin are backfilled on first sight and flagged `inferred`.

## OpenCode model sync

Keep the DSH model picker in step with the models OpenCode can serve locally. The plugin reads `~/.cache/opencode/models.json` (the models.dev catalog OpenCode maintains) and `~/.config/opencode/opencode.jsonc` (your own provider/model additions), translates each model into a DSH pi-ai entry, and merges it into an **existing** DSH provider route through the public settings service.

- **Existing routes only**: a route matches by id or `baseURL` (DSH `opencode-go` pairs with `https://opencode.ai/zen/go/v1` automatically). The sync never creates a provider and never changes its endpoint or credential reference. It only handles routes that already declare an explicit `models` list; a route that relies entirely on the installed pi-ai catalog, or only on `modelOverrides`, is not converted into a fixed list.
- **Add, never remove**: the first pass appends missing models to the end of the route list; entries already in the profile stay untouched.
- **Never overwrite hand tuning**: imported entries are remembered in `$DSH_HOME/storages/raindrop-plugin-opencode-sync.json`. When OpenCode later changes a name, context size, or effort ladder, only an entry that still matches what the plugin wrote is refreshed; once you edit one by hand, the plugin leaves it alone for good.
- **Deleted stays deleted**: remembered model ids keep a deletion from being undone; removing an auto-imported model from the DSH profile means later syncs will not add it back.
- **When it runs**: once after the Host starts, whenever OpenCode rewrites `models.json` or `opencode.jsonc` (1.5 s debounce), and every 30 minutes. The model menu's root pane also gets a "Sync OpenCode models" row that runs a pass immediately.
- **Field mapping**: `limit.context` → `contextWindow`, `limit.output` → `maxTokens`, `image` in `modalities.input` → `input: [text, image]` (video/audio/pdf are dropped, since DSH forwards only text and images), and declared `reasoning_options` effort values → `reasoningEfforts`. A reasoning model without a declared effort ladder gets no effort selector, rather than a guessed wire value that would fail at the provider.
- **Credentials never cross**: only names, ids, capacities, modalities, and reasoning options are read. An `apiKey` in the OpenCode config is not copied into DSH and never appears in the status route.

The sync is on by default, but it only writes when an OpenCode catalog and a matching DSH route both exist. To turn it off:

```yaml
# ~/.dsh/profiles/web/cordis.patch.yml
- id: ui-raindrop-plugin
  config:
    opencodeSync:
      enabled: false
```

Optional settings:

| Key | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Turn the whole sync off. |
| `providers` | automatic | Explicit route → OpenCode provider id map; set a route to `false` to skip it. |
| `includeDisabled` | `false` | Also sync providers listed in OpenCode’s `disabled_providers`. |
| `intervalMinutes` | `30` | Periodic pass interval (1–1440 minutes). |

`GET /opencode-models/status` reports the last pass, the source paths, and parse errors (never file contents); `POST /opencode-models/sync` runs a pass immediately.

After upgrading the plugin, reload the Host half (restart `dsh web`, or trigger a profile reload as described under [Install](#install)); the automatic pass and the manual menu row only exist once the new Host code is running. A browser refresh alone updates the client half.

## Install

From npm (recommended):

```bash
dsh plugin --profile web add dsh-raindrop-plugin
```

From a local checkout (link, for development):

```bash
dsh plugin --profile web add /absolute/path/to/dsh-raindrop-plugin
```

The package declares `dsh.bundle.patch`, so the plugin manager installs it as a profile bundle, inserts the `ui-raindrop-plugin` row, and records it in `dsh.profile.bundles`. Refresh the browser tab after installing. No rebuild is needed — `lib/client.js` is hand-written in the same module format as the shipped client bundles.

After editing the **Host half** (`lib/index.js`) of an installed link package, `dsh web` replaces it on the next profile reload — edit `~/.dsh/profiles/<name>/cordis.patch.yml` once (for example add and remove a comment), or restart `dsh web`. Client-only changes just need a page refresh. Registry installs are plain copies, so reinstall to pick up edits.

To remove it:

```bash
dsh plugin --profile web remove dsh-raindrop-plugin
```

## Changing the date style

The style is two constants at the top of [`lib/client.js`](lib/client.js):

```js
const FORMAT = "localized"; // localized | numeric | iso
const SHOW_YEAR = "auto";   // auto | always | never
```

| FORMAT | example |
| --- | --- |
| `localized` (default) | `10月29日` / `Oct 29` |
| `numeric` | `10-29` (year prefix per `SHOW_YEAR`) |
| `iso` | `2026-10-29` |

`SHOW_YEAR` controls when the year is included: `auto` (only outside the current year), `always`, or `never`. With a link install, save the file and refresh the tab — no reinstall, no rebuild. A registry install is a copy, so reinstall the package after editing.

The plugin can also be switched off entirely from the GUI's plugin settings, like any profile bundle.

## How it works

`@deepseek-ai/dsh-client-ui-workspace` ships only a bundled `lib/client.js`; neither the row clock nor the header action list is a slot, so there is no declarative seam. The plugin uses the UI's own stable contracts:

**Inline dates**

1. `ctx.sessions` supplies `byId[id].updatedAt`; the first-conversation day comes from this package's Host route (`createdAt`).
2. Each `[data-row-key="session:<id>"]` row's clock span (CSS-module local `_time`) gets a `data-dsh-session-date` attribute with the formatted day.
3. An injected stylesheet hides the relative text (`font-size: 0`) and paints the stamped day through `::after { content: attr(...) }`. React keeps owning its text nodes; the plugin never rewrites them.
4. A filtered `MutationObserver` (session rows and the sidebar header only) plus a `ctx.sessions.list` subscription re-stamp rows on list changes, new rows, pending-activity transitions, and locale switches. Pending rows (`aria-hidden="true"`) keep their status label.

**Sorting and filtering**

5. While date sorting is on, the rows' direct parent temporarily becomes a flex column and each row wrapper gets a CSS `order`. React keeps owning document order; no node is moved.
6. Rows outside the range get one hidden attribute; a workspace section whose sessions are all filtered out is hidden, and an empty-range notice appears at the top of the list.

**Host routes**

7. The browser cannot see `createdAt` (`session.list` only carries `updatedAt`), so the Host half reads durable headers through the public `sessionQuery.listSessions()` and serves `GET /session-date/dates` as `{ sessions: { [id]: createdAt }, fetchedAt }`. The route passes `connection.authorizeIndex` (401 without the browser session cookie) and exposes only ids and creation instants — no titles, prompts, or paths — with a 15 s cache.
8. The second authenticated route, `GET /dsh-version/latest`, returns `{ latest, checkedAt, stale? }` from npm's `@deepseek-ai/dsh/latest` manifest. It uses an 8 s deadline, caches success for 10 minutes and failure for 60 s, and prefers a stale successful read over an error so an offline page keeps the last known version.

**Own-quota alert**

9. The composer's model label carries `data-provider-id` (the documented `conversation.input.model.label` contract), which is the live source. When no composer is mounted (plugin manager, settings), the selected Session's durable `projectionValues.modelSelection.next` / `lastUsed` from `ctx.sessions.list` stands in, and the last known provider bridges the gap while navigating.
10. The warning is a body-level fixed strip. Showing it adds a `data-dsh-own-quota` attribute to `#root`, whose stylesheet rule reserves the 32px top band while the strip is fixed over that band; hiding it removes the attribute and the frame returns to its previous height. No React-owned node is moved or replaced.

**DSH versions**

11. The current release comes from `window.__DSH_BOOT__.release` (version plus optional commit) — the same identity the module system uses, so it follows the build actually running in the tab rather than a package path.
12. The latest release comes from the Host route above, with the public npm manifest as a browser fallback. The footer block is inserted before `sidebar.settings` in the footer DOM; the stylesheet places it in the bottom grid to the right of the account at every width; narrow sidebars ellipsize the version value. It is re-ensured when the footer re-renders, hidden under the sidebar's collapsed class, and refreshed every five minutes; foreground, focus, and online events request `?refresh=1` so the Host skips its cache and re-reads npm.

**Session git version**

13. The Host half listens to the public `session/created` event and records `git -C <header.cwd> rev-parse --abbrev-ref HEAD`; Sessions that predate the plugin are backfilled the first time `GET /session-git/branches` sees them, and a directory that is not a repository is not retried for ten minutes.
14. `GET /session-git/branches` returns `{ sessions: { [id]: { branch, cwd, inferred, detached } }, current: { [cwd]: branch }, fetchedAt }`. `current` lets the browser mark mismatches without running git; the body is cached for five seconds.
15. `POST /session-git/record` accepts only `{ sessionId }`: it reads that Session directory's HEAD and overwrites the record without running `git switch`. It refreshes the stale record of a reused blank Session; a Session with no record yet is resolved through `sessionQuery`. Responses are `ok | unknown | not-git`.
16. `GET /session-git/list?sessionId=` reads the directory's local refs (`git for-each-ref refs/heads`) and the real HEAD. `POST /session-git/switch` accepts `{ sessionId, branch }`, refuses a missing branch or a non-repository, runs `git switch` directly (git carries non-conflicting local changes along) and returns `dirty` only when git itself refuses because changes would be overwritten (parsing the conflicting `files` out of git's error); `force: true` retries with `git switch --discard-changes` (discarding those changes), then updates the store's `branch` / `recordedAt` for that Session only; responses are `switched | same | dirty | missing | not-git | unknown | error`. Requests for the same directory share one per-directory lock. The composer toolbar button reuses the same picker and is inserted after the `conversation.input.left` slot; for anchors in the lower half of the window the panel flips above the anchor so it does not cover the input. The picker keeps the filter input focused: `↑`/`↓` move a highlighted row (wrapping, with the current branch selected first) and `Enter` switches it; filtering resets the highlight to the first match.

**Session project label**

17. The public `ctx.get("workspaces")` store lists workspaces with `title`, `path`, and `sessionIds`. The plugin first resolves a Session by membership, then by the longest workspace `path` that prefixes `cwd`, then by the workspace group header around the row, then by the final `cwd` segment. The full resolved path becomes the title span's native tooltip.
18. The title span (CSS-module local `_title`) gets `data-dsh-session-project`; a stylesheet paints the name as a 10px semibold chip at the start of the title line (`::before` + `attr()`), an inline block with its own `max-width` and ellipsis, while the parent's `text-overflow: ellipsis` still governs the title text after it. The row's line height stays at the app's 20px instead of squeezing the title. No React-managed text node or child is inserted, and the label re-stamps with the sessions and workspaces stores.
19. The tier (full name / 30% prefix / 6px dot) follows the sidebar width through `data-dsh-session-project-mode` on `<html>`; CSS then changes the chip's `max-width` or turns it into a dot. A width change only writes that one attribute instead of walking the rows. The width comes from a `ResizeObserver` on the sidebar column itself, with the frame's `grid-template-columns` mutations as a fallback, so hover expansion, dragging, and collapse all switch tiers immediately.

**Sidebar width**

20. The layout store does not persist `layoutInfo.sidebar`; `setSidebar` clamps 264–420, so collapsing goes through `toggleSidebar` while expanding or setting a width uses `setSidebar`. The plugin stores the width and the hover/pin preference in localStorage; on load it collapses to the rail when hover reveal is on, or restores the width when pinned. Its default expanded width is 360px, and a one-time marker (`dsh-raindrop-plugin:sidebar-width:min-360`) lifts any narrower saved width to 360. A document `pointermove` expands from the rail and schedules the collapse when the pointer is away, but keeps it open while the resize handle is active or any menu/popover is open; the header pin toggles the mode. The frame's React action bag and the pin are internal seams; if absent, the feature no-ops.
21. **OpenCode model sync**: after `loader.await()`, the Host reads `~/.cache/opencode/models.json` and `~/.config/opencode/opencode.jsonc`, matches existing provider routes by id or `baseURL`, and translates each model into a pi-ai profile. New models, plus entries that still match what the plugin wrote, are written back through `ctx.settings.mutate(entryId, [{ op: 'set', path: ['providers', route, 'models'], value }], revision)`; the resulting volatile `llm-pi-ai` update refreshes the model catalog. Bookkeeping lives in `$DSH_HOME/storages/raindrop-plugin-opencode-sync.json`: `known` keeps a deleted id from coming back, and `managed` records which entries the plugin still owns.

If a future DSH build renames the CSS-module local, the plugin falls back to the row's third direct `<span>` for the clock and its second direct `<span>` for the title; if the row structure changes entirely, it becomes a no-op rather than mangling the row. Sorting/filtering likewise only engages when the structure matches.

## Compatibility

Written against DSH `0.2.1-rc.5` (web profile). The client half needs the `sessions` service; the Host half needs `webServer`, `connection`, and optionally `sessionQuery` (when absent, the dates route returns an empty map and dates fall back to last activity). The project label optionally reads the public `workspaces` service; without it, the workspace group header or the Session `cwd` still supplies a name. The own-quota alert uses the model label's `data-provider-id` or the Session `modelSelection` projection; when neither exists it stays out of the way. The version row uses `window.__DSH_BOOT__.release` and the npm-backed Host route; an offline Host shows the failure state rather than blocking the UI. The sidebar width/hover feature uses the layout frame's internal `setSidebar`/`toggleSidebar` action bag and its 56px collapsed rail; if either is absent, the sidebar keeps the app's default width. The session git version relies on the public `session/created` event, `sessionQuery`, and a working `git` executable; a non-repository directory, a missing git, or a missing event just means no badge. The plugin never switches branches by itself; only the branch picker changes the checkout. The branch picker additionally needs the Host half's `GET /session-git/list` and `POST /session-git/switch` routes; with an older Host it shows a read failure and leaves the branch alone. The OpenCode model sync needs the Host's `settings`/`configEditor` services, OpenCode's local `models.json` / `opencode.jsonc`, and the model picker's `conversation.input.model.options` slot; when any is absent there is simply no sync pass or no menu row, and no configuration is written. An older Host without the `/opencode-models/*` routes never shows the sync row.
