# scripts/

Tooling for the `arkononion-ui-ux` skill. Every script is plain Node.js ESM with **zero npm dependencies**. The one exception is the optional Python toolkit in [image-to-3d/](image-to-3d/README.md), which is never needed unless a 3D model is made from an image.

**Supported environments (all scripts):** Node.js 18 or newer on Windows (PowerShell, cmd, Git Bash), macOS and Linux. Verified on Node 24.13 / Windows 11. Run them from any directory. Paths are resolved relative to the current directory unless stated otherwise.

**Shared conventions**

- `-h` / `--help` prints usage and exits 0. Unknown flags are usage errors.
- Output goes to stdout. Diagnostics go to stderr. JSON is UTF-8.
- An `--out` file is never overwritten silently: pass `--force` to replace it (build-docs and visual-check are the exceptions, see below).
- Child processes are spawned with an argument array, never a shell string built from input.
- No script prints environment variable values or secret values (secret matches show the pattern id only), and none reads `~/.claude/settings.json`.
- Exit code `64` always means a usage error (except build-docs, which uses `2`).

Run the test suite (on Node 24 a glob is required, a bare directory argument fails):

```sh
node --test "tests/*.test.mjs"
```

| Script | Purpose | Quality gate |
|---|---|---|
| [environment-audit.mjs](environment-audit.mjs) | Detect runtimes, CLIs, browsers, installed skills and the project stack | Feeds every gate (decides BLOCKED vs testable) |
| [route.mjs](route.mjs) | Route a request to workflows, modules, approvals and warnings | Planning (no gate) |
| [validate-skill.mjs](validate-skill.mjs) | Check skill package integrity | A |
| `build-docs.mjs` | Regenerate derived docs, or check them for staleness | A |
| [asset-validation.mjs](asset-validation.mjs) | Validate an asset manifest against the files | G |
| [build-tokens.mjs](build-tokens.mjs) | Turn a preset into CSS tokens and a Tailwind v4 theme, with a contrast check | C, D |
| [visual-check.mjs](visual-check.mjs) | Headless screenshots and layout/console checks per viewport | B, C, D, F |
| [quality-report.mjs](quality-report.mjs) | Validate a gate A-H quality report, or create a blank one | All (A-H) |
| [video-check.mjs](video-check.mjs) | Check a film plan, a HyperFrames project and a rendered file: runtime floor, scene mounts, forbidden patterns, duration read from the MP4 header | B, C, G (films) |
| [image-to-3d/](image-to-3d/README.md) | Optional Python toolkit: Gemini images and video (only with Gemini access), then image to GLB through a Hugging Face Space, Blender cleanup, manifest entries | G (feeds asset-validation) |
| [lib/schema.mjs](lib/schema.mjs) | JSON Schema subset validator | Library |
| [lib/fsutil.mjs](lib/fsutil.mjs) | File system, front matter, link and secret-scan helpers | Library |

---

## environment-audit.mjs

**Purpose.** Records what this machine can really do, with evidence, as JSON that conforms to `schemas/capability-registry.schema.json` (object form: `generatedAt`, `platform`, `entries[]`, `skills`, `project`, `notes`). Read-only and offline.

