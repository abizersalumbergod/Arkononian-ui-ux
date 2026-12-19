# Design reading and templates

How the skill reads the design of every site it builds, saves the result as a template, and reuses vetted free components and motion instead of rewriting them. Two stocks of templates exist: a shipped library of free, permissively licensed components, and learned templates promoted from the user's own finished sites.

**Load when:** a site or app is built, rebuilt or redesigned (design read and promotion at the end); a section or effect is needed that a library component might cover (search first); a reference or competitor page is studied; or the user asks for free components, motion or templates. **Owns:** the design read and its schema, the template library and its licence and risk rules, learned-template promotion, and the rule that every component is harvested.
**Related:** [reverse-engineering](reverse-engineering.md), [learning-loop](learning-loop.md), [craft-library](craft-library.md), [design-tokens](design-tokens.md), [motion-engineering](motion-engineering.md), [visual-testing](visual-testing.md), [frontend-architecture](frontend-architecture.md), [security-and-privacy](security-and-privacy.md)

## Decision rules

1. **Search before you write.** Before hand-building a section or effect, run `node scripts/template-library.mjs search --learned <words>`. Prefer a learned template (it already matches the user's taste) over a library component, and a library component over new code, unless the design direction rules it out. Say which was used.
2. **Library components are vetted, pinned and licensed.** The shipped library holds components from sources under MIT (see `templates/library/sources.json`): each pinned to a commit, hashed, scanned for risky code (eval, remote scripts, shell access, injected HTML), and indexed with its licence and copyright. `node scripts/template-library.mjs verify` must pass. Copying a component keeps its notice: use `--notices <file>` so the project records the source and licence.
3. **Reference-only sites are looked at, never copied.** Sites whose terms are unverified or restrictive (for example MIT with the Commons Clause, per-author or per-demo terms) are listed as reference-only. Study the idea, then build your own. Libraries that are free but not open source (such as GSAP) are installed from their package, never vendored.
4. **Refresh deliberately.** `template-library.mjs sync` re-downloads pinned files (network; dry run by default) and refuses a source whose licence is missing or not plain MIT. Updating a pin is a reviewed change; record the new commit.
5. **`use` is a dry run until `--apply`.** It lists what will be copied, the npm dependencies to install, the support files, and any imports the host project must provide. Components that import project modules (`@/...`) need those modules or an adaptation.
6. **Read the design of every site you build.** After verification run `node scripts/design-read.mjs --project <dir> --browser --screenshots <dir> --out reports --save --name <site>`. The read records palette roles with contrast, type families and scale, spacing and radii, motion libraries, durations and easings, sections in order, component kinds, accessibility and SEO signals. It describes; it does not copy. If the browser pass is blocked, keep the source read and say the measured pass did not run.
7. **Compare the read with the direction.** List where the built design drifted from `design/direction.md` (colours, type, spacing, motion). Drift that the user accepted becomes a preference ([learning-loop](learning-loop.md)); drift they did not becomes a mistake.
8. **Promote every finished site.** `node scripts/template-library.mjs promote --project <dir> --name <site> --design-read <json> --apply` copies the site source into the user's store and harvests every component file and every HTML landmark block (section, header, footer, nav, aside) into the learned index. Nothing is skipped silently: files with secrets or high-risk patterns are left out and listed.
9. **Learned templates are the user's own work,** stored under the user-level store and marked `user-owned`. They are searched with `--learned`, copied with `use`, and never sent anywhere.
10. **Public pages are read politely.** `design-read --url` honours robots.txt (no override), fetches one page and up to eight same-origin stylesheets, sends no cookies and executes no page scripts in the source pass. The browser pass renders the page as a visitor's browser would. Reading someone else's page produces a description for research ([reverse-engineering](reverse-engineering.md)); it never becomes a template of their code.
11. **Scanning the web for free components is research, not harvesting.** To find new sources: look for the licence file first, record the commit, run the scan, and add only sources whose licence is on the allow-list. Anything else goes to the reference-only list with the reason.

## Specifications

### Design read contents (schema `arkononion/design-read@1`)

stack (frameworks, styling, libraries); colors (palette with roles, text contrast, CSS variables, Tailwind colours, dark mode); typography (families with source, sizes, weights, scale ratio, base size); spacing (base unit, common values, radii, shadow use); layout (grid and flex use, breakpoints, containers, sections and order); motion (durations, easings, keyframes, libraries, scroll effects, reduced-motion support); components (count, items, kinds); content (headings); accessibility; performance; seo; fingerprint; limits (what the read could not see); summary. With `--browser`: measured text and background colours, fonts loaded, resource counts, library globals, section geometry, screenshots at 1280 and 375 px.

### Commands

| Need | Command |
|---|---|
| Find components | `template-library.mjs search --learned marquee logos` |
| Inspect one | `template-library.mjs show <id> --code` |
| Copy into a project | `template-library.mjs use <id> --to src/components/ui --notices NOTICES.md --apply` |
| Check the shipped library | `template-library.mjs verify` |
| Scan any folder for risk | `template-library.mjs vet <path>` |
| Read a built site | `design-read.mjs --project . --browser --out reports --save --name <site>` |
| Compare two reads | `design-read.mjs compare a.json b.json` |
| Promote a finished site | `template-library.mjs promote --project . --name <site> --design-read reports/design-read.json --apply` |

### Licence allow-list

MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, CC0-1.0, Unlicense. Every copied file keeps its copyright line; the licence text is stored next to each source.

### Shipped library

Four sources, 235 components at the time of writing (animated UI, text and background effects, marketing sections, cards, navigation, forms), plus an original `cn()` helper. Counts and pins are in `templates/library/index.json` and `sources.json`; `list` prints them.
