# App baseline

What every app carries, from the first commit: speed, interface, security, reliability and operations. Each row says what to build, how to prove it, and which module holds the detail. On a project, all of them are priority work. On a single task or a design task, the router picks the rows the task touches.

**Load when:** every site or app project, whatever the route, and any single or design task for which the router lists baseline items. **Owns:** the list itself, when each item becomes due, the four decisions an item can end in, the triggers that switch on the scale items, and the baseline record. Values and code belong to the module named in each row.
**Related:** [production-readiness](production-readiness.md) (tiers and evidence rules), [interaction-design](interaction-design.md), [frontend-architecture](frontend-architecture.md), [performance](performance.md), [security-hardening](security-hardening.md), [api-protection](api-protection.md), [database-integrity](database-integrity.md), [backend-performance](backend-performance.md), [scalability-and-reliability](scalability-and-reliability.md), [observability-and-alerting](observability-and-alerting.md), [baseline data](../routing/app-baseline.json), [report template](../templates/production-readiness-report.md)

## Decision rules

1. **A project gets the whole baseline, as priority work.** Building, rebuilding or launching a site or app means every row below is considered at Stage 3 and built at Stage 5, before optional effects, extra pages and polish. The user does not have to ask for any of it, and no route or preset switches it off.
2. **A single task or a design task gets only the rows it touches.** `scripts/route.mjs` returns `scope` and `baseline.items`. Apply those rows to the code being changed. Do not widen a small request into a rebuild: name other gaps in one line at the end.
3. **Every row ends in one of four decisions, written down.** BUILT (with evidence), HOST PROVIDES (name the host and the feature, checked), PREPARED (the seam exists and the trigger is recorded; scale rows only), or NOT APPLICABLE (with the reason, such as "no database"). A row with no decision is unfinished work.
4. **Due dates follow the facts.** Core rows apply to every project. Server rows apply once the app runs server code or has an endpoint. Data rows apply once there are accounts, a database, payments, uploads or jobs. Facts set this, not the wish to finish sooner ([production-readiness](production-readiness.md) §1).
5. **Scale rows are prepared, not switched on.** Build the seam that makes the later step small, record the trigger from the row, and switch the feature on when a measurement or a stated requirement reaches it. A Redis server, a replica or a balancer without a load that needs it adds cost and new failures. If the user asks for one now, build it now.
6. **Order of work:** security and data rows first, because retrofitting them is dangerous; then the interface rows, while each component is being written; then speed; then operations before the first deploy.
7. **An existing project is checked before it is changed.** Fill the record from the real code, build the missing rows that the agreed scope touches, and offer the rest as a list sorted by risk. Never replace a working equivalent only to match the wording here.
8. **Use the framework's own feature first.** File-based routers split code, image components make WebP and lazy loading, hosts give CDN, brotli and HTTPS. Verify that it works; do not add a library for it.
9. **Provisioning is not automatic.** A paid service, a new account, a production setting or a deploy needs the user's approval ([SKILL.md](../SKILL.md) §1). Until then the row is written as code and marked NOT_TESTED, never BUILT.
10. **Prove it with the row's own check.** "The code is there" is not evidence. A check that could not run is NOT_TESTED with the reason.

## Specifications

The tables come from `routing/app-baseline.json`, which the router reads too. Change the JSON, then run `node scripts/build-docs.mjs`.

<!-- BASELINE:START (generated from routing/app-baseline.json) -->

### 1. Every project (from T0, 33 items)

**Speed**

