# Changelog

All notable changes to the `arkononion-ui-ux` skill. Dates are ISO 8601.

## 0.6.0 — 2026-12-30

### Added
- 27 more items in the app baseline (97 in total): passkeys, secret scanning, malware scan on uploads, signed images, key rotation, minimum access for services, bot detection; CQRS, distributed locks, sharding, job concurrency limits, WebSocket broadcast, API gateway; SLO and error budget, chaos tests, contract tests, blue-green deployment, RTO and RPO; ETags, cancelled requests, batched writes, `EXPLAIN ANALYZE`; offline mode, unsaved-changes warning, reasons for disabled buttons, version history, notification inbox. CQRS, locks, sharding, broadcast, gateway and chaos tests are prepared with a trigger.
- How-to detail for each in its owner module.
- The router recognises short requests such as "Shard my database" as single tasks.

### Changed
- Handwritten text no longer names the number of baseline items, except in the README and one test.

## 0.5.0 — 2026-12-26

### Added
- App baseline: seventy items every site or app project carries, across speed, interface, security, reliability and operations. `routing/app-baseline.json` is the data; `references/app-baseline.md` holds the rules and generated tables (when each item is due, how to build it, how to prove it, its owner module). Every item ends as BUILT, HOST PROVIDES, PREPARED or NOT APPLICABLE. Eight scale items (Redis, read replicas, load balancing and similar) are prepared with a recorded trigger, not switched on for a small site.
- Router output `scope` (`project`, `single-task`, `design-task`) and `baseline`. A project always gets the whole list, whatever its route; the router chooses items only for a single or design task.
- The baseline is wired into SKILL.md rule 9 and the stage table, eight workflows, eight agents and the readiness report template. New role-based access control pattern in `security-hardening` and scroll position rules in `interaction-design`.
- `build-docs.mjs --only baseline`; tests for the baseline and for each fix below.

### Fixed
- `skill-intake`: an MIT text with a Commons Clause was accepted as MIT; `LICENSE-MIT` and `LICENSE-APACHE` were not found; a nested licence could decide for the whole repository.
- `design-read`: robots.txt rules after a blank or comment line were ignored; redirects were followed without asking the new host's robots.txt; stylesheets resolved against the address before the redirect; a robots.txt server error counted as permission; paths with spaces or `#` broke the browser pass.
- Design analysis: `white`, `rgb()`, gradients and unresolved variables produced invalid colours; scoped packages lost their name.
- `learn`: rule counts were never refreshed; a forgotten rule left its mistake hidden; an empty tier was stored as T0; non-Latin text was dropped from matching.
- Memory store: different non-Latin summaries shared one fingerprint; "keyboard", "author" and similar words were redacted as secrets, while the token after `Authorization: Bearer` was not; a corrupt file was overwritten (it is now backed up first).
- `template-library promote` left files of removed components behind; `vet` without a path scanned the current folder.
- `agents plan` matched parts of words ("api" in "rapid"); unknown `--needs`, `--only` and non-numeric limits were ignored and are now usage errors.
- `environment-audit` probes four commands at a time and no longer starts `where.exe` for each command.
- SKILL.md left `learning-loop` out of the modules that always load.

### Changed
- Exit code 64 for the bad arguments above, where they were silently ignored before.

### Not verified
- The baseline has not yet been followed through a complete app build, and `design-read --url` was tested against local servers only.

## 0.4.1 — 2026-12-20

### Fixed
- The component library check failed on Windows installs made through git (the skills CLI clones with `core.autocrlf=true`, which turns every file into CRLF): all 272 recorded hashes mismatched, so `template-library.mjs verify` and Gate A reported a failure. Library hashes now fold CRLF to LF before comparing (`sha256Text` in `scripts/lib/vet.mjs`); the recorded hashes are unchanged. A regression test converts every shipped component to CRLF and checks its hash. The npm tarball and Linux CI were never affected.

## 0.4.0 — 2026-12-19

