CROSS-PROJECT — repo ~/Herd/platypus-landing-wave (the theplatypus.in Next.js marketing site), NOT the app rebuild. Branch: work on the repo's default branch or a feature branch per its own convention (check `git -C ~/Herd/platypus-landing-wave status` first).

GOAL — Hosted /terms + /privacy match current data collection (DPDP disclosure gap). The parent app's signup consent links open https://www.theplatypus.in/terms + /privacy (both HTTP 200, live). But those pages are hardcoded JSX dated "March 2026" and DO NOT disclose data the apps now collect: verified via curl the live /privacy has 0 mentions of "medication", "vaccination", or "Mapbox", yet the apps collect pet medication (D1c/D1d) + vaccination (D1) records and send location to Mapbox for map tiles. Under DPDP, notice must cover what is collected. The canonical, corrected text already exists at platypus-platform/docs/legal/{PRIVACY_POLICY,TERMS_AND_CONDITIONS}.md (updated 2026-08-23).

SELF-DECLARED SCOPE (terminal-authored goal — note in EVIDENCE.md).

SAGAR-SIDE (NOT DoD gates): the PROD deploy to theplatypus.in (the repo's redeploy-platypus-walk-landing.sh / Docker prod push) — outward-facing prod deploy, Sagar triggers; the effective/publish date decision; CIN + registered-office address + legal sign-off (same carve-outs as the app-side legal goal). This goal ships the corrected pages + a local build proof, NOT a prod publish.

VALIDATE FIRST (confirm, invent nothing): client/app/privacy/page.tsx + client/app/terms/page.tsx (hardcoded JSX, ~13k each — their existing structure/section order); the canonical source platypus-platform/docs/legal/*.md (the authority for WHAT to disclose); confirm the live pages' current gaps (curl or read the JSX) so the diff is targeted, not a blind rewrite. Do NOT copy the docs/legal internal lawyer-review notes or `[... to insert]` placeholders into the public pages.

BUILD (targeted compliance sync, not a cosmetic rewrite):
- Update client/app/privacy/page.tsx: add the pet vaccination + medication data to the collected-data section; add Mapbox to the processor/sub-processor list (location for map tiles); confirm bank/UPI (guardian payout), Razorpay, retention, DPDP rights, and the parent↔guardian anti-disintermediation ("neither party sees the other's phone") are present and match docs/legal; refresh the "Last updated" date. No em-dash / AI-tell copy.
- Update client/app/terms/page.tsx: reconcile any material facts against docs/legal (serviceable area, liability cap, independent-contractor status); refresh the date. Do not invent legal terms not in docs/legal.
- Keep the pages' existing components (Navigation, Footer, Breadcrumb, Metadata/canonical) intact.

DoD (all Claude-completable):
1. Both pages disclose medication + vaccination + Mapbox and no longer contradict docs/legal; dates refreshed; no internal notes/placeholders leaked into public HTML. Diff summarised in EVIDENCE.
2. The client builds clean: `pnpm --filter <client> build` or the repo's build command (check package.json) passes; no new type/lint errors. If the repo has tests, they stay green.
3. Local render proof: run the page locally (dev server or built output) and capture /privacy + /terms showing the new disclosures → evidence/. (Headless: curl the local render or a screenshot.)
4. Multi-persona QA + code-review over the diff (focus: DPDP accuracy vs docs/legal, no PII/anti-disintermediation contradiction, no leaked internal notes, no AI-tell copy).
5. EVIDENCE.md (self-declared scope; Sagar-side carve-outs; the exact gaps closed). Commit to the landing-wave repo (author Sagar Sutaria <sagar@quantalynk.com>, no attribution, --no-verify).

DEFERRED: the prod deploy to theplatypus.in (Sagar); legal sign-off + CIN/address; a future refactor to render docs/legal as the single source (out of scope — this goal is the compliance fix).
