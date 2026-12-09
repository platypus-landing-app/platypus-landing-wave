# iOS Waitlist Page — Design Spec

**Date:** 2026-05-06
**Source:** parent confirmation email Direction A (Warm Editorial) shipped earlier today links iOS to `https://www.theplatypus.in/ios-access`. iOS app is currently unlisted on the App Store; we need a real page that captures interested leads and notifies them when iOS relists.
**Status:** Sagar approved Option 1 (production-grade) on 2026-05-06.

## Goal

Build a public-facing waitlist page that:

1. Sets honest expectations — iPhone app is temporarily unlisted, we'll notify when it returns.
2. Captures the lead (name + email) into MongoDB.
3. Sends ops a Telegram ping per signup.
4. Sends the lead a confirmation email matching the parent confirmation's Warm Editorial visual style.
5. Cross-sells the live Android app inline as immediate value.

## Non-goals

- TestFlight invite automation (Approach 2 of original brainstorm — deferred).
- Admin dashboard for the waitlist (deferred; ops queries Mongo directly until the list grows).
- Push notification when iOS relists — we'll send a manual Brevo blast keyed on `ios_waitlist.email`.
- Multi-language support.
- Apple ID email validation (Apple uses standard email; we accept any valid address).

## Architecture

```
Visitor clicks email iOS button → /ios-access (Next.js page)
  → User fills name + email → submits
  → POST /api/leads/ios-waitlist (Express endpoint)
    → Validate, upsert into ios_waitlist (Mongo)
    → Telegram ping to ops (fire-and-forget)
    → Brevo confirmation email to user (fire-and-forget)
  → Inline success state on the page
```

## File plan

| File | Action | Responsibility |
|---|---|---|
| `client/app/ios-access/page.tsx` | **create** | The waitlist page. SSG'd. |
| `client/app/ios-access/IosWaitlistForm.tsx` | **create** | Client component with the form, RHF + Zod, POST handler, success state. |
| `server/server.js` | **modify** | Add `POST /api/leads/ios-waitlist` endpoint. Add `ios_waitlist` index in `connectDB`. |
| `server/utils/iosWaitlistEmail.js` | **create** | `sendIosWaitlistConfirmation(lead)` — Brevo confirmation email, Warm Editorial style. |

No new Mongo connection logic. No new env vars. Reuses existing `BREVO_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `MONGODB_URI`.

## Page UI

Width-constrained Tailwind page (matches existing site). Single column, no sidebar, no nav clutter — focused conversion page.

```
┌─────────────────────────────────────────────┐
│  [Platypus logo]                            │  ← header, links to /
│  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ │  ← yellow accent (4px)
│                                             │
│  iPhone app                                 │  ← eyebrow, muted
│  We're getting Platypus back on            │  ← headline, brand ink
│  the App Store.                             │
│                                             │
│  Drop your email. The moment iOS is        │  ← subhead, body color
│  relisted, we'll send the App Store link   │
│  straight to your inbox.                    │
│                                             │
│  ┌───────────────────────────────────────┐ │
│  │ Name                                  │ │  ← form card on white
│  │ [text input]                          │ │
│  │                                       │ │
│  │ Email                                 │ │
│  │ [email input]                         │ │
│  │                                       │ │
│  │ [   Notify me on iPhone   ]           │ │  ← brand-blue CTA
│  └───────────────────────────────────────┘ │
│                                             │
│  ┌───────────────────────────────────────┐ │
│  │ ◆ While you wait                      │ │  ← reassurance card
│  │ Our Android app is ready — track     │ │     (cream bg)
│  │ walks live, see Guardian profiles,   │ │
│  │ rate every walk.                      │ │
│  │                                       │ │
│  │ [Get it on Google Play badge]        │ │
│  └───────────────────────────────────────┘ │
│                                             │
│  Questions? Email support@theplatypus.in   │  ← footer line
│                                             │
└─────────────────────────────────────────────┘
```

Copy locked (no em-dashes, no AI-tells, brand voice):

- **Eyebrow:** `iPhone app`
- **Headline:** `We're getting Platypus back on the App Store.`
- **Subhead:** `Drop your email. The moment iOS is relisted, we'll send the App Store link straight to your inbox.`
- **Form labels:** `Name`, `Email`
- **CTA:** `Notify me on iPhone`
- **Success state (replaces form on submit):** `You're on the list. Watch your inbox.`
- **Reassurance heading:** `While you wait`
- **Reassurance body:** `Our Android app is live. Track walks in real time, see your Guardian's profile, and rate every walk.`
- **Footer line:** `Questions? Email support@theplatypus.in`

