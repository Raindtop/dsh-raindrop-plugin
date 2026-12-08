# dsh-raindrop-plugin

一个 DSH Web GUI 插件：把侧边栏会话列表里的**相对时间**（“刚刚 / 5分钟 / 3天 / 2个月”）换成**具体日期**，在侧栏头部加一个「日期视图」面板（切换首次对话/最后活动、按日期排序、按日期范围筛选），在“新会话”的工作区选择菜单里加一个**搜索框**，在每个会话标题行首显示**所属工作区/项目名**（标题行高恢复为应用默认的 20px），在当前模型使用自己的 DeepSeek 账号额度时在**顶部显示告警**，在侧栏底部显示**当前与最新的 DSH 版本**，记住**刷新后不重置的侧栏宽度**，支持**悬停展开侧栏（可 pin 固定）**，记录每个会话创建时所在的 **git 分支**（会话行显示分支徽标，悬停行后可手动切换，输入框工具栏里也能直接切换当前工作区分支；插件从不自动切分支），并把 **OpenCode 本地可用的模型自动同步进模型选择器**（只补已有 provider，手调过的条目不覆盖）。

![侧边栏日期视图](docs/preview.png)

```
之前：  刚刚    5分钟   3小时   3天     2个月
之后：  10月29日 10月29日 10月29日 10月26日 8月30日
```

跨年会话显示年份（`2025年10月29日`）；英文界面显示 `Oct 29` / `Oct 29, 2025`。

## 功能

