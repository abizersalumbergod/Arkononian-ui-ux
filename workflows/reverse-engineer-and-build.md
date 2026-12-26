# Reverse-engineer and build workflow

Study a public website, page or effect from evidence, write a clean-room specification, then build your own version with the specialist agents and the learning loop. Use it for "rebuild this", "make something like that", "how does X do this and can we build it", and for redesigns that start from a reference page.

**Load when:** route `reverse-engineering` is primary (reverse engineer, rebuild or replicate a page, clone a behaviour, build something like a reference site). **Owns:** the stage order from authorization to verified reconstruction; the method lives in reverse-engineering.
**Related:** [SKILL.md](../SKILL.md), [competitor-research](competitor-research.md), [landing-page](landing-page.md), [existing-project](existing-project.md), [design-system](design-system.md)

## When to use

- The user names a site, page, component or effect and wants an equivalent of their own.
- The user wants to know how something was built before deciding whether to build it.
- A redesign must start from what a reference does well. Many references: run [competitor-research](competitor-research.md) first.
- Not for copying a brand, copy, images or code. If the request is to duplicate someone else's work as is, say it will be rebuilt from behaviour only, with new content and visuals, and ask what the user wants kept.

## Inputs

- Target URL or description, and the user's reason (learn, replace, improve).
- Authorization: public pages only; the user's own site is stated as such. Any login, paid or protected area is out of scope.
- What must be reproduced (behaviours, structure) and what must differ (brand, copy, imagery).
- Router output and environment audit JSON.

## Steps

1. **Recall and authorize (stage 1).**
   - Run `node scripts/learn.mjs recall --task "<request>"`; apply returned rules and preferences.
   - Create the ledger: `node scripts/re-ledger.mjs init --target <url> --scope "<what is allowed>" --boundary "<what will not be examined>"`.
   - **Exit check:** scope written; recall output pasted at the top of the plan.
2. **Observe (stage 2).** Agent: reverse-engineer.
   - `node scripts/design-read.mjs --url <url> --browser --screenshots research/reverse-engineering/shots --out research/reverse-engineering/read --save --name <target>`. If robots.txt blocks it, stop and tell the user; do not work around it.
   - Open the page in the browser pane at 1280 and 375 px; note behaviours (scroll, hover, focus, resize, reduced motion). Record each finding with `re-ledger add` (observed, derived, inferred, unknown) and each question with `ask` / `resolve`.
   - **Exit check:** `re-ledger check` passes; unknowns are listed.
3. **Specify (stage 3).**
   - Write the build spec from the outline in [reverse-engineering](../references/reverse-engineering.md): sections, measured design facts, behaviours, content model, improvements, left-out items, declared claims. Own words; no pasted source.
   - The build is a new project, so the whole [app-baseline](../references/app-baseline.md) applies even where the target lacks it; add its due rows to the spec.
   - Decide which items to improve (accessibility, speed, clarity) and what the user's brand changes. Agree the spec with the user when unknowns affect scope.
   - **Exit check:** spec exists with at least one declared claim per section.
4. **Plan the company (stage 3).**
   - `node scripts/agents.mjs plan --task "<request>"`; fix ownership conflicts; brief each agent with the recall block and the spec. Search components: `template-library.mjs search --learned <words>` per section.
   - **Exit check:** waves, owners and shortlist written.
5. **Build (stages 4 to 8).** Agents: design-director, token-engineer, copywriter, then component-builder, motion-engineer (and others the plan chose) in parallel, then integrator. Builders read the spec, not the target's code. Follow the matching route workflow for the page type ([landing-page](landing-page.md), [dashboard](dashboard.md), [ecommerce](ecommerce.md)).
   - **Exit check:** the project builds from a clean install.
6. **Verify (stages 9 to 10).** Agents: visual-qa-tester, accessibility-auditor, performance-auditor, security-reviewer in parallel, then quality-gatekeeper. Compare the build with the spec's declared claims at 1280 and 375 px and report "matches N of M claims", listing what does not match.
   - **Exit check:** quality report filled; defects ingested with `learn.mjs ingest`.
7. **Learn and report (stage 11).**
   - `design-read.mjs --project . --browser --out reports --save --name <site>`; `template-library.mjs promote --project . --name <site> --design-read reports/design-read.json --apply`; `learn.mjs log-build`, `log-mistake`, `promote-rules`.
   - Final report: what was reproduced, what was changed on purpose, what was not reproduced and why, claims matched, what was not tested, where the memory store is.
   - **Exit check:** report states the evidence class of every non-trivial claim; nothing was copied from the target.

## Approval gates

Asking before: any request beyond public pages, any paid or authenticated step, adding dependencies, deploying or publishing, and installing agents into the user's own configuration.
