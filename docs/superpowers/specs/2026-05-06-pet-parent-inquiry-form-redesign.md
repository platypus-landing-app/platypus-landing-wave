# Pet Parent Inquiry Form — Redesign Spec

**Date:** 2026-05-06
**Source:** `Platypus Guardians – Pet Parent Inquiry Form.docx` (Sections 1–8 + GTM 1–4)
**Target:** `client/src/components/booking/TrialBookingDialog.tsx` and `server/routes/bookingRoute.js`
**Live URL:** https://theplatypus.in/

## Goal

Replace the current 3-step trial booking modal with an enriched, two-stage lead capture flow that:

1. Captures **structured location data** (flat / building, address line, landmark, area, city, pincode, lat/lng) — currently only a flat string is persisted.
2. Adds the dog and walk-preference fields the docx mandates: gender, weight, behavior chips, multi-select time slots, walks/day, duration, current situation.
3. Implements **Progressive Form Strategy** — Sections 1–3 + Section 8 consent submit as the primary lead; Sections 4–7 (service interest, behavior insights, commitment, launch offer) unlock as a post-submit "almost done" enrichment screen on the same modal.
4. Adds **Hot/Warm/Cold** lead temperature derivation server-side based on `preferredDate`.
5. Adds a **WhatsApp-template post-submit notification** — stubbed via existing Telegram util until a real WhatsApp Business provider is wired.

## Non-Goals

- WhatsApp Business API provider selection and onboarding (Wati / AiSensy / 360Dialog / Twilio). Stubbed to Telegram for now.
- Cluster-intelligence dashboard (GTM 4) — pincode is captured and persisted; downstream BI is out of scope.
- Backfilling historical `partial_leads` documents to the new schema. New documents only.
- Replacing `Contact.tsx` (template stub, unused on live).
- Mockup-first sign-off via HTML mockups — this repo doesn't follow the `platypus-platform` mockup convention. Spec + dev-server screenshots stand in.

## Architecture

```
TrialBookingDialog (orchestrator)
├── Step 1 — PetParentDetails
│   ├── Full name
│   ├── Mobile + Firebase OTP (existing flow)
│   ├── WhatsApp checkbox (existing)
│   ├── Email (optional)
│   └── AddressFields (new composite)
│       ├── AddressAutocomplete (existing, enhanced to expose lat/lng + pincode)
│       ├── Flat / Building / House no. (manual, required)
│       ├── Landmark (optional)
│       └── Detected City + Pincode (read-only chips, editable on click)
├── Step 2 — DogDetails (per dog, useFieldArray)
│   ├── Name, breed, age (existing)
│   ├── Gender (Male / Female radio)
│   ├── Weight kg (number)
│   ├── BehaviorChips
│   │   ├── Friendly with strangers (Yes / No / Sometimes)
│   │   ├── Aggressive (Yes / No)
│   │   ├── Leash trained (Yes / No)
│   │   └── Vaccinated (Yes / No)  ← migrates from form-level vaccinationsUpToDate
│   └── Medical conditions / allergies (textarea)
├── Step 3 — WalkPreferences + Consent
│   ├── Preferred start date (existing)
│   ├── Walks per day (segmented: 1 / 2 / 3 / Custom; Custom reveals a number input, validated 4–10)
│   ├── Time slots (multi-select chips: Morning 6 to 10 AM, Afternoon 12 to 3 PM, Evening 4 to 7 PM, Night 7 to 10 PM)
│   ├── Duration per walk (30 min / 60 min)
│   ├── Current situation (no walker / unsatisfied / exploring)
│   ├── Supervise handover (existing, kept)
│   ├── Contact consent (call/WhatsApp) — required
│   └── Accuracy confirmation — required
└── Stage 2 — EnrichmentScreen (post-submit, same modal)
    ├── Service interest chips (grooming / sitting / training / vet / Infinity collar)
    ├── Triggers (textarea)
    ├── Walker notes (textarea)
    ├── Commitment type (monthly / trial / on-demand)
    ├── Launch offer card (Mumbai-only ₹499 hook copy; if pincode is out-of-area the card swaps to "We'll launch in your area soon" with notify CTA)
    └── Notify-on-launch checkbox (auto-checked + disabled when out-of-area to make the soft commitment unmistakable)
```