- **行内日期**：每个会话行末尾显示日历日（默认“最后活动”，可切换为“首次对话”）。
- **工作区搜索**：打开“新会话”的工作区菜单后，顶部会出现搜索框。工作区菜单最多显示 5 行，其余滚动，搜索框和“添加工作区”固定在两端；输入时列表只保留匹配的工作区；`↑`/`↓` 移动高亮，`Home`/`End` 跳到第一个/最后一个匹配项，`Enter` 切到当前高亮项（没有高亮时优先名称完全匹配，其次第一个匹配项）。没有匹配时输入框下划线变橙色，`Enter` 不动作。每行在名称下方还会显示该项目的完整路径（浅灰小字）；一行放不下时省略中间的目录、保留开头和项目名，悬停可看完整路径。
- **自有额度告警**：当前会话选中的模型由自己的 DeepSeek 账号提供时（`deepseek-account` 账号登录路由或 `deepseek-official` 官方 API Key 路由），窗口顶部会固定显示一条琥珀色告警：**“正在使用自己的额度！”**（英文界面为 **“You are using your own quota!”**）。切到其他供应商后立即消失，不遮挡、不拦截操作。`qz` 等第三方网关有自己的计费，不会触发。
- **DSH 版本**：侧栏底部与账号同一行的右侧显示**当前**运行的版本和 npm 上的**最新** `@deepseek-ai/dsh` 版本，并用绿色 `已是最新` 或橙色 `可更新` 标记差异（跟随 npm 的 `latest` 标签）；每 5 分钟刷新一次；页面重新回到前台、窗口获得焦点或网络恢复时立刻再查一次，侧栏折叠时隐藏。
- **侧栏宽度记忆**：左侧栏可在 264px–420px 之间拖动；插件会记住宽度并在刷新后恢复，会话列表不会又缩回默认的 280px。折叠/窄屏模式下的宽度不保存，布局 store 不支持时回退到应用默认值。
- **悬停侧栏**：侧栏平时收起为 56px 图标条；鼠标移到图标条或侧栏上展开到记住的宽度，移开后 120ms 收起。侧栏标题栏里有一个 pin 按钮可固定打开，再点一次回到悬停模式；pin 状态会记住，悬停模式默认开启。收起时图标条只保留应用 logo 和底部账号；新建会话、插件、自动化、更多、添加工作区、搜索等快捷图标都隐藏，悬停展开后随完整侧栏一起回来。
- **项目标签**：每个会话行在标题行首显示所属工作区/项目名，做成蓝色小 chip（浅蓝底、深蓝字、10px 半粗），平铺的会话列表也能一眼看出 `dsh-raindrop-plugin` / `DeepseekChatBack` / `SuperFish` 等来源；悬停标题可看完整目录。标签和标题同一行，行高恢复为应用默认的 20px。
- **会话 git 版本**：会话创建时记录其工作目录所在的 git 分支，会话行时钟旁显示浅绿色分支徽标（不一致时保持琥珀色警告）；插件从不自动切换分支，悬停会话行后点操作区的绿色分支徽标，可把这个会话切到另一个本地分支并更新记录；输入框工具栏也有同一个切换入口。未提交的改动不与目标分支冲突时会随切换一起带过去；git 拒绝（会被覆盖）时会弹框列出冲突文件，确认后才丢弃这些改动并强制切换。
- **OpenCode 模型同步**：读取 OpenCode 的 `models.json` 与 `opencode.jsonc`，把缺失的模型补进匹配的 DSH provider 路由；只加不删、不新建路由、不覆盖手动改过的条目，删除过的模型不会自动回来。模型菜单里也有手动同步入口。详见 [OpenCode 模型同步](#opencode-模型同步)。
- **日期视图面板**：侧栏头部的日历按钮（侧栏展开时显示，在原生“视图选项”滑杆按钮左侧）。
  - 显示日期：`最后活动` / `首次对话`
  - 按日期排序：`默认（侧栏排序）` / `日期：新 → 旧` / `日期：旧 → 新`
  - 筛选日期：`全部` / `今天` / `近 7 天` / `近 30 天` + 自定义起止日期
  - `清除筛选`
- 选择结果保存在 `localStorage`，刷新页面后保持。
- 排序与筛选只影响侧栏当前渲染出来的行；工作区分组模式下按“每个展开的工作区内部”排序，折叠的工作区不会被自动展开。
- “首次对话”取自会话 header 的 `createdAt`（Host 侧读取）；如果“新会话”草稿被搁置很久后才使用，这个时间可能早于第一条消息。需要精确到“首条用户消息时间”的话还得扫描完整日志，暂未实现。

## 自有额度告警

![自有额度告警](docs/own-quota.png)

告警跟随**当前屏幕上这条会话选中的模型**，不是全局账号状态：把模型切到第三方供应商，告警消失；切回「DeepSeek 账号」下的模型，告警回来。打开插件管理、设置等入口页时告警会继续保留，因为下一次请求仍会花自己的余额。

哪些供应商标记为“自有额度”由 [`lib/client.js`](lib/client.js) 顶部一个集合决定：

```js
const OWN_QUOTA_PROVIDERS = new Set(["deepseek-account", "deepseek-official"]);
```

`deepseek-account` 是 DeepSeek 账号登录路由，`deepseek-official` 是官方 API Key 路由。想连第三方账号一起提醒（例如 `"qz"`），把它的 provider id 加进去；不想提醒某个路由就从集合里删掉。这些 id 与模型选择器上的 `data-provider-id` 一致；插件不读取 API Key、账号 token 或账户余额。

## DSH 版本

![DSH 版本](docs/dsh-versions.png)

侧栏底部与账号同一行显示两个版本，所有宽度都保持并排；窄侧栏时版本号会省略：

- **当前**取自当前页面的 boot manifest（`window.__DSH_BOOT__.release`），所以它精确对应当前标签页实际运行的构建；悬停可以看到 commit。
- **最新**取自 npm 的 `latest` dist-tag。Host 半在 `GET /dsh-version/latest` 提供并缓存 10 分钟；npm 暂时不可达时优先复用上一次成功结果，路由缺失时浏览器会直接回退到公开的 npm manifest。
- 绿色 `已是最新` 表示两个字符串一致；橙色 `可更新` 表示不一致；`检查中…` 是首次请求；`获取失败` 表示两个来源都没有响应。页面保持打开时每 5 分钟刷新一次；标签页重新可见、窗口获得焦点或网络恢复时立即重查（最多 30 秒一次），并跟随界面语言。“当前”版本来自页面启动时的构建清单，只有刷新页面才会变。
- 侧栏折叠时这一块隐藏。它只读取版本字符串，不会安装、更新或读取账号数据。

## 侧栏宽度

左侧栏可拖动范围是 264–420px，但应用的布局 store 每次加载都从 280px 开始。插件把最后一次拖动的宽度存在 `localStorage`（`dsh-raindrop-plugin:sidebar-width`），并在布局 frame 挂载后恢复，所以刷新不会把会话列表缩回默认宽度。插件自己的默认展开宽度是 360px：第一次加载、悬停展开和没有保存过宽度时都用它，之前保存的窄宽度会在升级后被一次性抬到 360px（更宽的选择保留）。

- 拖动结束后 200ms 防抖保存一次；264–420 以外的值（折叠/窄屏）忽略，保存的宽度不会强行展开侧栏。
- 恢复通过布局 frame 的 `setSidebar` action 完成；公开的 `ctx.layout` 服务只暴露折叠开关。如果 frame 结构变化，功能自动失效，保留应用默认宽度。
- 清除站点存储会忘记已记住的宽度。

### 悬停展开

默认情况下侧栏只显示 56px 图标条。鼠标移到图标条或侧栏上会展开到记住的宽度；移开后 120ms 收起。侧栏标题栏里的小 pin 按钮可以固定打开，再点一次回到悬停模式。pin 状态存在 `localStorage`（`dsh-raindrop-plugin:sidebar-hover`），悬停模式默认开启。

- 只要拖拽条在用，或任意菜单/浮层打开（视图选项、日期面板、分支选择器、工作区选择、账号/模型菜单），侧栏就保持展开，即使鼠标移到主区域；等菜单关闭且鼠标在外面再移动才收起。
- 侧栏收起时图标条只保留应用 logo 和底部账号。新建会话、插件、自动化、更多、添加工作区、搜索等原生快捷图标，以及 pin/日期按钮都隐藏；悬停展开后完整侧栏和所有控件一起回来。
- 侧栏收起时 pin 和日期按钮都隐藏；悬停展开后才能看到。pin 的 tooltip 在悬停模式下是 `固定侧栏`，固定后是 `启用悬停展开`。

## 项目标签

![会话项目标签](docs/session-project.png)

*（示意图：按插件的真实行样式渲染，360px 侧栏、完整名称档。）*

每个会话行的标题行首有一条浅蓝色的项目标签：浅蓝底、深蓝字、10px 半粗。对于跨工作区平铺的会话列表，它能直接回答“这条会话属于哪个项目”。

- **名称来源**：优先取会话所属工作区的标题（公开 `workspaces` store 的成员关系），其次取 `cwd` 匹配到的最长工作区路径，再次取行所在的工作区分组标题，最后回退到 `cwd` 的最后一段目录名。
- **完整路径**：悬停标题显示原生 tooltip，内容是工作区或会话目录；标签不会读取提示词、消息或凭据。
- **布局**：标签在标题行内、正文之前，所以整行仍然是一行，标题恢复应用默认的 20px 行高（不再是两行挤进 32px）。标签最多占标题格宽度的 50%，超长项目名自己省略号，标题在标签之后照常省略。
- **三档宽度**：侧栏 ≥ 350px 显示完整项目名；300–350px 收紧到 30% 宽（只剩前缀）；更窄时退化成 6px 圆点，只保留“这行有项目”的提示。档位由根元素的 `data-dsh-session-project-mode` 属性切换，标签本身不重新打戳。
- **颜色**：标签文字和底色由主题 token 混出（`color-mix` 混 `--dsw-alias-state-business-primary` 与 `--dsw-alias-label-primary`），浅色下是深蓝、深色下自动变亮，两套主题都过 4.5:1 对比度；不支持 `color-mix` 的浏览器回退到固定深蓝。
- **悬停时**：应用会在悬停会话行时横向滚动被裁掉的标题（marquee），标签随标题一起滚动，鼠标移开即回到行首。
- **更新**：会话列表或工作区列表变化、界面语言/布局重渲染时会重新标记。没有工作区、也没有可用 `cwd` 的会话不显示标签，其他行为不变。

## 会话 git 版本

会话创建时，Host 半读取该会话 `cwd` 的当前分支，存进 `$DSH_HOME/storages/raindrop-plugin-session-git.json`；文件里只有 `sessionId → { 分支, 目录 }`，没有提交内容、文件或提示词。

- **显示**：会话行的时钟位置左侧显示浅绿色分支小徽标（如 `dev-20261011`），悬停可看完整分支名；鼠标停在行上时该区域让位给原生操作按钮。
- **不一致**：目录当前分支与记录不同时，徽标变琥珀色，悬停提示同时给出两个分支。
- **手动切换**：插件**从不自动切换分支**。新建会话、刷新页面、点会话行、快捷键或列表变化都不会执行 `git switch`；唯一会改 checkout 的入口是下方的分支选择器。
- **空白会话**：应用会把“新会话”复用一个空白会话，它的旧记录可能还是上一次的分支。插件对空白会话只**重记**当前 HEAD（`POST /session-git/record`），从不据此切换；等你真正发消息后，记录就是当前分支。这只是刷新徽标，不碰工作区。
- **切换分支**：鼠标停在会话行上时，时钟区域让位给原生操作区，操作区左侧会出现同色绿色分支小徽标。点它打开该目录的本地分支选择器（可筛选，带 `当前` / `会话` 标记；输入筛选，`↑`/`↓` 高亮，`Enter` 切换）。选择后更新这个会话的记录并执行 `git switch`；本地未提交的改动如果不与目标分支冲突，会随切换一起带过去；如果 git 拒绝（本地改动会被覆盖），会弹出确认框列出冲突文件，取消则不改分支，确认“丢弃并切换”才执行强制切换；分支不存在或不是 git 仓库时只提示。
- **输入框切换**：输入框底部工具栏（“+”和权限模式右侧）显示当前会话目录的分支；点它打开同一个分支选择器。它只作用于当前会话的目录，规则与行内选择器一致（不冲突的本地改动会随切换带过去；git 拒绝覆盖时弹出冲突文件确认框；分支不存在或非仓库只提示）。
- 选择器是会话级的，但工作目录是共享的：切换一个会话会改变该目录的 checkout；同目录其他会话仍保留各自记录的分支，徽标会显示它们与当前 checkout 的差异，但不会自动切回。
- 切换只针对插件记录过的会话：请求带 `sessionId` 和本地分支名，目录来自 Host 自己的记录，不能借此切到任意目录或 ref。
- 记录发生在会话创建时、空白会话成为当前会话时（重记当前 HEAD），或通过分支选择器切换时；插件安装前就存在的旧会话在第一次出现在列表时补记当时分支，并标记为 `inferred`。

## OpenCode 模型同步

把 OpenCode 本地可用的模型自动补进 DSH 的模型选择器：插件读取 `~/.cache/opencode/models.json`（OpenCode 自己维护的 models.dev 目录）和 `~/.config/opencode/opencode.jsonc`（你自定义的 provider/model），把每个模型翻译成 DSH 的 pi-ai 配置，再通过公开的 settings 服务合并到**已有的** DSH provider 路由里。

- **只补已有路由**：按路由 id 或 `baseURL` 匹配（例如 DSH 的 `opencode-go` 与 `https://opencode.ai/zen/go/v1` 自动配对）；不会新建 provider，也不会改端点或凭据。只处理已经显式列出 `models` 的路由——完全依赖 pi-ai 内置目录或只用 `modelOverrides` 的路由不会被改成一份固定列表。
- **只加不删**：第一次同步把缺失的模型追加到该路由的 `models` 末尾；已经在配置里的条目原样保留。
- **不覆盖手调**：第一次同步导入的模型会记在 `$DSH_HOME/storages/raindrop-plugin-opencode-sync.json`。之后 OpenCode 更新名称/上下文/推理档位时，只有“仍是插件上次写入的那份”才会跟着更新；你手动改过某个模型后，插件就不再动它。
- **删了就不会回来**：同步记录里保留“见过”的模型 id；你从 DSH 配置里删掉一个自动导入的模型后，后续同步不会把它再加回来。
- **什么时候同步**：Host 启动后一次、OpenCode 的 `models.json` / `opencode.jsonc` 变化时（1.5 秒防抖）、以及每 30 分钟一次。模型菜单的根层还有一个「同步 OpenCode 模型」按钮，点一下立即同步。
- **字段映射**：`limit.context` → `contextWindow`，`limit.output` → `maxTokens`，`modalities.input` 里的 `image` → `input: [text, image]`（忽略 video/audio/pdf），`reasoning_options` 里的 effort 值 → `reasoningEfforts`。没有声明 effort 列表的推理模型不会生成推理档位，避免猜错线格式导致请求失败。
- **不碰凭据**：只读模型名、id、容量、模态和推理选项；OpenCode 配置里的 `apiKey` 不会进入 DSH，也不会出现在状态接口里。

默认开启，但只有同时存在 OpenCode 目录和匹配的 DSH 路由时才会真正写配置。想关掉：

```yaml
# ~/.dsh/profiles/web/cordis.patch.yml
- id: ui-raindrop-plugin
  config:
    opencodeSync:
      enabled: false
```

可选配置：

| 键 | 默认 | 含义 |
| --- | --- | --- |
| `enabled` | `true` | 关掉整个同步。 |
| `providers` | 自动 | 路由 → OpenCode provider id 的显式映射；写 `false` 可跳过某个路由。 |
| `includeDisabled` | `false` | 连 OpenCode 的 `disabled_providers` 也同步。 |
| `intervalMinutes` | `30` | 定时同步间隔（1–1440 分钟）。 |

状态接口 `GET /opencode-models/status` 返回最后一次同步结果、源文件路径和错误（不含文件内容）；`POST /opencode-models/sync` 立即触发一次。

升级插件后 Host 半需要重载（重启 `dsh web`，或按「安装」一节的方法触发一次 profile 重载），自动同步和模型菜单里的手动入口才会生效；只刷新浏览器只能更新客户端代码。

## 安装

从 npm 安装（推荐）：

```bash
dsh plugin --profile web add dsh-raindrop-plugin
```

本地源码 link 安装（开发用）：

```bash
# 在本目录执行（这是一个本地源码包，无需构建）
dsh plugin --profile web add /absolute/path/to/dsh-raindrop-plugin
```

包内声明了 `dsh.bundle.patch`，插件管理器会把它作为 profile 组合包安装、插入 `ui-raindrop-plugin` 行，并写入 `dsh.profile.bundles`。装完刷新一下浏览器页面即可；`lib/client.js` 是手写的、与官方客户端包相同的模块格式，不需要编译。

改动已安装（link）插件的**宿主侧**代码（`lib/index.js`）后，`dsh web` 会在下一次 profile 重载时替换它——修改一次 `~/.dsh/profiles/<name>/cordis.patch.yml`（例如加一行注释再删掉）或重启 `dsh web` 即可；客户端代码改动只需刷新页面。registry 安装是纯拷贝，改代码后需要重装。

卸载：

```bash
dsh plugin --profile web remove dsh-raindrop-plugin
```

## 调整日期格式

格式是 [`lib/client.js`](lib/client.js) 顶部的两个常量：

```js
const FORMAT = "localized"; // localized | numeric | iso
const SHOW_YEAR = "auto";   // auto | always | never
```

| FORMAT | 示例 |
| --- | --- |
| `localized`（默认） | `10月29日` / `Oct 29` |
| `numeric` | `10-29`（是否带年看 `SHOW_YEAR`） |
| `iso` | `2026-10-29` |

`SHOW_YEAR` 决定何时显示年份：`auto`（只有非当前年份才显示）、`always`、`never`。以 link 方式安装时，改完存盘、刷新页面即可，不用重装、不用构建；registry 安装是拷贝，改完需要重装。

也可以在 GUI 的插件设置里直接停用这个组合包，和普通插件一样。

## 实现原理

`@deepseek-ai/dsh-client-ui-workspace` 只发布了打包后的 `lib/client.js`，行内时间不是 slot，头部按钮列表也不是 slot，没有现成的声明式接缝。插件因此利用界面自身的稳定约定：

**行内日期**

1. 从公开的 `ctx.sessions` 会话仓库读取 `byId[id].updatedAt`；首次对话日期从本包的 Host 路由读取 `createdAt`。
2. 给每个 `[data-row-key="session:<id>"]` 行的时钟 `<span>`（CSS Module 类名以 `_time` 结尾）打上 `data-dsh-session-date` 属性，值为格式化后的日期。
3. 注入样式：隐藏该 `span` 的相对文字（`font-size: 0`），用 `::after { content: attr(...) }` 画出日期。React 始终拥有自己的文本节点，插件从不替换文本，因此重新渲染不会互相打架。
4. 用过滤过的 `MutationObserver`（只关心会话行和侧栏头部内的变动）加 `ctx.sessions.list` 订阅，在列表变化、新行插入、状态切换时重新打戳。处于“待审批”等状态的会话行（`aria-hidden="true"`）保留原状态文案。

**排序与筛选**

5. 行外层容器在排序开启时临时变成 flex 列，每行 wrapper 设置 CSS `order`；React 始终拥有文档顺序，插件从不移动节点。
6. 范围外的行加一个隐藏属性；工作区内的行全部被筛掉时整段隐藏，并在列表顶部显示“没有符合日期范围的会话”。

**Host 路由**

7. 浏览器拿不到 `createdAt`（`session.list` 只带 `updatedAt`），所以 Host 半用公开的 `sessionQuery.listSessions()` 读取 durable header，在 `GET /session-date/dates` 返回 `{ sessions: { [id]: createdAt }, fetchedAt }`。路由走 `connection.authorizeIndex` 的浏览器会话校验（无 cookie 返回 401），只暴露会话 id 与创建时间，不返回标题、提示词或路径；15 秒缓存。
8. 第二条校验路由 `GET /dsh-version/latest` 返回 npm `@deepseek-ai/dsh/latest` 的 `{ latest, checkedAt, stale? }`。它使用 8 秒超时，成功缓存 10 分钟、失败缓存 60 秒；刷新失败时优先返回上一次成功值，避免离线时丢掉已知版本。

**自有额度告警**

9. 输入框的模型标签带有 `data-provider-id`（官方 `conversation.input.model.label` 约定），这是实时来源；没有输入框的入口页（插件管理、设置）回退到 `ctx.sessions.list` 中当前会话的 durable `projectionValues.modelSelection.next` / `lastUsed`，并用“最后一次已知 provider”在页面切换期间兜底。
10. 告警条是挂在 `body` 上的固定元素；显示时给 `#root` 加 `data-dsh-own-quota` 属性，样式规则在顶部预留 32px 高的一条带，告警固定在带内；隐藏时移除属性，布局恢复原高。不移动、不替换任何 React 管理的节点。

**DSH 版本**

11. 当前版本来自 `window.__DSH_BOOT__.release`（版本 + 可选 commit），和模块系统使用的构建身份一致，所以它跟随标签页实际运行的构建，而不是某个包路径。
12. 最新版本来自上面的 Host 路由，Host 路由缺失时回退到公开 npm manifest。版本块插在 footer 中 `sidebar.settings` 之前；样式把它放在底部网格的右侧、与账号同级（所有宽度都并排；窄侧栏时版本号省略）。侧栏 footer 重新渲染时重新挂载，折叠时隐藏；插件每 5 分钟查一次，前台/焦点/网络恢复时带 `?refresh=1` 让 Host 绕过缓存立即回源 npm。

**会话 git 版本**

13. Host 半监听公开的 `session/created` 事件，对 `header.cwd` 执行 `git -C <cwd> rev-parse --abbrev-ref HEAD` 记录分支；插件安装前的历史会话在 `GET /session-git/branches` 首次出现时补记。
14. `GET /session-git/branches` 返回 `{ sessions: { [id]: { branch, cwd, inferred, detached } }, current: { [cwd]: 当前分支 }, fetchedAt }`；`current` 让浏览器不执行 git 也能把徽标标成不一致，5 秒缓存。
15. `POST /session-git/record` 只接受 `{ sessionId }`：读该会话目录的当前 HEAD 并覆盖记录，**不**执行 `git switch`；用于把被复用的空白会话的旧记录刷新成当前分支。会话没有记录时用 `sessionQuery` 找到它的 `cwd`，响应为 `ok | unknown | not-git`。
16. `GET /session-git/list?sessionId=` 用 `git for-each-ref refs/heads` 读本地分支和真实 HEAD；`POST /session-git/switch` 接受 `{ sessionId, branch }`，分支不存在或不是仓库时拒绝；不再预先检查工作区，直接执行 `git switch`（本地改动不冲突时由 git 一并带过去），只有 git 因改动会被覆盖而失败时才返回 `dirty`，并从 git 错误里解析出 `files`；请求带 `force: true` 时改用 `git switch --discard-changes` 强制切换（丢弃这些改动）；成功时只更新该会话的 `branch` / `recordedAt`；响应为 `switched | same | dirty | missing | not-git | unknown | error`；同一目录的请求共用一把目录锁。输入框工具栏的分支按钮复用同一个选择器，插在 `conversation.input.left` slot 之后；锚点位于窗口下半部时面板改为向上展开，避免遮住输入框。选择器始终把焦点留在筛选框：`↑`/`↓` 移动高亮行（循环，初始选中当前分支），`Enter` 切换；输入筛选后高亮重置到第一个匹配项。

**会话项目标签**

17. 公开的 `ctx.get("workspaces")` store 列出工作区的 `title`、`path` 和 `sessionIds`。插件先按成员关系匹配会话，再按 `cwd` 匹配最长的工作区路径前缀，再取行所在的工作区分组标题，最后回退到 `cwd` 的最后一段；完整路径写入标题 `<span>` 的原生 tooltip。
18. 标题 `<span>`（CSS Module 类名以 `_title` 结尾）加上 `data-dsh-session-project` 属性；样式把它画成标题行首的 10px 半粗 chip（`::before` + `attr()`），行内块、自己带 `max-width` 和省略号，父级的 `text-overflow: ellipsis` 继续管后面的标题文字。行高设为应用默认的 20px，不再压缩标题。不插入、不替换任何 React 管理的文本节点或子节点；会话列表或工作区列表变化时重新打戳。
19. 档位（完整 / 30% 前缀 / 6px 圆点）由侧栏宽度决定，写在 `<html>` 的 `data-dsh-session-project-mode` 上，CSS 选择器据此切换 chip 的 `max-width` 或把它换成圆点；宽度变化只改这一个属性，不重新遍历行。宽度取侧栏列自身的 `ResizeObserver` 尺寸（布局 frame 的 `grid-template-columns` 变化也算一次兜底），所以悬停展开、拖拽、折叠都会立刻换档。

**侧栏宽度**

20. 布局 store 不持久化 `layoutInfo.sidebar`；`setSidebar` 会把宽度夹在 264–420，所以收起要用 `toggleSidebar`，展开/设置宽度用 `setSidebar`。插件把宽度和悬停/pin 状态存进 localStorage；加载时若悬停模式开启就收起到图标条，pin 固定则恢复宽度；默认展开宽度 360px，升级后一次性把低于 360 的保存宽度抬到 360（迁移标记存在 `dsh-raindrop-plugin:sidebar-width:min-360`）。`document` 的 `pointermove` 从图标条展开，并在指针离开时安排收起，但拖拽条在用或任意菜单/浮层打开时保持展开；标题栏的 pin 切换模式。frame 的 React action bag 和 pin 都是内部接缝；缺失时功能自动失效。
21. **OpenCode 模型同步**：Host 半在 `loader.await()` 之后读取 `~/.cache/opencode/models.json` 和 `~/.config/opencode/opencode.jsonc`，按路由 id / `baseURL` 匹配已有 provider，并把模型翻译成 pi-ai profile。新增模型或“仍保持插件写入值”的模型通过 `ctx.settings.mutate(entryId, [{ op: 'set', path: ['providers', route, 'models'], value }], revision)` 写回 profile patch；随后 `llm-pi-ai` 的 volatile 配置更新会让模型目录自动刷新。同步记录保存在 `$DSH_HOME/storages/raindrop-plugin-opencode-sync.json`：`known` 让删掉的 id 不再回来，`managed` 记住哪些条目仍归插件维护。

如果以后 DSH 改了 CSS Module 的类名，插件会回退到“时钟用行内第三个直接 `<span>`、标题用第二个直接 `<span>`”；如果整行结构都变了，它只会失效（变成 no-op），不会破坏行内容。排序/筛选同样只在结构匹配时生效。

## 兼容性

按 DSH `0.2.1-rc.5`（web profile）编写。客户端依赖 `sessions` 服务；Host 半依赖 `webServer`、`connection` 和可选的 `sessionQuery`（缺失时路由返回空表，日期回退到最后活动）。项目标签可选读取公开的 `workspaces` 服务；缺失时仍可用工作区分组标题或会话 `cwd` 得到项目名。自有额度告警使用模型标签的 `data-provider-id` 或会话的 `modelSelection` projection；两者都不存在时保持静默。版本块使用 `window.__DSH_BOOT__.release` 和 npm 支撑的 Host 路由；离线时显示“获取失败”，不会阻塞界面。侧栏宽度/悬停使用布局 frame 的内部 `setSidebar`/`toggleSidebar` action bag 和 56px 折叠图标条；缺失时保留应用默认行为。会话 git 版本依赖公开的 `session/created` 事件、`sessionQuery` 和可用的 `git`；目录不是仓库、git 缺失或事件缺失时只是没有徽标，不影响其他功能。插件从不自动切换分支，只有分支选择器会改 checkout。分支选择器额外需要 Host 半的 `GET /session-git/list` 和 `POST /session-git/switch`；旧 Host 只显示读取失败，不改分支。OpenCode 模型同步依赖 Host 的 `settings`/`configEditor` 服务、OpenCode 的本地 `models.json` / `opencode.jsonc`，以及模型选择器的 `conversation.input.model.options` slot；任一缺失时只是没有同步入口或状态记录，不会修改配置，也不影响其他功能。旧 Host 没有 `/opencode-models/*` 路由，模型菜单里不会出现同步行。