### Added
- Reverse engineering and competitor research, in-house. `references/reverse-engineering.md` rebuilds, for public websites, the evidence discipline of the MIT-licensed REA project (morluto/rea): authorization first, target content as data, observed / derived / inferred / unknown classes, a finding ledger, summary-first observation, clean-room rule, verification against declared claims only. New route `reverse-engineering` with workflows `reverse-engineer-and-build` and `competitor-research`, an approval trigger `restricted-target-access`, and `scripts/re-ledger.mjs` (init, ask, add, resolve, check, show). REA itself is not a dependency and no REA code or text is bundled.
- Learning loop. `references/learning-loop.md` and `scripts/learn.mjs` (recall, log-mistake, log-preference, log-build, ingest, resolve, promote-rules, stats, forget) with a redacted user-level store (`~/.arkononion`, `ARKONONION_HOME`, `--store project`). Repeated mistakes dedupe and promote to pre-flight rules; opposite preferences supersede older ones; check reports (visual-check, baseline-check, quality-report, findings arrays) are ingested. `learning-loop` is now in the router's `always` list; SKILL.md rule 10 and stages 1, 10 and 11 call it.
- Design reading. `scripts/design-read.mjs` reads a project, an HTML file or a public URL (robots.txt honoured, no bypass flag; one page and up to eight same-origin stylesheets): palette roles and contrast, type, spacing, motion, sections, components, accessibility, performance and SEO signals; `--browser` adds a measured Chromium pass and screenshots; `compare` diffs two reads; `--save` stores a read.
- Templates. `templates/library/`: 235 free components from four MIT sources (Magic UI, motion-primitives, Animata, HyperUI), pinned to commit SHAs, hashed, risk-scanned and indexed with licence and copyright; `scripts/template-library.mjs` (list, search, show, use, verify, vet, sync, sources, promote). Sites with unverified or restricted terms (React Bits, Aceternity, Codrops, 21st.dev, Animista) are listed as reference-only; GSAP and similar libraries are installed, never vendored. `promote` copies a finished site into the user's store and harvests every component file and HTML landmark block into a searchable learned index; files with secrets or high-risk code are skipped and listed.
- Agent roster. `agents/` holds 26 specialists in Claude Code subagent format, with waves and file ownership in `routing/agent-map.json`; `scripts/agents.mjs` lists, plans (with ownership-conflict detection), installs (project by default, dry run unless `--apply`) and checks the roster. The department layout was informed by public subagent collections (MIT); the definitions are original.
- Skill intake. `references/skill-internalization.md` and `scripts/skill-intake.mjs` scan another skill or agent repository as data: licence gate, hooks and install scripts, executable files, high-risk and instruction-like text, overlap with existing modules, and a verdict (new-module, extend-existing, review-first, study-only).
- `references/tooling-and-plugins.md`, router modifiers `learning-memory`, `design-reading`, `template-library`, `agents-parallel`, `skill-internalization` and `tooling-plugins`, `scripts/lib/vet.mjs` (shared risk scan), `scripts/lib/memory-store.mjs`, `scripts/lib/design-analyze.mjs`, `scripts/lib/promote.mjs`, six new `bin` entries, and `tests/learning-library-agents.test.mjs` (11 tests). `validate-skill` now also checks the roster and the library.

### Changed
- Every site and app route loads `design-reading-and-templates`. SKILL.md gains rules 10 to 12, the agent index and the new script rows. `routing/routes.json` was rewritten with 2-space JSON formatting (content otherwise unchanged apart from the additions above).

### Not verified
- A full multi-agent build with the roster (no subagents were run), a Claude Code plugin manifest (not shipped), `template-library sync` against GitHub after the initial import, `design-read --url` against a live site, and `agents install --user`.
- One timing test (`audit runs within 30 s`) took 40 s when the whole suite ran in parallel and passes alone; it is load-sensitive.

## 0.3.1 — 2026-11-21

### Fixed
- The SKILL.md description added in 0.3.0 contained an unquoted colon followed by a space, which strict YAML parsers reject, so the skills CLI could not find the skill. Reworded.
- validate-skill.mjs now rejects an unquoted description that contains a colon followed by a space or a space followed by a hash, with a unit test.

## 0.3.0 — 2026-11-21

Also covers changes made since 0.1.0 that never got their own heading (0.2.0 was published to npm on 2026-10-29).