## Data flow

**Stage 1 submit** (POST `/bookings/save-send-booking-email`):

1. Frontend posts full form including new structured `address.*` and per-dog behavior fields.
2. Backend validates, derives `leadTemperature` (`hot` ≤ 3 days, `warm` ≤ 14 days, `cold` else / "exploring"), persists to `partial_leads`, sends Brevo email + Telegram notification + WhatsApp-template-style notification (Telegram stub).
3. Frontend transitions modal to `EnrichmentScreen`. Lead is already saved — closing here is fine.

**Stage 2 submit** (PATCH `/leads/:leadId/enrichment` — new endpoint):

1. Frontend posts enrichment fields + `leadId` returned from stage 1.
2. Backend updates `partial_leads` doc with `enrichment.*` and `enrichment_completed_at`.
3. Frontend shows success state, closes modal. Optional — closing without submitting enrichment is success.

## Schema changes (`partial_leads` MongoDB)

```js
{
  // existing
  fullName, phone, email, whatsappEnabled, status, created_at, updated_at,
  dogs: [{ name, breed, breedOther, age, specialNotes }],
  preferredDate, timeSlot,  // timeSlot will be migrated to timeSlots[] (array)
  location,                  // flat string — kept for back-compat, now also has structured below
  vaccinationsUpToDate, superviseHandover,

  // new — Stage 1
  address: {
    houseFlat: string,        // required, manual
    addressLine: string,      // from Google Places formatted_address
    landmark: string?,
    area: string,             // sublocality / neighborhood
    city: string,             // Mumbai / Navi Mumbai / Thane
    pincode: string,
    lat: number?,
    lng: number?,
  },
  dogs: [{
    ...existing,
    gender: 'male' | 'female',
    weightKg: number?,
    friendlyWithStrangers: 'yes' | 'no' | 'sometimes',
    aggressive: 'yes' | 'no',
    leashTrained: 'yes' | 'no',
    vaccinated: 'yes' | 'no',     // replaces form-level vaccinationsUpToDate going forward
    medicalConditions: string?,
  }],
  walksPerDay: 1 | 2 | 3 | 'custom',
  walksPerDayCustom: number?,
  timeSlots: ('morning' | 'afternoon' | 'evening' | 'night')[],  // replaces single timeSlot
  durationMinutes: 30 | 60,
  currentSituation: 'no_walker' | 'unsatisfied' | 'exploring',
  contactConsent: boolean,
  accuracyConfirmed: boolean,
  leadTemperature: 'hot' | 'warm' | 'cold',  // derived server-side

  // new — Stage 2 (optional)
  enrichment: {
    serviceInterests: ('grooming' | 'sitting' | 'training' | 'vet' | 'smart_collar')[],
    triggers: string?,
    walkerNotes: string?,
    commitmentType: 'monthly' | 'trial' | 'on_demand',
    notifyOnLaunch: boolean,
  } | null,
  enrichment_completed_at: Date | null,
}
```

Indexes: existing `{phone:1}` unique, `{email:1}`, `{status:1}`, `{created_at:1}`. Add `{address.pincode:1}` and `{leadTemperature:1}` for cluster + funnel queries.

## Components — file plan

| File | Action |
|---|---|
| `client/src/components/booking/TrialBookingDialog.tsx` | **rewrite step bodies + add stage 2 view**; keep Firebase OTP + auto-save |
| `client/src/components/booking/AddressFields.tsx` | **new** — wraps `AddressAutocomplete` + adds manual flat/landmark/city/pincode |
| `client/src/components/AddressAutocomplete.tsx` | **enhance** — expose lat/lng (currently dropped), surface `pincode` reliably |
| `client/src/components/booking/DogCard.tsx` | **new** — extracted per-dog card with behavior chips |
| `client/src/components/booking/BehaviorChip.tsx` | **new** — reusable yes/no/sometimes segmented control |
| `client/src/components/booking/EnrichmentScreen.tsx` | **new** — stage 2 view rendered inside same Dialog |
| `client/src/lib/leadTemperature.ts` | **new** — shared client-side derivation for tagging UX hints |
| `client/src/lib/schemas/trialBooking.ts` | **new** — extracted Zod schemas (currently inline 1080-line file) |
| `server/routes/bookingRoute.js` | **edit** — accept new schema, derive leadTemperature, send WA-template notification |
| `server/routes/leadsRoute.js` | **edit if exists, else new** — add PATCH `/leads/:id/enrichment` |
| `server/utils/whatsappStub.js` | **new** — sends WA-template-shaped copy to Telegram for now; clean swap later |
| `server/utils/leadTemperature.js` | **new** — server-side temperature derivation |