- **CLIs and runtimes:** node, npm, pnpm, yarn, bun, python, python3, git, gh, ffmpeg, ffprobe, blender, magick, playwright, lighthouse, vercel. Each is located by scanning the PATH folders (Windows) or with `which` (POSIX, falling back to the same scan). Then its version flag runs with a 5 s timeout, four commands at a time. Status: found + version = `available-verified`. Found but the version probe failed = `available-untested`. Not found = `unavailable`. Windows `.cmd` shims run through `cmd.exe` with a validated, quoted path and constant flags only.
- **Browsers:** Chrome and Edge at known install paths. On Windows the version comes from the versioned folder next to the executable, so the browser is never launched. Playwright browser downloads come from `%LOCALAPPDATA%/ms-playwright`, `~/Library/Caches/ms-playwright`, `~/.cache/ms-playwright` or `$PLAYWRIGHT_BROWSERS_PATH`. These are `available-untested` until visual-check runs.
- **MCP servers and generators:** always `unknown` until probed with the current host's tool-discovery interface. A script cannot see session tools. Treat generators as paid until verified otherwise.
- **Skills (names only):** `~/.claude/skills`, `~/.agents/skills`, `$CODEX_HOME/skills` (or `~/.codex/skills`), project `.claude/skills` and `.agents/skills`, plus supported Claude plugin caches. Only the presence of `SKILL.md` is checked. No file contents are read.
- **Project profile** (with `--project`): framework + version (from `node_modules`, then the lockfile, then the declared range), router, styling + Tailwind major, UI kits (shadcn via `components.json`, Radix, MUI, ...), animation libraries, 3D libraries, test tools, TypeScript, package manager (`packageManager` field, then the lockfile).
- **Privacy:** paths under the home directory print as `~` (`%LOCALAPPDATA%` on Windows).

```text
node scripts/environment-audit.mjs [--project <dir>] [--out <file> [--force]]
```

| Flag | Meaning |
|---|---|
| `--project <dir>` | Project to profile. Must be an existing directory. |
| `--out <file>` | Write the JSON here and print a one-line summary instead of the JSON. |
| `--force` | Allow `--out` to replace an existing file. |

Exit codes: `0` audit completed · `1` output failed schema validation (internal error) · `2` unexpected error · `64` usage error (bad flag, `--project` not a directory, refusing to overwrite).

```sh
node scripts/environment-audit.mjs --project ../my-app --out audit.json
```

Exports: `audit({project})`, `probeCommand(spec)`, `locateCommand(name)`, `detectBrowsers()`, `detectPlaywrightBrowsers()`, `detectSkills()`, `profileProject(dir)`, `parseVersion(text)`, `redactPaths(text)`, `STATUSES`, `CLI_SPECS`, `EXIT`.
Tests: `tests/capability-detection.test.mjs`.

## route.mjs

**Purpose.** Deterministically routes a request using the weighted patterns in `routing/routes.json` (build spec section 6). It returns the primary and secondary routes, workflows, reference modules, delegate skills ("use if installed"), presets, approval checkpoints (publish/deploy, paid generation, destructive actions, external messages, uploads, spend) and `untrusted-instruction-detected` warnings. Credentials in the input are redacted from the echoed text. Offline.

It also decides how the app baseline applies. `scope` is `project`, `single-task` or `design-task`; `baseline.apply` is `all` for a project (every item in `routing/app-baseline.json`, whatever the route), `touched` with an `items` list for a task, or `none` with a `reason`.

```text
node scripts/route.mjs [--pretty] [--routes <file>] [--] "request text"
<text> | node scripts/route.mjs [--pretty]
```

| Flag | Meaning |
|---|---|
| `--pretty` | Pretty-print the JSON. |
| `--routes <file>` | Use another routes file (default `routing/routes.json`). |
| `--` | End of options. Use it before text that starts with `-`. |

Exit codes: `0` routed (empty text routes to `new-product`) · `2` routes file unreadable or invalid · `64` usage error.

```sh
node scripts/route.mjs --pretty "build a dark-mode analytics dashboard with charts"
```

Related gate: none directly. It selects the workflow whose exit checks feed the gates. Tests: `tests/routing.test.mjs`.

## validate-skill.mjs

**Purpose (Gate A, skill package integrity).** Read-only checks:

- the required files from build spec section 3 are present
- SKILL.md front matter: `name` is lowercase letters, digits and hyphens, 64 characters at most; `description` is non-empty, 1024 characters at most, no XML tags
- no empty files, and every JSON file parses
- schema conformance for the templates, the capability registry, the presets and `routing/routes.json`
- every relative Markdown link resolves
- every module, workflow and preset in routes.json exists
- every `references/*.md` and `workflows/*.md` file is reachable
- no `TODO`, `TBD` or `lorem ipsum` in shipped prose (inline code and fenced blocks are exempt)
- no secret patterns (`sk-…`, `AKIA…`, `ghp_…`, Bearer hex tokens, private-key headers and others)
- MASTER_INSTRUCTIONS.md mentions every reference and workflow file