Brand tokens (from existing site):
- Cream `#FFFCF0` for page background
- Yellow `#FFE135` for accent bar
- Brand blue `#247AFD` for primary CTA
- Ink `#1A1A2E` for headlines
- Body `#374151` for body text

## Form behavior

- Both fields required.
- Email regex: `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`.
- Submit button shows loading spinner during fetch.
- On success: form replaces with success message inline (no redirect, no toast). Stays at `/ios-access` URL so the user can still see the Android cross-sell card.
- On error: surface a single inline error message above the submit button. Don't toast.
- Auto-save to localStorage so accidental navigation doesn't lose the half-filled form (matches existing `TrialBookingDialog` pattern).

## Backend endpoint

`POST /api/leads/ios-waitlist`

**Request body:**
```ts
{ name: string, email: string }
```

**Validation:**
- Both fields required, trimmed.
- Email matches the regex above.
- Name >= 2 chars after trim.
- Reject anything else with `400 { success: false, message }`.

**Storage (`ios_waitlist` collection):**
```ts
{
  _id: ObjectId,
  name: string,
  email: string,
  created_at: Date,
  updated_at: Date,
  status: "waiting",   // future: "notified" | "converted"
  ip_address: string,
  user_agent: string,
}
```

Upsert by email (unique index on `email`). If the same email signs up twice, update `name` and `updated_at`, leave `created_at` alone, log a "duplicate signup" event but DO NOT send the confirmation email twice.

**Side effects (fire-and-forget):**
1. `sendApplicationNotification`-style Telegram ping to ops:
   `🍎 New iOS waitlist signup: ${name} (${email})`
2. `sendIosWaitlistConfirmation(lead)` — confirmation email via Brevo.

**Response:** `200 { success: true, alreadySubscribed: boolean }`.

**Rate limiting:** reuse existing `bookingLimiter` (3 submissions per 5 minutes per IP).

## Confirmation email

`sendIosWaitlistConfirmation({ name, email })`

Same Warm Editorial style as the parent confirmation email — same logo, same yellow accent bar, same footer. Single-section body:

- **Subject:** `You're on the iPhone list | Platypus`
- **Eyebrow:** `iPhone Waitlist`
- **Headline:** `${firstName}, you're on the list.`
- **Body:** `The moment Platypus is back on the App Store, we'll send the link straight to your inbox.`
- **Cross-sell card:** `Don't want to wait? Our Android app has all the live tracking and Guardian profiles you need.` + Play Store badge.
- **Footer:** support contact.

Reuses `escapeHtml`, `LOGO_URL`, color tokens, badge constants from the parent confirmation email module. Could share helpers with `parentConfirmationEmail.js`, but for now keep both standalone — they'll evolve at different paces.

## Indexes (added to `connectDB`)

```js
await db.collection("ios_waitlist").createIndex({ email: 1 }, { unique: true });
await db.collection("ios_waitlist").createIndex({ created_at: 1 });
await db.collection("ios_waitlist").createIndex({ status: 1 });
```

## Validation + skill gates

Per Sagar's CLAUDE.md per-edit gate, the following skills will engage during implementation:

- **`feature-dev:feature-dev`** — new module, new API route, new Mongo collection.
- **`frontend-design`** — page visual direction.
- **`ui-ux-pro-max`** — form layout, color contrast, focus states, mobile rendering.
- **`claude-seo:seo-content`** — page copy review, confirmation email copy review.
- **`feature-dev:code-reviewer`** subagent — council pass on the full diff before commit.

## Acceptance

- `/ios-access` renders correctly on desktop + mobile (375 / 768 / 1440 widths).
- Form submission writes to `ios_waitlist`, fires Telegram, fires confirmation email.
- Duplicate email signup updates the existing record, doesn't double-email.
- Confirmation email renders correctly in Gmail web, Apple Mail, mobile webview.
- Council reviewer verdict = ship.

## Out of scope (deferred)

- iOS relist notification blast (manual Brevo campaign keyed on `ios_waitlist` when it happens).
- Admin dashboard for the waitlist.
- Apple device-model collection.
- A/B testing the page copy.
- Search engine indexing — `noindex` meta on the page (this is a transactional landing, not SEO content).