## Validation rules

- `address.houseFlat`: required, min 1 char (Google Places never returns this in India).
- `address.pincode`: required, regex `/^\d{6}$/`.
- `address.city`: required, must be one of Mumbai / Navi Mumbai / Thane (warning, not hard block — out-of-area leads are still cold leads).
- `dogs[].vaccinated`: must be `'yes'` to allow trial submission (replaces existing `vaccinationsUpToDate` block).
- `timeSlots`: at least 1.
- `contactConsent` and `accuracyConfirmed`: must be true for stage 1 submit.

## Lead temperature derivation

```js
function deriveLeadTemperature({ preferredDate, currentSituation }) {
  if (currentSituation === 'exploring') return 'cold';
  const days = Math.ceil((new Date(preferredDate) - Date.now()) / 86400000);
  if (days <= 3) return 'hot';
  if (days <= 14) return 'warm';
  return 'cold';
}
```

## Error handling

- Address autocomplete fails to load (Maps API quota / network): autocomplete falls back to plain text input; manual flat / landmark / city / pincode still required. Form does not block.
- Stage 2 submit fails: toast error, retry button. Lead is already saved; user can close without harm.
- WhatsApp stub fails: log + Telegram-channel alert; do not surface to user. Stage 1 success is independent of notification delivery.
- Out-of-area pincode (not Mumbai/Navi Mumbai/Thane): soft warning at submit ("we're launching here soon — leaving you on the notify list"), accept lead, mark `leadTemperature: 'cold'`.

## Testing

Playwright suite in `client/e2e/` (new dir if missing):

- Happy path: complete stage 1, see enrichment screen, complete stage 2.
- Address autocomplete: select Mumbai address, verify lat/lng/pincode populated.
- Address manual fallback: type random address, fill manual flat/pincode, submit.
- Multi-dog: add 2 dogs, fill all behavior chips, submit.
- Time slot multi-select: pick morning + evening, verify both persisted.
- Stage 2 skipped: close after stage 1 submit, verify lead exists in DB without enrichment.
- Consent gating: try submit without `contactConsent` — blocked.
- Mobile viewport (390×844): verify modal scrollable, OTP input usable, chips wrap.
- OTP flow: existing tests should still pass (no regression).

## Risks

- **Form length.** Stage 1 alone is now ~18 fields across 3 steps. Auto-save (existing localStorage) mitigates; per-dog progressive reveal within step 2 keeps each dog card scannable.
- **AddressAutocomplete India coverage.** Google Places sometimes returns no `postal_code` for Indian addresses. Manual pincode field is the safety net.
- **Field migration.** `timeSlot` → `timeSlots[]` and form-level `vaccinationsUpToDate` → per-dog `vaccinated`. Backend keeps reading old field names if present (back-compat for any in-flight drafts persisted in localStorage).
- **WhatsApp stub.** Marketing claim "we'll get back within 30 mins" is real ops dependency; the stub fires Telegram-to-internal, not WA-to-user. Sagar must be aware that copy promised in stage 1 is currently a manual ops follow-up, not automated WA delivery.

## Out of scope (deferred)

- Real WhatsApp provider integration.
- Admin dashboard view of stage 2 enrichment.
- Heatmap / cluster visualization from pincode data.
- Backfill of legacy `partial_leads` records.
- Email template redesign for the new fields.

## Acceptance

- All Section 1–8 fields from docx land in the form, validated and persisted.
- Stage 1 submit creates a `partial_leads` doc with structured `address.*`, `leadTemperature`, and complete dog/walk fields.
- Stage 2 submit (when completed) updates the same doc with `enrichment.*`.
- Playwright suite passes on Chromium + mobile viewport.
- Live verification on staging URL before production cut-over.
