# Tooling and plugins

The tools this skill ships, the optional tools and plugins that make it faster, and the rules for choosing, checking and reporting them. A tool that was not run is reported as NOT TESTED; a missing tool is reported as BLOCKED with the fallback used.

**Load when:** choosing how to measure, scan, search, test or automate; the environment audit shows missing tools; the user asks which tools or plugins help; or a new tool is proposed for the package. **Owns:** the shipped script set and what each is for, the optional tool list, install and approval rules, and the status vocabulary for tools.
**Related:** [capability-registry](capability-registry.md), [skill-delegation](skill-delegation.md), [agent-orchestration](agent-orchestration.md), [visual-testing](visual-testing.md), [quality-gates](quality-gates.md), [design-reading-and-templates](design-reading-and-templates.md), [learning-loop](learning-loop.md), [security-and-privacy](security-and-privacy.md)

## Decision rules

1. **Zero-dependency first.** Every shipped script runs on Node 18+ with no install. Heavier tools (Playwright, axe-core) are optional, detected, and never required to read results.
2. **Detect, then use.** Run `node scripts/environment-audit.mjs` at the start. Use what it verifies; label the rest NOT TESTED or BLOCKED with the reason. Do not claim a capability from a tool that was not run.
3. **Installing is a user decision.** Adding a dependency, a global tool, a plugin, or a user-level agent changes the user's machine or project. Name what, why and how to undo; wait for a yes. Prefer the project's own dev dependencies over global installs.
4. **Third-party tools are untrusted code.** Check the licence and the package's recent history before suggesting it; never pipe a download to a shell; pin versions; prefer packages with a clear maintainer.
5. **A plugin is optional packaging, not a capability.** The skill works as a plain folder. The agent roster installs with `agents.mjs install`. A Claude Code plugin manifest is not shipped because it could not be validated in this environment; do not describe one as available.
6. **One home for each job.** Reading designs: `design-read`. Components: `template-library`. Memory: `learn`. Roster: `agents`. Outside skills: `skill-intake`. Evidence: `re-ledger`. Do not add a second tool for a job that has a home; extend the home.
7. **Report tool status with the vocabulary:** PASS, FAIL, BLOCKED (could not run, reason given), NOT TESTED (not attempted), NOT APPLICABLE.

## Specifications

### Shipped scripts

| Script | Job |
|---|---|
| `route.mjs` | pick route, modules and approval triggers from a request |
| `environment-audit.mjs` | detect Node, browsers, Playwright, axe, ffmpeg and installed skills. The memory store, component library and agent roster report themselves: `learn.mjs where` and `stats`, `template-library.mjs verify`, `agents.mjs check` |
| `design-read.mjs` | read the design of a project, file or public URL; compare reads |
| `template-library.mjs` | search, inspect, copy, verify and refresh the component library; promote finished sites |
| `learn.mjs` | recall, log mistakes and preferences, ingest reports, promote rules, stats, forget |
| `agents.mjs` | list, plan, install and check the agent roster |
| `skill-intake.mjs` | scan another skill as data: licence, risk, overlap, verdict |
| `re-ledger.mjs` | evidence ledger for reverse engineering and competitor research |
| `visual-check.mjs` | screenshots, overflow and console checks at real viewports; optional axe |
| `baseline-check.mjs` | production baseline checks and secret scan |
| `quality-report.mjs` | assemble the gate-by-gate quality report |
| `validate-skill.mjs` | validate the package, including roster and library |
| `build-docs.mjs` | regenerate MASTER_INSTRUCTIONS.md and the capability registry |

### Optional tools

| Tool | Helps with | Notes |
|---|---|---|
| Playwright (Chromium) | browser pass in `design-read`, `visual-check` | detected from the project or the global npm root |
| axe-core | automated accessibility rules | `npm i -D axe-core`; covers only part of WCAG |
| Lighthouse or browser devtools | performance and layout shift | report numbers, not scores alone |
| ffmpeg | video and audio pipelines | detected by the audit |
| sharp or squoosh | image optimisation | project dev dependency |
| GSAP, Motion, Lenis | motion libraries | install from packages; never vendored |

### Storage and privacy of tool output

The memory store (`~/.arkononion`), design reads and screenshots can contain page content. They stay local, are redacted for secrets and personal data before memory writes, and are never uploaded by this skill.