`tests/fixtures`, `node_modules` and `.git` are excluded from the scans.

```text
node scripts/validate-skill.mjs [--root <dir>] [--json] [--required-files <a,b,...> | --fixture-mode]
```

| Flag | Meaning |
|---|---|
| `--root <dir>` | Package root (default: the package that contains the script). |
| `--json` | Print the full result as JSON instead of the checklist. |
| `--required-files <list>` | Comma-separated required paths (a trailing `/` marks a directory). Replaces the section-3 list. |
| `--fixture-mode` | Require only `SKILL.md`, `MASTER_INSTRUCTIONS.md` and `routing/routes.json`. For small test packages. |

Exit codes: `0` every check passed (warnings allowed) · `1` at least one check failed · `64` usage error or root not found.

```sh
node scripts/validate-skill.mjs
node scripts/validate-skill.mjs --root tests/fixtures/mini-skill-valid --fixture-mode
```

Exports: `validateSkill(root, options)`, `checkSkillFrontmatter(text)`, `formatChecklist(result)`. Tests: `tests/skill-structure.test.mjs`.

## build-docs.mjs

**Purpose (Gate A, no drift).** Regenerates the derived documents so they never drift from their sources:

- `references/capability-registry.md` from `references/capability-registry.json`
- the tables in `references/app-baseline.md`, between its two `BASELINE` markers, from `routing/app-baseline.json` (the text around them is written by hand)
- `MASTER_INSTRUCTIONS.md` from three sources: the SKILL.md body, the `## Decision rules` section of every module, and the `## Steps` section of every workflow

Headings inside fenced code blocks are ignored when the script extracts sections. Relative links are rewritten to resolve from the skill root. When it writes, it overwrites the generated files. That is its job: those files are never edited by hand.

```text
node scripts/build-docs.mjs [--root <skill-dir>] [--only registry|baseline|master] [--check]
```

| Flag | Meaning |
|---|---|
| `--root <dir>` | Skill directory (default: the parent of `scripts/`). |
| `--only <name>` | Generate only `registry`, `baseline` or `master`. |
| `--check` | Write nothing. Exit 1 if a generated file is missing or stale. |

Exit codes: `0` written, or up to date with `--check` · `1` stale or missing with `--check`, or a source error · `2` bad arguments.

```sh
node scripts/build-docs.mjs          # after editing capability-registry.json or any Decision rules / Steps
node scripts/build-docs.mjs --check  # in CI or before release
```

Exports: `extractSection(markdown, heading)`, `renderRegistry(root)`, `renderBaseline(root)`, `renderMaster(root)`. Tests: `tests/build-docs.test.mjs`.

## asset-validation.mjs

**Purpose (Gate G, asset integrity).** Validates an asset manifest against `schemas/asset-manifest.schema.json`, then checks every asset:

| Check | What is verified |
|---|---|
| Path | Confined to `--root`. `../` traversal, URLs, outside absolute paths and symlink escapes are rejected. |
| Exists | The file is present. |
| Format | Magic-byte sniff (png, jpeg, gif, webp, avif, svg, mp4/mov/m4a, webm, ogg, mp3, wav, glb, fonts) matches the declared format. |
| Dimensions | Read from the png/jpeg/gif/webp/avif/svg header. |
| Aspect ratio | Within 1% of the declared ratio. |
| Duration | WAV from its header. Other audio and video use ffprobe when installed, otherwise `not-tested`. |
| Byte budget | Manifest `budgets` or the defaults: image 500 KiB, hero/background image 800 KiB, video 6 MiB, audio 1.5 MiB, GLB 5 MiB. |
| Licence | Required. `unknown`-style placeholders fail. |
| Fallback | Required for critical assets. |
| Secrets | None in prompts, generator params or `promptRef` files. |

```text
node scripts/asset-validation.mjs --manifest <file> [--root <dir>] [--summary] [--out <file> [--force]] [--skip-ffprobe]
```