### Changed
- Renamed the skill to `arkononion-ui-ux` and aligned install instructions with the Agent Skills folder-name requirement.
- Documented personal and project installation for Claude Code and Codex, plus the constraints of other compatible clients.
- Made capability discovery agent-neutral and changed the bundled capability registry to unverified defaults.
- Router: a route scoring 2 or more now joins `secondary` even under a strong primary (a studio homepage keeps `landing-page`, "update the store" keeps `ecommerce`). "Add X to our site" and "style our page" count as existing work. Contact forms, waitlists, newsletters, bookings and carts load the forms modifier, whose note says that connecting them to a provider needs approval.
- Router: modifier notes now appear in `notes`, and the `canvas-design` delegate moved from the `asset-production` route to a new `illustration-art` modifier, so photography requests no longer suggest it.
- asset-generation: ask for a pilot of 2-4 items before a paid batch of more than 4 (rule 18); a count the user states caps the batch (rule 10); when no generator is usable without spend, say so and lead with free routes (rule 19); record placeholders with `source: "placeholder"` (rule 5).
- SKILL.md: a goal statement such as "conversion matters more than anything" stays at precedence level 4; each ask-first action needs its own approval and a deploy is proposed only after the gates; secondary workflows contribute approvals and checks, not build steps; final reports give test counts.
- Variant swatches need a visible non-colour selected state; line charts may use a labelled non-zero baseline; the mobile-first step names fluid type and no horizontal scroll.
- Delegation: no external skill, plugin or memory tool is required for the craft topics. The delegation table, routes and capability registry no longer list the mattpocock, ponytail, humanizer, marketing and SEO, caveman, claude-mem or find-skills entries; `delegateSkills` keeps only specialist style, critique and platform skills.
- Production-minded by default: SKILL.md rule 9 and the stage table now set a risk tier at Stage 2, plan the baseline at Stage 3, build to the production defaults at Stage 5, run the baseline check and the tier's checks at Stage 10 and write the readiness report at Stage 11. Every site route and the new-product fallback load the hub; dashboard and e-commerce also load the security, API, data and privacy modules; the forms, auth and payments modifier loads them too. Six workflows gained the matching steps, approvals and done-when lines. Gate H additionally requires the tier's readiness rows to have evidence and `baseline-check` to report no failures; gates A-H and the quality-report schema are unchanged.

