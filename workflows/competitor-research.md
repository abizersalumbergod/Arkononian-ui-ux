# Competitor research workflow

Compare a product against competitors or reference sites from public evidence and turn the comparison into decisions for design, copy and structure. Output is a matrix and a few evidence-backed recommendations, not a pile of screenshots.

**Load when:** route `reverse-engineering` is active in competitor mode (competitor research, benchmark, market comparison, "what are others doing", alternatives pages, positioning against rivals). **Owns:** the stage order from competitor list to recommendations; evidence rules live in reverse-engineering and positioning-and-research.
**Related:** [SKILL.md](../SKILL.md), [reverse-engineer-and-build](reverse-engineer-and-build.md), [landing-page](landing-page.md), [new-product](new-product.md)

## When to use

- Before positioning, a redesign, a pricing page or an alternatives page.
- To decide which patterns are table stakes and which are open ground.
- Not for estimating a competitor's revenue, traffic or internal tools: those cannot be observed from public pages.

## Inputs

- The user's product, audience and goal for the comparison.
- Three to six competitors or reference sites (ask if fewer than three; suggest candidates from public search and let the user choose).
- Public pages only; robots.txt honoured.

## Steps

1. **Frame (stage 1).** Recall (`learn.mjs recall`); write the question the research must answer ("how do rivals present pricing?", "what do they lead with?"). Create a ledger per competitor group: `re-ledger.mjs init --target "<group>" --scope "public pages only" --boundary "<what is not examined>"`.
   - **Exit check:** question and competitor list written.
2. **Read each competitor (stage 2).** Agent: competitor-analyst.
   - `design-read.mjs --url <url> --out research/competitors/<name> --save --name <name>` per competitor (add `--browser` when motion or layout at mobile width matters).
   - Record positioning line, offer, pricing display, primary call to action, proof types, section order and design language as claims: observed with the URL and date; your reading as inferred.
   - **Exit check:** every competitor has a dated read and ledger entries.
3. **Compare (stage 3).**
   - `design-read.mjs compare a.json b.json` for shared fonts, near-identical colours, section order and motion libraries.
   - Fill the matrix columns from [reverse-engineering](../references/reverse-engineering.md): keep observed, inferred and implication apart; write "not observed on the pages checked", never "does not have".
   - **Exit check:** matrix complete; unknowns listed.
4. **Decide (stage 3).**
   - Three to five recommendations, each with the evidence ids behind it and phrased as an option. Mark table stakes, open ground, and what to avoid copying.
   - Feed positioning, copy and design: update the positioning document ([positioning-and-research](../references/positioning-and-research.md)).
   - **Exit check:** each recommendation cites ledger claims; `re-ledger check` passes.
5. **Learn and report (stage 11).** Log preferences the user expressed about the references ("like the calm hero, dislike the pricing table"), `learn.mjs log-preference`; save the matrix next to the project. Final report: sources and dates, what was observed versus inferred, the recommendations, what was not examined.
   - **Exit check:** every figure and claim in the report has a source and date.

## Approval gates

Asking before: contacting anyone, signing up to a competitor's product, any paid data source, publishing a comparison page (it is a public claim about another company; see positioning-and-research rule 11).