| Flag | Meaning |
|---|---|
| `--manifest <file>` | Asset manifest JSON (required). |
| `--root <dir>` | Project root that asset paths are relative to (default: current directory). |
| `--summary` | Print a text summary instead of the JSON report. |
| `--out <file>` | Write the JSON report here and print the summary. `--force` allows replacing it. |
| `--skip-ffprobe` | Do not run ffprobe. Non-WAV durations become `not-tested`. |

Exit codes: `0` PASS · `1` FAIL (any critical failure, including schema errors) · `2` INCOMPLETE (no failures, but some checks are not-tested) · `3` manifest unreadable or not JSON · `64` usage error.

```sh
node scripts/asset-validation.mjs --manifest public/asset-manifest.json --root . --summary
```

Optional external tool: `ffprobe`. Exports: `validateManifest(manifest, root, options)`, `resolveAssetPath`, `sniffFormat`, `getDimensions`, `wavInfo`, `budgetFor`, `DEFAULT_BUDGETS`. Tests: `tests/asset-validation.test.mjs`.

## build-tokens.mjs

**Purpose (feeds Gates C and D).** Turns a design preset (`presets/*.json`, see `presets/README.md`) into two files:

- `tokens.css`: `:root` custom properties, light colours on `:root` and `[data-theme="light"]`, dark colours on `[data-theme="dark"]` and under `prefers-color-scheme: dark`, and durations collapsed under `prefers-reduced-motion`
- `theme.tailwind.css`: a Tailwind v4 `@theme` block

Every `contrastPairs` entry is measured with the WCAG 2.x formula. If any pair falls below its declared minimum, nothing is written.

```text
node scripts/build-tokens.mjs --preset <file|name> [--out <dir> [--force] | --check] [--json]
```

| Flag | Meaning |
|---|---|
| `--preset <file\|name>` | Preset JSON path, or a bundled preset name (`presets/<name>.json`). |
| `--out <dir>` | Write both stylesheets here. Files are replaced only if build-tokens generated them. `--force` overrides this. |
| `--check` | Validate and measure contrast only. Write nothing. |
| `--json` | Print a JSON summary. |

Without `--out` or `--check`, both stylesheets print to stdout and the summary goes to stderr.

Exit codes: `0` valid and every contrast pair passes · `1` a contrast pair fails or cannot be measured · `3` invalid preset · `64` usage error or refusing to overwrite.

```sh
node scripts/build-tokens.mjs --preset precision-saas --out src/styles
```

Tests: `tests/tokens.test.mjs`.

## visual-check.mjs

**Purpose (feeds Gates B, C, D, F).** Opens a page in headless Chromium through Playwright at each viewport and records:

- a full-page screenshot
- horizontal overflow, and elements wider than the viewport
- console errors and uncaught exceptions
- failed requests and broken images
- the reduced-motion state
- optional axe-core results

Playwright resolves from the project first, then from the global npm root (`npm root -g`). axe-core resolves the same way.

```text
node scripts/visual-check.mjs --url <url|file> [--viewports 375x812,768x1024,1280x800,1920x1080] [--out <dir>] [--reduced-motion] [--axe] [--project <dir>] [--timeout <ms>] [--wait <ms>]
```

| Flag | Meaning |
|---|---|
| `--url <url\|file>` | An `http(s)://` URL, a `file://` URL, or a local HTML file or folder with `index.html`. |
| `--viewports <list>` | Comma-separated `WIDTHxHEIGHT` list. |
| `--out <dir>` | Folder for `<WxH>.png` and `summary.json`. Files with those names are replaced. Default: a new temp folder. |
| `--reduced-motion` | Emulate `prefers-reduced-motion: reduce`. |
| `--axe` | Run axe-core if it resolves. Otherwise axe is reported as NOT_TESTED. |
| `--project <dir>` | Where to resolve playwright and axe-core from first. |
| `--timeout <ms>` / `--wait <ms>` | Navigation timeout (30000 ms) and extra settle time (500 ms). |