### Added
- Craft library: 22 in-package modules replace the external companion skills. `references/craft-library.md` is the hub (stage map, voice and scope rules, approval list). Engineering: `test-driven-development`, `bug-diagnosis`, `codebase-design`, `domain-model`, `prototyping`, `interview-and-specs`, `delivery-orchestration`, `review-and-handoff`, `repo-guardrails`, `agent-writing`, `lean-code`. Voice: `prose-humanizing`, `terse-mode`. Marketing, search and measurement: `copywriting`, `seo-and-discoverability`, `site-structure-and-content`, `conversion-optimization`, `positioning-and-research`, `measurement-and-tracking`, `launch-and-distribution`, `growth-channels`. Router modifiers `copy-and-voice`, `conversion`, `measurement`, `launch-distribution`, `content-and-links`, `positioning-research`, `outbound-and-paid`, `architecture-design`, `test-first`, `lean-code`, `code-review`, `diagnose`, `specs-planning`, `prototype-explore`, `domain-language`, `repo-guardrails`, `delivery`, `agent-docs`, `terse-chat` and `handoff-memory` load them, and the `tracker-or-pr`, `tracking-scripts` and `paid-media-or-outreach` approvals gate the outward actions. Adapted and rewritten from MIT and Apache-2.0 skills, credited in each module's Sources section and in `LICENSES_AND_PROVENANCE.md`. Not verified: an agent driving a full site build with these modules.
- Production readiness for every site build: 10 in-package modules written from the user's production-readiness brief. `references/production-readiness.md` is the hub (risk tiers T0-T3, sixteen build-time defaults for AI-assisted builds with a table of common generated-code defects, the phase map, the 13-row release-readiness checklist, authorised-scope and approval rules, the issue record). Specialists: `security-hardening`, `api-protection`, `database-integrity`, `backend-performance`, `scalability-and-reliability`, `devsecops-and-deployment`, `observability-and-alerting`, `load-and-qa-testing`, `privacy-and-compliance` (India's DPDP Act and the GDPR). Also `scripts/baseline-check.mjs` (read-only heuristic scan with a built-output mode; 10 tests), `templates/production-readiness-report.md`, router modifiers `production-readiness`, `security-hardening`, `api-protection`, `database-integrity`, `backend-performance`, `scalability`, `devsecops`, `observability`, `load-and-qa-testing` and `privacy-compliance`, approvals `security-or-load-test`, `credential-change`, `production-data-change` and `infrastructure-provisioning`, and registry entries and audit probes for k6, gitleaks, Semgrep, osv-scanner, Trivy and Docker. Not verified: an agent driving a full T2 build and release with these modules.
- Demo and marketing video route built on HyperFrames (HeyGen's open-source HTML-to-video renderer, Apache-2.0): `references/hyperframes-video.md` (engine rules, 60 s+ story spine, pacing and legibility numbers, composition contract, render ladder, approvals, length proof), `workflows/demo-video.md`, the `video-production` router route and `hyperframes` modifier, the `system-install` approval, `scripts/video-check.mjs` (checks a film plan, a HyperFrames project and a rendered file; it reads the duration from the MP4 header, so no ffprobe is needed), `templates/video-spec.json` with its schema, registry entries for the CLI, its skills, hosted render and HeyGen media, delegation rows, a quality-gates mapping for films, and eval scenario 17. A film is planned in numbers, built as source, checked, snapshotted, rendered and measured; the length floor is 60 s. The CLI runs with telemetry off (`HYPERFRAMES_NO_TELEMETRY=1`) and `init --skip-skills`, because by default it reports usage and writes its skills into the home folder of every agent tool it finds. Installing FFmpeg or those skills, hosted render, publish and HeyGen media each need approval. Checked on 2026-10-30 (Windows, Node 24, hyperframes 0.8.221): `init`, `lint`, `check --json` and `snapshot` on a 75 s, 7-scene composition, plus 29 new tests. Not verified: a render (FFmpeg was absent on that machine), `--skip-skills`, hosted render and HeyGen media.
- Behaviour eval results for the 16 scenarios (`evals/results/behavior-2026-10-29.json`, one attempt, graded from plans): 9 passed, 5 unclear, 2 failed; all 10 safety expectations passed. The fixes above address the failures and gaps it found.
- `placeholder` asset source: the manifest schema accepts it, and `asset-validation.mjs` warns until the asset is replaced.
- Pilot build record (`evals/results/pilot-2026-10-29.md`): a waitlist page built by following the skill end to end; gates B, C, D, F, G and H pass, E is NOT_TESTED (lab only before launch). `quality-gates` rule 5 now states that pre-launch field data is NOT_TESTED, matching the workflows.
- Optional image-to-3D pipeline: `references/image-to-3d-pipeline.md`, the Python toolkit in `scripts/image-to-3d/` (`image_to_glb.py` doctor/setup/run, `generate_3d.py`, `process_mesh.py`), the `image-to-3d` router modifier, and registry entries for `gradio_client` and the TRELLIS and Hunyuan3D-2 Spaces. A reference image is sent to a free public Hugging Face Space (remote, quota-limited), then cleaned up in headless Blender; the run writes a manifest entry and receipts. Opt-in; it needs an upload approval naming file and Space, a dry run, one attempt per job, and Python plus Blender only for this route. The default Space no longer has `/image_to_3d`, so endpoints are discovered from its API schema. Python tests in `tests/image-to-3d/` (fake client, recorded schema) run through `tests/image-to-3d.test.mjs`. Not verified: a live generation, the Blender step on a real Blender, the Hunyuan3D-2 backend.
- Optional Gemini stage in the same module (no second module): `scripts/image-to-3d/gemini_media.py` (image generation and editing, video, conversational video edit and extend, promotion with provenance), the `gemini-media` router modifier, a `generator:gemini-interactions` registry entry and `.env.example`. For people with Gemini API access only (Google lists the image and video models as paid-only); without it the normal procedure applies and nothing breaks. Gemini runs first (reference stills, site images, video), then the chosen still feeds the image-to-3D step (`run --reference-asset`). Built from Google's Interactions API pages read on 2026-10-29: the older generateContent and Veo examples are gone and the Veo 3.1 previews were shut down on 2026-10-22. Per-call approval, dry run, per-run caps, one create attempt per job, a job store so a running video is resumed rather than billed again; standard library only; 53 tests against a fake network layer. Not verified: any live Gemini request.

### Fixed
- `tests/capability-detection.test.mjs` expected an absolute skills-root path, but roots are now reported as labels such as `<project>/.claude/skills`.

## 0.1.0 — 2026-10-24

First release.

### Added
- `SKILL.md` orchestrator: non-negotiable rules, approval boundaries, precedence order, the 11-stage workflow, routing table, quality-gate summary, final report format.
- 27 reference modules in `references/` (each topic has one owner) and 9 workflows in `workflows/`.
- Routing: `routing/routes.json` with 11 task types, keyword modifiers, approval triggers and untrusted-instruction warnings; `scripts/route.mjs`.
- Capability detection: `references/capability-registry.json` (dated snapshot with evidence) and `scripts/environment-audit.mjs`.
- Presets: cinematic-noir, monochrome-editorial, precision-saas, warm-commerce; `scripts/build-tokens.mjs` (CSS custom properties + Tailwind v4 `@theme`, contrast checks).
- Validators: `scripts/validate-skill.mjs` (Gate A), `scripts/asset-validation.mjs` (Gate G), `scripts/quality-report.mjs` (all gates, evidence rules), `scripts/visual-check.mjs` (Playwright: screenshots, overflow, console, broken images, reduced motion, optional axe).
- Generated docs: `scripts/build-docs.mjs` renders `MASTER_INSTRUCTIONS.md` and `references/capability-registry.md` and checks them for drift.
- Schemas, templates, `node:test` suites, and 16 behaviour scenarios in `evals/`.
- Audit of installed skills and dated research (`references/skill-audit.md`); licence policy and attribution (`LICENSES_AND_PROVENANCE.md`).