| ID | Item | Build | Check | Detail |
|---|---|---|---|---|
| PF-01 | CDN | Static files and public pages come from a CDN. Vercel, Netlify and Cloudflare include one; on any other host put one in front. Never cache a personalised response there. | Request an asset twice; the second response carries a cache-hit header. | [backend-performance](backend-performance.md) |
| PF-02 | Code splitting by page | Each route ships its own chunk (file-based routers do this; use `lazy()` with dynamic `import()` elsewhere). Charts, editors, maps and 3D load on demand. | The build report lists a chunk per route; opening the first page does not download the others. | [performance](performance.md) |
| PF-03 | Brotli compression | Text responses (HTML, CSS, JS, JSON, SVG) are sent with brotli and fall back to gzip. Do not compress images, video or WOFF2 again. | `curl -sI -H 'Accept-Encoding: br' <url>` shows `content-encoding: br`. | [backend-performance](backend-performance.md) |
| PF-04 | Browser caching | Hashed assets get `Cache-Control: public, max-age=31536000, immutable`; HTML gets `no-cache`; private data gets `private` or `no-store`. | Read the header on one asset, one page and one private response. | [backend-performance](backend-performance.md) |
| PF-05 | Lazy-loaded images | `loading="lazy"` and `decoding="async"` on every image below the first screen. The largest first-screen image is never lazy; it gets `fetchpriority="high"`. | Load the page without scrolling; images below the fold are not requested. | [image-pipelines](image-pipelines.md) |
| PF-06 | Photos as WebP or AVIF | Photos are converted to AVIF or WebP with sized variants and a JPEG fallback where needed. Keep the originals out of the deploy. | No photo is served as PNG or JPEG to a browser that accepts WebP. | [image-pipelines](image-pipelines.md) |
| PF-07 | No layout shift | Every image, video, embed, ad and late block has reserved space (`width` and `height` or `aspect-ratio`); fonts have matched fallback metrics. | CLS is 0.1 or lower, with 0.05 as the lab target, on a throttled mobile run. | [performance](performance.md) |
| PF-08 | Virtual scrolling for long lists | Lists and tables beyond 200-500 rows are virtualised or paginated; for simple long lists try `content-visibility: auto` first. Shorter lists stay plain. | Scroll a list with realistic volume; the number of rows in the DOM stays bounded. | [dashboard-engineering](dashboard-engineering.md) |
| PF-09 | API calls in parallel | Independent calls start together (`Promise.all`, or `allSettled` when one may fail), with a concurrency cap. Only a real dependency makes one wait. | The network waterfall shows independent requests starting at the same time. | [backend-performance](backend-performance.md) |
| PF-10 | No duplicate API requests | One query cache per app (TanStack Query, SWR or the framework cache) shares requests with the same key. Submit buttons lock while pending. | Mount the same data twice and double-click submit; each produces one request. | [frontend-architecture](frontend-architecture.md) |
| PF-17 | Outdated requests cancelled | When the person types on, changes a filter or leaves the page, the earlier request is aborted (`AbortController`, or the query library's signal) and a late answer never replaces a newer one. Writes are not cancelled this way. | Type fast on a slow connection; old requests show as cancelled and the results match the last input. | [frontend-architecture](frontend-architecture.md) |

**Interface**

| ID | Item | Build | Check | Detail |
|---|---|---|---|---|
| UX-01 | Toast messages | One toast system for short confirmations: `role="status"`, 3-5 s, pauses on hover and focus. Errors that need action stay next to their cause. | Save something; the toast appears, is announced and does not steal focus. | [interaction-design](interaction-design.md) |
| UX-02 | Dark mode | Light and dark themes from the same semantic tokens, following the system setting, with a remembered toggle and no flash on load. It is supported, never forced as the default look. A brand that is single-theme by decision records that. | Both themes pass contrast; a reload in dark mode does not flash light. | [design-tokens](design-tokens.md) |
| UX-03 | Clear form errors | Each error sits beside its field, says what is wrong and how to fix it, and is linked with `aria-describedby` and `aria-invalid`. Focus moves to the first error and typed values are kept. | Submit the form empty, with bad values and with the server failing. | [interaction-design](interaction-design.md) |
| UX-04 | Undo | Reversible destructive actions (delete, archive, remove, move) act at once and offer Undo for at least 6 s. Only irreversible actions get a confirmation dialog. | Delete an item and undo it; the item returns to its place. | [interaction-design](interaction-design.md) |
| UX-05 | Debounced search | Search-as-you-type waits 300 ms, cancels the previous request and never shows results for an older query. | Type a word quickly; one request is sent and the last query wins. | [interaction-design](interaction-design.md) |
| UX-06 | Responsive layouts | Layouts work from 320 px up: fluid type and space, content-driven breakpoints, touch targets, no hover-only function. | No horizontal scroll or clipped content across the viewport matrix. | [responsive-design](responsive-design.md) |
| UX-07 | Smooth page transitions | Route changes use View Transitions, or the framework equivalent, as an enhancement: short, interruptible, off under reduced motion and never delaying content. | Navigate with and without reduced motion; the page is usable at once in both. | [motion-engineering](motion-engineering.md) |
| UX-08 | Skeleton loaders | Content that takes longer than about 1 s shows a skeleton with the final shape. Waits under 300 ms show nothing. | Throttle the network; the skeleton matches the content and nothing jumps. | [interaction-design](interaction-design.md) |
| UX-09 | Empty states | Every list, search and dashboard has designed first-use, no-results and error states, each with one next action. | Run the app with an empty database and with a search that finds nothing. | [interaction-design](interaction-design.md) |
| UX-10 | Optimistic UI | Low-risk actions (like, toggle, rename, reorder, add to list) update at once and roll back with a message if the server refuses. Never for payments or irreversible actions. | Force the request to fail; the interface returns to the true state and says so. | [interaction-design](interaction-design.md) |
| UX-11 | Keyboard navigation | Everything works with Tab, Shift+Tab, Enter, Space, Escape and arrow keys where expected; focus is always visible; dialogs trap and return focus; a skip link exists. | Complete each critical journey without a pointer. | [accessibility](accessibility.md) |
| UX-12 | Scroll position kept | Back and forward return to the same place with the same filters and loaded pages; new pages start at the top and move focus to the heading. | Scroll a list, open an item, press Back; the item is where it was. | [interaction-design](interaction-design.md) |
| UX-13 | React error boundaries | A boundary at the app root, one per route and one around each risky widget; the fallback explains, offers retry and reports the error. Other frameworks use their equivalent (`error.vue`, `+error.svelte`). | Throw inside a widget; the rest of the page keeps working. | [frontend-architecture](frontend-architecture.md) |
| UX-14 | Offline mode | Every app notices a lost connection, says so, keeps what was typed and tries again. An app people work in also opens from a service worker with the last data and queues changes. A content site needs only a friendly offline page. | Go offline in the browser tools: reload, type, submit, reconnect. Nothing is lost or sent twice, and signing out clears stored private data. | [frontend-architecture](frontend-architecture.md) |
| UX-15 | Unsaved changes warning | Leaving an edited form or editor (link, Back, closing the tab or drawer) asks first, or the draft is saved by itself. No warning when nothing changed or after saving. | Edit, then try each way out: all ask. Save, then leave: none asks. | [dashboard-engineering](dashboard-engineering.md) |
| UX-16 | Reason shown for a disabled button | A button that cannot be used says why in visible text next to it ("Add a title to publish") and what would enable it. It stays focusable with `aria-disabled` and is linked to the reason. A submit button for an incomplete form stays enabled and shows the errors. | Reach each disabled button by keyboard and by touch; the reason is visible and announced. | [interaction-design](interaction-design.md) |

**Security**

| ID | Item | Build | Check | Detail |
|---|---|---|---|---|
| SEC-03 | Dependencies kept updated | Lockfile committed, Renovate or Dependabot opened on the repository, audit in CI, security updates merged after tests pass. | `npm audit --omit=dev --audit-level=high` is clean or each finding has a reason. | [devsecops-and-deployment](devsecops-and-deployment.md) |
| SEC-04 | API keys stay on the server | Secret keys live in server environment variables. The browser calls our endpoint, which calls the provider. Only publishable keys reach the client. | `scripts/baseline-check.mjs --built <dir>` finds no secret in the built output. | [security-hardening](security-hardening.md) |
| SEC-11 | CSP headers | A content security policy with nonces or hashes and no `unsafe-inline` scripts, first in report-only mode, plus the other headers of the baseline. | `curl -sI` shows the headers; the console shows no violations. | [security-hardening](security-hardening.md) |
| SEC-16 | HTTPS everywhere | HTTP redirects to HTTPS, HSTS is set, and no page loads mixed content. Local development may stay on HTTP. | `curl -sI http://<host>` answers with a redirect to `https://`. | [security-hardening](security-hardening.md) |
| SEC-18 | Secret scanning | A scanner (`gitleaks` or the host's secret scanning) checks the working tree, the full history once, and every push; a verified secret blocks the pipeline. A leaked secret is revoked at the provider, not only deleted from the code. | The scan passes on the repository, and a planted fake key on a test branch makes it fail. | [devsecops-and-deployment](devsecops-and-deployment.md) |

**Operations**

| ID | Item | Build | Check | Detail |
|---|---|---|---|---|
| OP-06 | Uptime alerts | An outside monitor checks the home page and the health route every few minutes from two places, with a message to a person. | Break the check on purpose in staging; the alert arrives. | [observability-and-alerting](observability-and-alerting.md) |

### 2. The app runs server code or has an endpoint (from T1, 20 items)

**Speed**

| ID | Item | Build | Check | Detail |
|---|---|---|---|---|
| PF-11 | Paginated API results | Every list endpoint has a default and a maximum page size (20 and 100 unless the product needs otherwise) and uses cursor pagination on an indexed key. | A request with no limit, and one asking for 100000 rows, both return a bounded page. | [api-protection](api-protection.md) |
| PF-16 | ETags on the API | Cacheable `GET` responses carry an `ETag` made from a version or a hash; a matching `If-None-Match` gets an empty `304`. Updates to shared records require `If-Match`. Check access before answering 304. | Request twice, the second time with `If-None-Match`: 304 with no body. Change the record: 200 and a new tag. | [backend-performance](backend-performance.md) |

**Security**

| ID | Item | Build | Check | Detail |
|---|---|---|---|---|
| SEC-02 | Verified webhook signatures | Check the signature on the raw body with a constant-time comparison, reject old timestamps and ignore repeated event ids. | A forged, altered or replayed event is refused. | [api-protection](api-protection.md) |
| SEC-05 | Rate limiting | Limits per account and per address on login, reset, forms, search, message sending and every paid API call; `429` with `Retry-After`. | A loop of requests gets a 429 at the documented limit. | [api-protection](api-protection.md) |
| SEC-07 | Secure cookies | Session cookies are `__Host-` prefixed, `Secure`, `HttpOnly`, `SameSite=Lax` or `Strict`, rotated at login. No session token in `localStorage`. | Read the `Set-Cookie` header after login. | [security-hardening](security-hardening.md) |
| SEC-10 | CSRF protection | Cookie-authenticated changes verify `Origin` or a CSRF token, cookies are `SameSite`, and GET never changes state. | A cross-origin form post is refused. | [security-hardening](security-hardening.md) |
| SEC-12 | Server-side input validation | One strict schema per endpoint, shared with the form where possible; unknown fields are rejected and sizes bounded. | Send missing, wrong-type, oversized and extra fields; each gets a 4xx and no side effect. | [api-protection](api-protection.md) |
| SEC-14 | Upload type and size checks | The server checks size before reading, type by content and not by name, renames the file, and serves it from a separate origin or as an attachment. | An oversized file, a renamed script and an SVG with script are refused or made harmless. | [security-hardening](security-hardening.md) |
| SEC-22 | Minimum access for services | Each service, job and pipeline has its own identity with only the tables, buckets and actions it uses; short-lived credentials where the host offers them. No shared admin key, no wildcard permission. | With the app's own credentials, dropping a table, reading another service's bucket and changing a role are all refused. | [security-hardening](security-hardening.md) |
| SEC-23 | Bot detection | Sign-up, login, reset, public forms and paid calls have layered bot defence: rate limits, a honeypot, then an invisible challenge checked on the server (Turnstile, or the host's bot rules). Search crawlers and assistive technology are not locked out. | A scripted submission without a valid token is refused; a person using only a keyboard gets through without a puzzle. | [api-protection](api-protection.md) |

**Reliability and scale**

| ID | Item | Build | Check | Detail |
|---|---|---|---|---|
| RE-01 | Health checks | A liveness route that only says the process runs, and a readiness route that checks what is essential. Neither leaks details. | Stop the database; readiness turns 503 while liveness stays 200. | [scalability-and-reliability](scalability-and-reliability.md) |
| RE-02 | API timeouts | Every outbound call and query has a timeout inside the budget of the request (start at 5 s for a user-facing call), and the caller handles it. | Point a dependency at a host that never answers; the request ends in time with a clear error. | [backend-performance](backend-performance.md) |
| RE-03 | Retry with exponential backoff | Only safe or idempotent calls are retried: at most 3 attempts, exponential delay with full jitter, honouring `Retry-After`, never on a 4xx other than 408 and 429. | A dependency that fails twice succeeds on the third try, and the delays grow. | [scalability-and-reliability](scalability-and-reliability.md) |
| RE-04 | Idempotency keys | Requests that create money, orders, messages or accounts carry a key; the server stores the first result and returns it for repeats. | Send the same request twice at once; one record exists. | [api-protection](api-protection.md) |
| RE-05 | Stateless server | Sessions, files, locks and counters live outside the process, so any instance can answer any request and restarts lose nothing. | Restart between two requests of one session; the user stays signed in. | [scalability-and-reliability](scalability-and-reliability.md) |
| RE-06 | Graceful shutdown | On `SIGTERM`: fail readiness, stop accepting, finish running requests within a limit, close pools, exit. Serverless hosts provide this. | Send the signal during a slow request; it completes and nothing is cut off. | [scalability-and-reliability](scalability-and-reliability.md) |

**Operations**

| ID | Item | Build | Check | Detail |
|---|---|---|---|---|
| OP-01 | Error tracking | Client and server errors reach one tracker with the release, the route and a request id, without personal data. Source maps go to the tracker only. | Throw a test error in staging; it arrives grouped and readable. | [observability-and-alerting](observability-and-alerting.md) |
| OP-03 | Structured logging | JSON lines with time, level, event, request id, route, status and duration. Secrets and personal data are redacted by the logger itself. | Find one request across the logs by its id; no secret appears. | [observability-and-alerting](observability-and-alerting.md) |
| OP-07 | Integration tests | The critical journeys and every endpoint that changes data are tested against a real database in CI, including refusals. | Remove an ownership check on purpose; a test fails. | [load-and-qa-testing](load-and-qa-testing.md) |
| OP-13 | API contract tests | The API has one schema (OpenAPI, or shared Zod types). Tests check that responses match it, CI fails on a breaking change, and calls to outside APIs are checked against recorded, scrubbed examples. | Rename a response field on a branch; CI fails before the frontend breaks. | [load-and-qa-testing](load-and-qa-testing.md) |

### 3. Accounts, a database, payments, uploads or jobs (from T2, 30 items)

**Speed**

| ID | Item | Build | Check | Detail |
|---|---|---|---|---|
| PF-12 | Database indexes | Every foreign key and every column used to filter, join or sort a growing table has an index, created in the same migration as the table. | `EXPLAIN ANALYZE` on the main queries with realistic volume shows no sequential scan of a large table. | [backend-performance](backend-performance.md) |
| PF-13 | Connection pooling | The app uses a pool, or the provider's pooler on serverless. Pool size times instances stays below the database limit, with an acquire timeout. | The arithmetic is written in the plan; a burst test shows no connection errors. | [backend-performance](backend-performance.md) |
| PF-14 | No N+1 queries | Related rows come from a join, an eager load or one batched query. No query runs inside a loop. | Count queries for one list request; the number does not grow with the rows. | [backend-performance](backend-performance.md) |
| PF-18 | Batched database writes | Many rows are written with one multi-row statement per 500-1,000 rows inside a transaction, not one statement per row. High-volume events are buffered and flushed by size or time; money and orders are never buffered in memory. | Import 10,000 rows: the statement count is in the tens, and a bad row fails in the documented way. | [backend-performance](backend-performance.md) |
| PF-19 | EXPLAIN ANALYZE on queries | The queries behind each critical screen, and the slowest from `pg_stat_statements`, are run through `EXPLAIN (ANALYZE, BUFFERS)` with realistic data before launch, and the plans are kept. It runs the statement: wrap a write in a transaction and roll back. | The report holds a plan per critical query, with no unexplained sequential scan on a large table. | [backend-performance](backend-performance.md) |

**Interface**

| ID | Item | Build | Check | Detail |
|---|---|---|---|---|
| UX-17 | Version history | Content people edit keeps its versions: who, when, what changed, a preview, and a restore that adds a new version instead of erasing later ones. Say how long versions are kept. No editable content: NOT APPLICABLE. | Edit three times, restore the first: its content is back and all four versions remain. A person without access sees none. | [dashboard-engineering](dashboard-engineering.md) |
| UX-18 | Notification inbox | Events that matter later are stored per person and shown in an inbox: unread count, mark one or all as read, a link to the source, and settings per type and channel. A toast is never the only record. No accounts or events: NOT APPLICABLE. | Trigger an event while signed out; it is waiting after sign-in, opens the right record, and the unread count agrees on two devices. | [interaction-design](interaction-design.md) |

**Security**

| ID | Item | Build | Check | Detail |
|---|---|---|---|---|
| SEC-01 | Row level security | Every table holding user or tenant data has row-level policies, or an equivalent check in one data layer when the browser never reaches the database. No policy is `using (true)` on private rows. | A second user's token cannot read, change or delete the first user's row. | [database-integrity](database-integrity.md) |
| SEC-06 | argon2id password hashing | Use the auth provider, or argon2id with at least 19 MiB, 2 iterations and parallelism 1. Never a plain or fast hash; upgrade old hashes at the next login. | A stored hash starts with `$argon2id$`, or the provider documents its hashing. | [security-hardening](security-hardening.md) |
| SEC-08 | No SQL injection | Parameters or ORM binding for every value; allow-lists for dynamic column names and sort order. | Static scan is clean; `' OR 1=1 --` in each input changes nothing. | [security-hardening](security-hardening.md) |
| SEC-09 | Role-based access control | Roles map to named permissions in one server-side module; every handler asks that module and denies by default. Hiding a button is only courtesy. | The role matrix test runs each action as each role, including nobody. | [security-hardening](security-hardening.md) |
| SEC-13 | Refresh token rotation | Access tokens last minutes. Each refresh issues a new refresh token and retires the old one; reuse of a retired token ends the whole session family. | Replay an old refresh token; it fails and the session is revoked. | [security-hardening](security-hardening.md) |
| SEC-15 | Working reset links | Reset, verify and invite links use the configured public address, a hashed single-use token and a 15-60 minute expiry; the page handles expired and used links and signs other sessions out. | Do the whole journey from the real email on the deployed address, then reuse the link. | [security-hardening](security-hardening.md) |
| SEC-17 | Passkeys | People can add a passkey (WebAuthn) and sign in with it, next to the existing method. Use a maintained library; the server checks challenge, origin and relying-party id. Offer several passkeys per account and a safe recovery path. | Register, sign out, sign in with the passkey; a replayed challenge and a wrong origin are refused. | [security-hardening](security-hardening.md) |
| SEC-19 | Malware scan on uploads | Uploads land in a private quarantine area, a worker scans them (for example ClamAV), and only clean files become available. Infected or unscannable files stay blocked and the person is told. | The harmless EICAR test file is blocked; a clean file becomes available; with the scanner stopped, nothing is released. | [security-hardening](security-hardening.md) |
| SEC-20 | Signed container images | The pipeline signs each image by digest (Sigstore `cosign`, keyless through the CI identity) and the deploy verifies signature and signer before running it. No container in the project: NOT APPLICABLE. | The signed digest verifies against the expected identity; an unsigned image is refused by the deploy. | [devsecops-and-deployment](devsecops-and-deployment.md) |
| SEC-21 | Encryption key rotation | Keys carry an id and live in a key service or secret store. New data uses the newest key, old keys still decrypt until a job has re-encrypted their data, then they are retired. Rotate on a schedule and at once after exposure. | Rotate in staging: old and new records both read, new records carry the new key id, sessions survive. | [security-hardening](security-hardening.md) |

**Reliability and scale**

| ID | Item | Build | Check | Detail |
|---|---|---|---|---|
| RE-07 | Job queue for heavy work | Email, media processing, exports, AI calls and imports over about 1 s run in a durable queue; the request returns at once with a status to follow. | The endpoint answers fast while the job runs; a killed worker does not lose the job. | [scalability-and-reliability](scalability-and-reliability.md) |
| RE-08 | Dead letter queue | Jobs that fail every attempt move to a dead-letter queue that raises an alert and can be replayed after the fix. | Submit a job that always fails; it lands there, alerts, and replays. | [scalability-and-reliability](scalability-and-reliability.md) |
| RE-09 | Files in object storage | User files go to object storage (S3, R2, GCS, the platform's storage) through signed URLs. Never the server disk, never blobs in the database. Buckets are private by default. | Redeploy; uploaded files are still there and an unsigned URL is refused. | [scalability-and-reliability](scalability-and-reliability.md) |
| RE-20 | Limit on jobs running at once | Every queue and worker has a concurrency cap set from its tightest resource (database connections, memory, a provider's rate limit), plus a cap per customer so one account cannot fill the queue. | Enqueue far more jobs than the cap; the number running never passes it and a second customer's job still starts. | [scalability-and-reliability](scalability-and-reliability.md) |

**Operations**

| ID | Item | Build | Check | Detail |
|---|---|---|---|---|
| OP-02 | Feature flags | Risky changes ship dark behind a server-evaluated flag with an owner and a removal date. A typed config file is enough to start. | Turn the flag off in production settings; the old behaviour returns without a deploy. | [devsecops-and-deployment](devsecops-and-deployment.md) |
| OP-04 | p95 API latency | p50, p95 and p99 per route with a written objective, and an alert when p95 stays over it for 10 minutes. | The dashboard shows p95 per route; a slowed route in staging fires the alert. | [observability-and-alerting](observability-and-alerting.md) |
| OP-05 | OpenTelemetry tracing | OpenTelemetry instruments requests, queries and outbound calls, and the trace id appears in the logs. Keep all errors and slow requests; sample the rest. | One slow request can be opened as a trace that names the slow part. | [observability-and-alerting](observability-and-alerting.md) |
| OP-08 | Automated backups | Daily backups at least, point-in-time recovery when the data matters, a copy outside the main account, and a restore that was actually tried. | Restore to a scratch database; row counts and a sample match. Record the time it took. | [database-integrity](database-integrity.md) |
| OP-09 | Automated rollbacks | A release that fails its health check or raises the error rate returns to the previous version by itself. Database changes stay compatible with the version before. | Deploy a build that fails readiness to staging; the old version keeps serving. | [devsecops-and-deployment](devsecops-and-deployment.md) |
| OP-10 | Versioned database migrations | Every schema change is a numbered migration in the repository, run by the pipeline and never by hand. Expand, migrate, then contract. | An empty database reaches the current schema from the migrations alone. | [database-integrity](database-integrity.md) |
| OP-11 | SLO and error budget | Each critical journey has a written availability and latency objective over 28 days. The allowed failure is the error budget; a policy says what stops when it is spent. | A dashboard or query shows the current budget; a forced failure in staging spends it and fires the burn alert. | [observability-and-alerting](observability-and-alerting.md) |
| OP-14 | Blue-green deployment | The new version starts beside the old one, passes readiness and a smoke test, and then receives all traffic in one switch; the old one stays ready to take it back. Hosts with atomic deploys provide this. | Under light load, switch and switch back: no failed request, and the time to return is recorded. | [devsecops-and-deployment](devsecops-and-deployment.md) |
| OP-15 | RTO and RPO set | The user agrees two numbers: how long the app may be down (RTO) and how much data may be lost (RPO). Backup frequency and the recovery steps are chosen to meet them. | The last restore drill measured both, and both are inside the target. | [database-integrity](database-integrity.md) |

### 4. Prepare now, switch on at the trigger (from T2, 14 items)

**Speed**

| ID | Item | Build | Switch on when | Check | Detail |
|---|---|---|---|---|---|
| PF-15 | Redis caching | Prepare: route expensive reads through one cache function with a key, a TTL and an invalidation call. That function can start with the framework cache. | The same expensive read repeats across requests or instances and stays over the p95 objective after indexes and HTTP caching, or several instances need shared rate counters or sessions. | Hit rate and p95 before and after; the app still works with the cache down. | [backend-performance](backend-performance.md) |

**Reliability and scale**

| ID | Item | Build | Switch on when | Check | Detail |
|---|---|---|---|---|---|
| RE-10 | Circuit breakers | Prepare: put each outside dependency behind one client module that already has a timeout, a retry policy and a fallback, so a breaker is one change. | A dependency sits on a critical journey and its slow failure can use up our connections, workers or function time. | Fail the dependency; the breaker opens, the fallback shows, and it closes after recovery. | [scalability-and-reliability](scalability-and-reliability.md) |
| RE-11 | Backpressure | Prepare: every queue, stream and pool has a maximum. Nothing buffers without a limit. | Producers can outrun consumers: queue age grows, or saturation under the load test raises latency for everybody. | Overload in staging; extra work gets `503` with `Retry-After` and latency stays bounded. | [scalability-and-reliability](scalability-and-reliability.md) |
| RE-12 | Horizontal scaling | Prepare: stateless instances (RE-05), shared storage, one runner for scheduled jobs. Two instances run in staging before launch. | Measured peak is above about 60% of what one instance handles, or the availability target rules out a single instance. | Two instances serve one session correctly and killing one drops nothing. | [scalability-and-reliability](scalability-and-reliability.md) |
| RE-13 | Load balancing | Prepare: health checks (RE-01), trusted proxy settings, layered timeouts. Managed hosts already balance requests: record HOST PROVIDES. | Two or more instances run on infrastructure we operate. | Take one instance out of rotation during a test; no request fails. | [scalability-and-reliability](scalability-and-reliability.md) |
| RE-14 | Autoscaling | Prepare: know the metric that tracks the bottleneck; write down the minimum, the maximum and the cost cap. Serverless scales itself: set its concurrency limit. | Traffic varies more than about threefold in a day, or peaks cannot be predicted. | A spike test scales out in time, scales in again and stays under the cap. | [scalability-and-reliability](scalability-and-reliability.md) |
| RE-15 | Database read replicas | Prepare: keep reads and writes behind separate functions in the data layer, and mark the reads that must see a fresh write. | Reads keep the primary above about 70% CPU after indexes, query fixes and caching. | Replication lag is monitored and a user always sees their own write. | [database-integrity](database-integrity.md) |
| RE-16 | Partitioned big tables | Prepare: append-only tables (events, logs, messages) carry a time column in their key and have a retention rule. | A table passes roughly 50-100 million rows or outgrows memory, or deleting old rows hurts live traffic. | The main queries touch only the partitions they need; dropping an old one is instant. | [database-integrity](database-integrity.md) |
| RE-17 | Separate read and write models (CQRS) | Prepare: commands (writes that enforce the rules) and queries (reads shaped for a screen) are separate functions and never call each other. A separate read store comes only later. | Screens need joins or totals the write tables cannot serve within the p95 target after indexes and caching. | Every write goes through a command; once a read model exists, its lag is measured and it can be rebuilt from the source. | [database-integrity](database-integrity.md) |
| RE-18 | Distributed locks | Prepare: put work that must run once at a time behind one `withLock(name, fn)` function, and prefer a unique constraint or an atomic statement where one is enough. The lock has an expiry and a fencing token. | A second instance or worker can start the same scheduled job or edit the same external resource. | Two instances start the same job and one runs; a holder killed halfway frees the lock; a late holder's write is refused. | [scalability-and-reliability](scalability-and-reliability.md) |
| RE-19 | Database sharding | Prepare only: every tenant-owned row carries its tenant id, ids are unique across databases, and all access goes through one data layer that could choose a database. Do not shard before the trigger. | Writes or data size outgrow the largest affordable primary after indexes, batching, partitioning and archiving. | No query crosses tenants without saying so; the written plan names the shard key, how to move a tenant, and how to go back. | [database-integrity](database-integrity.md) |
| RE-21 | WebSocket broadcast across instances | Prepare: all live messages go through one `publish(channel, message)` function; clients reconnect with backoff and fetch what they missed. Later the function publishes to Redis, Postgres `NOTIFY` or a managed service. No live feature: NOT APPLICABLE. | Live connections are held by more than one instance, or the host is serverless and cannot hold them. | Two clients on different instances both get a message; a client without access to a channel cannot subscribe; a reconnect loses nothing. | [scalability-and-reliability](scalability-and-reliability.md) |
| RE-22 | API gateway | Prepare: authentication, limits, request ids and logging sit in one shared middleware, and the public API has a versioned prefix. A gateway can then take over the edge work. Record checks always stay in the service. | Two or more backend services, or outside developers with their own keys and quotas, share one public API. | Every route passes the shared layer; once a gateway exists, a request that goes around it is refused. | [api-protection](api-protection.md) |

**Operations**

| ID | Item | Build | Switch on when | Check | Detail |
|---|---|---|---|---|---|
| OP-12 | Chaos tests | Prepare: list the failures the app claims to survive and automate one of them in staging (stop an instance, slow a dependency). Later run them on a schedule, each with a hypothesis, a limited reach and a stop switch. Production only with approval. | More than one instance or service, tier T3, or a launch where an outage would cost real money. | The record shows hypothesis, fault, error rate, time to detect and time to recover; the stop switch was tried first. | [load-and-qa-testing](load-and-qa-testing.md) |
<!-- BASELINE:END -->

## Implementation

**Stage by stage**

1. Stage 2: set the tier and answer four questions: server code? accounts or stored data? uploads, payments or jobs? expected peak? The answers decide which tables apply.
2. Stage 3: copy the rows that apply into the plan with a decision for each. Write the trigger beside every scale row.
3. Stage 4: put both themes, focus, skeleton, empty, error and toast styles into the tokens and the first screen, so later screens inherit them.
4. Stage 5: build a shared layer once, then use it everywhere: one query client, one toast host, one error boundary per route, one form-error pattern, one API wrapper with timeout and retry, one permission module, one logger.
5. Stage 10: run each row's check, then `node scripts/baseline-check.mjs --project <dir> --tier <n>`.
6. Stage 11: put the record into the readiness report.

**The record** (one line per row that applies)

```text
| ID     | Item                    | Decision       | Evidence or reason                                    |
| SEC-05 | Rate limiting           | BUILT          | 6th login in 15 minutes got 429, rate.test.ts passed  |
| PF-01  | CDN                     | HOST PROVIDES  | Vercel; second request x-vercel-cache: HIT            |
| RE-15  | Database read replicas  | PREPARED       | db.read()/db.write() split; trigger: primary CPU 70%  |
| RE-08  | Dead letter queue       | NOT APPLICABLE | no background jobs                                    |
```

**Router output for a small task**

```bash
node scripts/route.mjs "Add a contact form to our site" --pretty
# scope: "single-task", baseline.apply: "touched",
# baseline.items: PF-10, UX-03, SEC-05, SEC-10, SEC-12 ... each with its owner module
```

## Failure modes & fallbacks

| Failure | Fix / fallback |
|---|---|
| The list is treated as decoration at the end of the plan | Move it to the top of the build order; rows are acceptance criteria |
| Every scale row is switched on for a small site | Return them to PREPARED; keep the seam, remove the service |
| A row names something the app does not have (containers, editable content, live messages) | NOT APPLICABLE with that reason; do not add the thing in order to tick the row |
| Rows are marked BUILT from reading code | Run the check in the row, or write NOT_TESTED |
| A tiny request turns into a hardening project | Use the router's scope; apply the touched rows and list the rest in one line |
| The router calls a whole project a single task | The request decides, not the script: if a site or app is being built, apply everything |
| A row conflicts with the user's instruction | The user's instruction wins, except where it breaks safety or accessibility; record the choice |
| The brand is meant to have one theme | Record the decision for UX-02 and pin the theme ([design-tokens](design-tokens.md) rule 8) |
| No React in the project | Use the framework's equivalent for UX-13 and PF-10; the outcome counts, not the library |

## Verification

- Every row that applies has a decision and, for BUILT and HOST PROVIDES, evidence from a check that ran.
- Every PREPARED row names its seam and its trigger.
- Core rows are exercised in the running app: throttled network, empty data, failed request, keyboard only, both themes, 320 px width, Back button.
- `node scripts/build-docs.mjs --check` confirms the tables match the data file.

## Sources

- The user's two baseline lists (2026-12-26, seventy items; 2026-12-29, twenty-seven items), grouped here by topic and by when they become due.
- Values come from the owning modules, which name their own sources. Trigger numbers are starting points for a decision and not limits of any product; replace them with measurements.
