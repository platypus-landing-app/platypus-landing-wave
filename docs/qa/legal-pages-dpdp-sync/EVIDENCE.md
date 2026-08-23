# Hosted /terms + /privacy DPDP sync — EVIDENCE

**Repo:** platypus-landing-wave (theplatypus.in Next.js marketing site) · **Branch:** fix/legal-pages-dpdp-sync · **Date:** 2026-08-23
**Cross-project:** this is the marketing site, NOT the platypus-platform app rebuild.

## Scope note (self-declared)
Terminal-authored goal, no independent Cowork reader. Scope self-declared.

## Why
The parent app's signup consent links open https://www.theplatypus.in/{terms,privacy} (both live, HTTP 200),
but the hosted pages were hardcoded JSX dated "March 2026" and did NOT disclose data the apps now collect:
the live /privacy had 0 mentions of medication, vaccination, or Mapbox, while the apps collect pet
medication (D1c/D1d) + vaccination (D1) records and send location to Mapbox for map tiles. Under DPDP,
notice must cover what is collected. Canonical corrected text: platypus-platform/docs/legal/*.md (2026-08-23).

## Sagar-side carve-outs (NOT DoD gates)
- The **prod deploy** to theplatypus.in (redeploy-platypus-walk-landing.sh / Docker) — outward-facing, Sagar triggers.
- The effective/publish date; CIN + registered-office address; legal sign-off (same carve-outs as the app-side goal).
This goal ships the corrected pages + a local build proof, not a prod publish.

## What changed (targeted, not a rewrite)
**client/app/privacy/page.tsx**
- Pet information now lists **vaccination records + medication schedules** (with the opt-in reminder note).
- New **Guardian payout details** item: bank/UPI stored encrypted at rest, never shown to pet parents (matches
  G13 + the anti-disintermediation rule).
- Clarified the payment line: we don't store card / UPI PIN / net-banking credentials (Razorpay handles).
- Added **Mapbox** to the third-party list (receives location for live-walk map tiles).
- Added an **anti-disintermediation** note (neither party sees the other's phone; comms via in-app chat) — matches docs/legal §5.1.
- **Data Retention fix** (found in code review, was contradicting docs/legal §6): GPS/walk data "90 days, then
  permanently deleted" → **"18 months, then aggregated and anonymised"**; account data → "deleted within 90 days
  of a deletion request". Now matches docs/legal.
- Refreshed date → **23 August 2026**.

**client/app/terms/page.tsx**
- **Liability cap** reconciled to docs/legal §8.3: was "amount paid in the preceding 12 months" → now "amount paid
  in the 90 days preceding the event, or INR 10,000, whichever is higher; cap does not apply where it cannot legally
  be limited". Refreshed date → 23 August 2026.
- Serviceable area (Mumbai), independent-contractor status, INR pricing, Mumbai jurisdiction: already consistent, unchanged.

Existing page components (Navigation, Footer, Breadcrumb, Metadata/canonical) left intact. No internal
lawyer-notes / `[... to insert]` / `[PUBLISH DATE]` markers copied in (they never were — these are hand-written edits).

## Code review (feature-dev:code-reviewer) — CLEAN
All 6 focus areas clean; the new disclosures were verified against actual backend code (schema encryption,
guardian-bank service, medication-reminder service, Mapbox pubspec dep). The reviewer additionally flagged the
GPS-retention contradiction (pre-existing, adjacent) — now fixed in this same diff.

## DoD verification
1. Both pages disclose medication + vaccination + Mapbox, no longer contradict docs/legal (retention + liability
   cap reconciled), dates refreshed, no internal markers leaked. Verified in the prerendered HTML.
2. `npm run build` (next build) → **exit 0**, /privacy + /terms prerender as static. No new type/lint errors.
3. Local render proof: served the build (`next start -p 3457`), both pages HTTP 200; prerendered HTML greps:
   privacy has medication/vaccination/Mapbox/"18 months"/"aggregated and anonymised"/"never sees a Guardian"/
   "23 August 2026"; terms has "90 days"/"10,000"/"23 August 2026"; **0 em-dashes**; 0 leaked markers.
   Playwright screenshots: `evidence/privacy-page-updated.png`, `evidence/terms-page-updated.png` (full-page;
   captured before the one-line GPS-retention micro-fix, which is verified separately via the final-build HTML grep).
4. Code-reviewer + multi-persona QA above.
5. This EVIDENCE + commit.

## Notes
- **Prod deploy is Sagar-side** — the corrected pages are on the branch; publishing to theplatypus.in is the
  redeploy script (prod). Until deployed, the LIVE pages still show the old content.
- Unrelated in-progress changes on `main` (server/server.js, platypusRelay.js, tsbuildinfo) were **stashed**
  before branching (`git stash` → `stash@{0}`); restore with `git stash pop` on main. Not touched by this work.
- Follow-up (out of scope): refactor the pages to render platypus-platform/docs/legal as a single source, so they
  never drift again.

## Files
- client/app/privacy/page.tsx
- client/app/terms/page.tsx
- docs/qa/legal-pages-dpdp-sync/ (GOAL, EVIDENCE, evidence/*.png)