Exit codes: `0` no critical issue · `1` critical issue (load failure or HTTP ≥ 400, horizontal scroll, broken images, console errors, failed document/CSS/JS requests, serious or critical axe violations) · `2` the check itself failed · `4` BLOCKED: Playwright not resolvable or no Chromium could launch · `64` usage error.

```sh
node scripts/visual-check.mjs --url http://localhost:3000 --reduced-motion --axe --out .uiux/visual
```

External tool: Playwright with a Chromium download (see environment-audit). Tests: `tests/visual-check.test.mjs` (it skips with a reason when Playwright does not resolve).

## quality-report.mjs

**Purpose (all gates, A-H).** Validates a quality report against `schemas/quality-report.schema.json` and enforces the honesty rules:

- PASS needs at least one evidence item `{check, tool, result}`
- every non-PASS status needs a `reason`
- a gate with an open critical finding counts as FAIL
- the overall result is recomputed, never trusted: FAIL if any gate fails, INCOMPLETE if a required gate is BLOCKED or NOT_TESTED, otherwise PASS

`--init` prints a template in which every gate is NOT_TESTED with a reason.

```text
node scripts/quality-report.mjs --report <file> [--json]
node scripts/quality-report.mjs --init [--project <name>] [--scope <text>] [--out <file> [--force]]
```

| Flag | Meaning |
|---|---|
| `--report <file>` | Report JSON to evaluate. |
| `--json` | Print the evaluation as JSON. |
| `--init` | Create a template report. |
| `--project <name>` / `--scope <text>` | Metadata for `--init`. |
| `--out <file>` / `--force` | Write the `--init` template to a file, and allow replacing it. |

Exit codes: `0` PASS (or `--init` succeeded) · `1` FAIL · `2` INCOMPLETE · `3` invalid report (unreadable, bad JSON, schema or honesty violation) · `64` usage error.

```sh
node scripts/quality-report.mjs --init --project my-app --out quality-report.json
node scripts/quality-report.mjs --report quality-report.json
```

Exports: `evaluateReport`, `createTemplate`, `GATES`, `STATUSES`. Tests: `tests/quality-gates.test.mjs`.

## video-check.mjs

**Purpose (feeds Gates B, C and G for films).** Read-only checks for a demo or marketing film of one minute or more, in three modes that can be combined. It never runs Chrome or the HyperFrames CLI (`npx hyperframes check` is the runtime gate), writes nothing and makes no network calls.

| Mode | What is checked |
|---|---|
| `--spec <file>` | The plan against `schemas/video-spec.schema.json`, then: runtime at least the floor (default 60 s); scenes contiguous (a gap is an error, so is an overlap over 1 s); the first scene is a hook; demo, launch, promo and teaser films have a `cta` scene and text; narration needs captions; reading load (warning above 17 characters per second, error above 25); pacing (a beat over 8 s needs a visible change every 6 s); numbers and superlatives need `claims[]` with evidence; music for films over 15 s; odd canvas sides; generated media needs a recorded approval |
| `--project <dir>` | A HyperFrames project, statically: root `data-duration` against the floor; every scene host mounted, inside the root, with host id = scene root id = `window.__timelines` key; scene files exist and use `<template>`; gaps and a blank tail; forbidden patterns with file and line (`Date.now`, `Math.random`, `repeat: -1`, timers, fetch, `play()` or `pause()`); leading-slash asset paths; `crossorigin` on media |
| `--render <file>` | The finished file: non-empty and not truncated; duration read from the MP4 or MOV `mvhd` header (no ffprobe needed); at least the floor; within the tolerance of the planned length; `faststart` reported. Other formats need ffprobe, otherwise the length is NOT_TESTED (exit 2) |

With more than one mode it also cross-checks plan, composition and render against each other.

```text
node scripts/video-check.mjs --spec <file> [--project <dir> [--entry <file>]] [--render <file>] [--expect-seconds <n>] [--tolerance <s>] [--min-seconds <n>] [--ffprobe] [--json]
```

| Flag | Meaning |
|---|---|
| `--spec <file>` | Film plan (`templates/video-spec.json` shape). |
| `--project <dir>` / `--entry <file>` | HyperFrames project folder and its root composition (default `index.html`). |
| `--render <file>` | Rendered file to measure. |
| `--expect-seconds <n>` | Planned length for `--render` (default: the project's root duration, else the plan's total). |
| `--tolerance <s>` | Allowed difference between planned and measured length (default 0.5). |
| `--min-seconds <n>` | Floor for every duration found (default: the plan's `minDurationSeconds`, else 60). |
| `--ffprobe` | Also ask ffprobe for the duration, as a cross-check. |
| `--json` | Print the full result as JSON. |

Exit codes: `0` pass (warnings allowed) · `1` fail · `2` incomplete (a length could not be measured) · `3` unreadable or invalid input · `64` usage error.

```sh
node scripts/video-check.mjs --spec video-spec.json --project video --render video/renders/final.mp4
```

Optional external tool: `ffprobe` (only for non-MP4 files or `--ffprobe`). Exports: `checkSpec`, `scanProject`, `probeRender`, `mp4Info`, `runChecks`, `formatReport`, `DEFAULTS`, `EXIT`. Tests: `tests/video-check.test.mjs`.

## baseline-check.mjs

Read-only, zero-dependency heuristic scan of a site or app for the production defects that generated code most often ships. It feeds Gate H and rows 11 and 12 of the readiness checklist in [production-readiness](../references/production-readiness.md). It never prints secret values, makes no network call and writes nothing. A pass is not a security audit.

```bash
node scripts/baseline-check.mjs --project <dir> [--tier 0-3] [--built <build-dir>] [--strict] [--json] [--max-findings <n>]
```

| Option | Meaning |
|---|---|
| `--project` | Project root (default: current directory) |
| `--tier` | Risk tier 0-3 (default 1); operational checks (health endpoint, CI, containers) apply from tier 2 |
| `--built` | A production build output: scans for secrets, source maps, `.env` and `.git` |
| `--strict` | Treat warnings as failures |
| `--json` | Machine-readable report (`tool`, `root`, `tier`, `summary`, `checks[]`, `limitations`) |

Checks: environment files ignored and not tracked, secret-like strings (patterns only), secret-named public variables, service-role keys in browser-reachable code, lockfile and install scripts, security headers in the repository, dangerous HTML and code sinks, production source maps, `target="_blank"` links, debug leftovers, privacy page and trackers behind consent, wildcard CORS with credentials, string-built SQL and shell commands, request-controlled redirects, endpoint rate limits, schema validation and authentication, row-level security and open Firebase rules, health endpoint and graceful shutdown, CI hardening, Dockerfile hygiene.

Exit codes: 0 no failures, 1 failures (or warnings with `--strict`), 64 usage error. Limits: it reads source text only, does not read git history, cannot verify that package names exist and examines the root `package.json` only.

## design-read.mjs

Reads the design of a project (`--project <dir>`), one HTML file (`--html <file>`) or a public page (`--url <url>`). The URL reader honours robots.txt (exit 3 when disallowed; there is no override), fetches one page and up to eight same-origin stylesheets, sends no cookies and executes no page script. `--browser` adds a Chromium pass through Playwright (resolved like `visual-check`) that measures computed colours, fonts, resources and section geometry and saves screenshots at 1280 and 375 px (`--screenshots <dir>`); when Playwright is missing the source read still runs and the read says the measured pass did not. `--out <dir>` writes `design-read.json` and `design-read.md`; `--save` stores the read in the learning store; `compare a.json b.json` prints shared fonts, near-identical colours, section overlap and motion libraries. Exit codes: 0 ok, 2 error, 3 blocked by robots.txt, 64 usage. Schema id `arkononion/design-read@1`.

## template-library.mjs

Search, inspect, copy, verify and refresh `templates/library` (235 free components under MIT, pinned to commit SHAs, hashed and risk-scanned) and the user's learned templates. `list`, `search <words> [--learned]`, `show <id> [--code]`, `use <id...> --to <dir> [--notices <file>] [--apply]` (dry run by default; works for learned ids), `verify` (offline: hashes, licences, risk scan, index), `vet <path>` (risk scan for any file or folder), `sync [--only <source>] [--apply]` (network; refuses a source whose licence is missing or not plain MIT), `sources`, and `promote --project <dir> --name <site> [--design-read <json>] [--apply]`, which copies the site into the user's store and harvests every component file and HTML landmark block into the learned index, skipping files with secrets or high-risk code. Exit codes: 0 ok, 1 problems, 64 usage, 69 network.

## learn.mjs

The learning loop. `recall --task <text> [--stack <list>]` prints promoted rules, active preferences, open mistakes and recent builds; `log-mistake`, `log-preference`, `log-build`, `resolve <id>`, `ingest <report.json>` (visual-check, baseline-check, quality-report or a findings array), `promote-rules`, `stats`, `where`, `forget <id>` and `forget --all --yes`. The store is `~/.arkononion` unless `ARKONONION_HOME` is set; `--store project` uses `<project>/.arkononion`. Everything is redacted before it is written. Exit codes: 0 ok, 1 problems, 64 usage.

## agents.mjs

The agent roster. `list`, `plan --task <text> [--needs a,b]` (core agents plus the extras the request needs, laid out as waves with file ownership; exit 1 on an ownership conflict), `install [--to <dir>] [--user] [--force] [--only a,b] [--apply]` (project `.claude/agents` by default; dry run unless `--apply`; `--user` writes to `~/.claude/agents` and needs the user's approval) and `check` (front matter, tools, models, `routing/agent-map.json`, modules read). Exit codes: 0 ok, 1 problems, 64 usage.

## skill-intake.mjs

`scan <folder> [--json]` reads another skill, plugin or agent repository as data (nothing is run or installed) and reports its skills and agents, licence, hooks and install scripts, executable files, high-risk and instruction-like text, overlap with this package's modules and a verdict: `new-module`, `extend-existing`, `review-first` or `study-only`. Exit 1 for the last two.

## re-ledger.mjs

The evidence ledger for reverse engineering and competitor research: `init`, `ask`, `add --class observed|derived|inferred|unknown`, `resolve`, `show` and `check`. `check` fails when an observed or derived claim has no evidence, an inferred claim is marked high confidence, an unknown claim is not low confidence, or a question is marked answered without an observed or derived claim behind it. Default file `research/reverse-engineering/ledger.json`. Exit codes: 0 ok, 1 check failed, 64 usage.

## lib/schema.mjs (library)

A zero-dependency subset of JSON Schema. Supported keywords:

- `type`, including arrays of types
- `properties`, `required`, `additionalProperties`, `items`
- `enum`, `const`, `pattern`
- `minLength`/`maxLength`, `minimum`/`maximum`, `minItems`/`maxItems`, `uniqueItems`
- `anyOf`, `oneOf`, local `$ref` (`#/$defs/...`)
- basic `format`: date, date-time, uri

API: `validate(schema, data) → {valid, errors[]}`, `formatErrors(errors) → string[]` (`"path: message"`), `deepEqual`, `checkFormat`. Not a CLI. Tests: `tests/schema.test.mjs`.

## lib/fsutil.mjs (library)

Shared helpers:

- `PACKAGE_ROOT`, `isMainModule(import.meta.url)` (symlink- and junction-aware)
- file access: `readText`, `readJson`, `exists`, `statOrNull`, `walk`, `writeFileSafe` (refuses to overwrite without `force`)
- paths: `toPosix`, `relPosix`, `isInside`
- Markdown: `parseFrontmatter` (quoted, plain and folded `>-` scalars), `extractLinks` (relative links only; ignores `http(s):`, `mailto:` and `#anchors`), `headingSlugs`
- secrets: `SECRET_PATTERNS`, `scanSecrets(text)` (previews are redacted)

Not a CLI. It is covered indirectly by the validate-skill, asset-validation and schema tests.
