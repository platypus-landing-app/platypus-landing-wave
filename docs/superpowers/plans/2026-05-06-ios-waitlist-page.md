# iOS Waitlist Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a production-grade iOS waitlist page at `/ios-access` that captures leads (name + email), persists them to MongoDB, sends ops a Telegram ping, and sends the lead a Warm-Editorial confirmation email. Linked from the parent confirmation email's iOS button.

**Architecture:** Two new frontend files (Next.js page + RHF/Zod client form), one new backend email helper, two edits to `server/server.js` (new POST endpoint + index in `connectDB`). Same Mongo + Brevo + Telegram infra as the rest of the lead capture. Confirmation email reuses brand tokens, logo URL, and badge constants from `appLinks.js` + the structure of `parentConfirmationEmail.js`.

**Tech Stack:** Next.js 15 App Router, React 18, React Hook Form + Zod, Tailwind, shadcn/ui Input/Button/Label/Form, lucide-react. Backend: Express 4, MongoDB driver, sib-api-v3-sdk (Brevo), node-telegram-bot-api.

**Testing approach:** No Vitest / Jest config in this repo. Verification via Playwright MCP against `next dev` (page UX + form validation) + `curl` against the local Express server (backend smoke test). Real Mongo dedup verified by submitting twice with the same email.

**Branch:** Work directly on `main`. (Sagar's directive: main is the only source of truth.)

**Commit author:** `Sagar Sutaria <sagar@quantalynk.com>`. No co-author trailer.

---

## File Structure

| File | Action | Responsibility |
|---|---|---|
| `client/app/ios-access/page.tsx` | **create** | Next.js server component. Page metadata (`noindex`), page chrome (header, accent bar, footer), passes nothing to the client form. |
| `client/app/ios-access/IosWaitlistForm.tsx` | **create** | Client component. RHF + Zod form (name + email), POST submit, inline success state. |
| `server/utils/iosWaitlistEmail.js` | **create** | `sendIosWaitlistConfirmation({ name, email })` — Brevo confirmation email, Warm Editorial style. |
| `server/server.js` | **modify** | Add `POST /api/leads/ios-waitlist` handler. Add `ios_waitlist` collection indexes in `connectDB`. Import the email helper. |

No new env vars. No package.json deps (RHF + Zod + lucide already installed; Brevo + Telegram already wired).

---

## Task 1: Add ios_waitlist indexes to connectDB

**Files:**
- Modify: `server/server.js` (the `connectDB` function around line 19-42)

**Why:** Index has to exist before the unique-email upsert in Task 3 will work atomically.

- [ ] **Step 1: Locate the existing index block in connectDB**

Read `server/server.js` lines 28–42. The existing block creates indexes on `partial_leads` and (added earlier today) `dog_bookings`. Append the new `ios_waitlist` indexes immediately after.

- [ ] **Step 2: Add the indexes**

In `server/server.js`, find this block:

```js
// Indexes for dog_bookings collection (dedup + cluster + funnel queries)
await db.collection("dog_bookings").createIndex({ mobile: 1 });
await db.collection("dog_bookings").createIndex({ "address.pincode": 1 });
await db.collection("dog_bookings").createIndex({ leadTemperature: 1 });
console.log("✅ Indexes ensured for dog_bookings (mobile + pincode + leadTemperature)");
```

Add directly below it:

```js
// Indexes for ios_waitlist collection
await db.collection("ios_waitlist").createIndex({ email: 1 }, { unique: true });
await db.collection("ios_waitlist").createIndex({ created_at: 1 });
await db.collection("ios_waitlist").createIndex({ status: 1 });
console.log("✅ Indexes ensured for ios_waitlist (unique email + created_at + status)");
```

- [ ] **Step 3: Verify syntax**

Run: `cd /Users/sagarsutaria/Herd/platypus-landing-wave/server && node --check server.js`
Expected: no output (syntax OK).

- [ ] **Step 4: Commit**

```bash
cd /Users/sagarsutaria/Herd/platypus-landing-wave
git add server/server.js
git commit -m "feat(server): add ios_waitlist indexes to connectDB"
```

---

## Task 2: Create the confirmation email helper

**Files:**
- Create: `server/utils/iosWaitlistEmail.js`

**Why:** Standalone module so the route handler stays readable. Reuses `appLinks.js` for badge constants. Mirrors `parentConfirmationEmail.js` visual patterns (logo, cream wrapper, yellow accent bar, table-based layout) but is single-section since it only confirms the waitlist signup.

- [ ] **Step 1: Create the file**

Write the complete content below to `/Users/sagarsutaria/Herd/platypus-landing-wave/server/utils/iosWaitlistEmail.js`:

```js
// utils/iosWaitlistEmail.js
//
// Confirmation email sent to a lead who signed up for the iPhone waitlist
// at /ios-access. Mirrors parentConfirmationEmail.js visual style (Warm
// Editorial — cream background, yellow accent bar, real Platypus logo).
//
// Hard rules:
//   - No em-dashes / en-dashes
//   - No AI-tell phrases
//   - Voice: warm, India-context, direct
//
import SibApiV3Sdk from "sib-api-v3-sdk";
import { PARENT_APP_ANDROID_URL, PLAY_STORE_BADGE_IMG } from "./appLinks.js";

const SUPPORT_EMAIL = "support@theplatypus.in";
const LOGO_URL = "https://www.theplatypus.in/logo.png";

const C = {
    cream: "#FFFCF0",
    white: "#FFFFFF",
    yellow: "#FFE135",
    blue: "#247AFD",
    ink: "#1A1A2E",
    body: "#374151",
    muted: "#6B7280",
    border: "#E9E5D0",
    footerBg: "#F5F0E0",
};

function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
    })[c]);
}

function buildHtml({ name }) {
    const firstName = (name || "").split(" ")[0] || "there";
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>You're on the iPhone list</title>
</head>
<body style="margin:0; padding:0; background-color:#f0ece0;">
<div style="max-width:600px; margin:0 auto; width:100%;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${C.cream};">

  <tr>
    <td style="padding:28px 24px 0; background-color:${C.cream};">
      <a href="https://www.theplatypus.in" style="text-decoration:none;">
        <img src="${LOGO_URL}" height="44" alt="Platypus" style="height:44px; width:auto; border:0; display:block;" />
      </a>
    </td>
  </tr>

  <tr>
    <td height="4" style="background-color:${C.yellow}; height:4px; font-size:0; line-height:0;">&nbsp;</td>
  </tr>

  <tr>
    <td style="padding:28px 24px 0; background-color:${C.cream};">
      <p style="margin:0 0 8px; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif; font-size:11px; font-weight:600; letter-spacing:0.08em; text-transform:uppercase; color:${C.muted};">iPhone Waitlist</p>
      <h1 style="margin:0 0 10px; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif; font-size:26px; font-weight:700; color:${C.ink}; line-height:1.25;">${escapeHtml(firstName)}, you're on the list.</h1>
      <p style="margin:0; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif; font-size:15px; line-height:1.6; color:${C.body};">The moment Platypus is back on the App Store, we'll send the link straight to your inbox.</p>
    </td>
  </tr>

  <tr>
    <td style="padding:24px;">
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${C.white}; border:1px solid ${C.border}; border-radius:8px;">
        <tr>
          <td style="padding:18px 20px;">
            <p style="margin:0 0 6px; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif; font-size:14px; font-weight:600; color:${C.ink};">Don't want to wait?</p>
            <p style="margin:0 0 14px; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif; font-size:14px; line-height:1.55; color:${C.body};">Our Android app is live. Track walks in real time, see your Guardian's profile, and rate every walk.</p>
            <a href="${PARENT_APP_ANDROID_URL}" style="text-decoration:none; display:inline-block;">
              <img src="${PLAY_STORE_BADGE_IMG}" height="60" alt="Get it on Google Play" style="height:60px; width:auto; border:0; display:block;" />
            </a>
          </td>
        </tr>
      </table>
    </td>
  </tr>

  <tr>
    <td style="padding:0 24px 24px;">
      <p style="margin:0; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif; font-size:13px; line-height:1.6; color:${C.body};">Questions? Reply to this email or write to <a href="mailto:${SUPPORT_EMAIL}" style="color:${C.blue}; text-decoration:none;">${SUPPORT_EMAIL}</a>.</p>
    </td>
  </tr>

  <tr>
    <td style="background-color:${C.footerBg}; padding:18px 24px; text-align:center; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif; font-size:12px; color:${C.muted};">
      Platypus is operated by Third Planet Solutions Pvt Ltd, Mumbai.
    </td>
  </tr>

</table>
</div>
</body>
</html>`;
}

function buildPlainText({ name }) {
    const firstName = (name || "").split(" ")[0] || "there";
    return [
        `${firstName}, you're on the iPhone waitlist.`,
        ``,
        `The moment Platypus is back on the App Store, we'll send the link straight to your inbox.`,
        ``,
        `Don't want to wait? Our Android app is live:`,
        `${PARENT_APP_ANDROID_URL}`,
        ``,
        `Questions? Reply to this email or write to ${SUPPORT_EMAIL}.`,
        ``,
        `Platypus | Third Planet Solutions Pvt Ltd | Mumbai`,
    ].join("\n");
}

/**
 * Send iOS waitlist confirmation email. Fire-and-forget. Does not throw on
 * send failure — logs and returns a status object so the route stays
 * resilient.
 *
 * @param {Object} lead
 * @param {string} lead.name
 * @param {string} lead.email
 */
export async function sendIosWaitlistConfirmation({ name, email }) {
    if (!email) {
        console.warn("sendIosWaitlistConfirmation: no email, skipping");
        return { success: false, reason: "no_email" };
    }
    if (!process.env.BREVO_API_KEY || !process.env.BREVO_SENDER_EMAIL) {
        console.warn("sendIosWaitlistConfirmation: Brevo not configured, skipping");
        return { success: false, reason: "brevo_not_configured" };
    }

    try {
        const defaultClient = SibApiV3Sdk.ApiClient.instance;
        defaultClient.authentications["api-key"].apiKey = process.env.BREVO_API_KEY;
        const apiInstance = new SibApiV3Sdk.TransactionalEmailsApi();

        const sendSmtpEmail = {
            sender: { email: process.env.BREVO_SENDER_EMAIL, name: "Platypus" },
            to: [{ email, name: name || undefined }],
            replyTo: { email: SUPPORT_EMAIL, name: "Platypus Support" },
            subject: `You're on the iPhone list | Platypus`,
            htmlContent: buildHtml({ name }),
            textContent: buildPlainText({ name }),
        };

        await apiInstance.sendTransacEmail(sendSmtpEmail);
        console.log(`✅ iOS waitlist confirmation sent to ${email}`);
        return { success: true };
    } catch (err) {
        console.error("sendIosWaitlistConfirmation: send failed:", err?.message || err);
        return { success: false, error: err?.message };
    }
}
```

- [ ] **Step 2: Verify syntax**

Run: `cd /Users/sagarsutaria/Herd/platypus-landing-wave/server && node --check utils/iosWaitlistEmail.js`
Expected: no output.

- [ ] **Step 3: Commit**

```bash
cd /Users/sagarsutaria/Herd/platypus-landing-wave
git add server/utils/iosWaitlistEmail.js
git commit -m "feat(server): add iOS waitlist confirmation email helper"
```

---

## Task 3: Add POST /api/leads/ios-waitlist endpoint

**Files:**
- Modify: `server/server.js` (add new endpoint, import the email helper, also add a Telegram helper inline that uses the existing bot — same pattern as `whatsappStub.js`)

**Why:** The form needs a backend to submit to. Validation, dedup, persistence, side effects.

- [ ] **Step 1: Add the import**

In `server/server.js`, find this existing import block:

```js
import { sendBookingNotification, sendPartialLeadNotification, sendTestNotification, sendApplicationNotification } from "./utils/telegram.js";
import { deriveLeadTemperature } from "./utils/leadTemperature.js";
import { sendWhatsAppLikeNotification } from "./utils/whatsappStub.js";
import { sendLeadConfirmationToParent } from "./utils/parentConfirmationEmail.js";
```

Add directly below:

```js
import { sendIosWaitlistConfirmation } from "./utils/iosWaitlistEmail.js";
```

- [ ] **Step 2: Add the endpoint**

Find the existing `app.patch("/api/leads/:id/enrichment", ...)` handler. Add the new endpoint **directly before** it (so all `/api/leads/*` handlers are grouped):

```js
// --- iOS Waitlist Signup ---
app.post("/api/leads/ios-waitlist", bookingLimiter, async (req, res) => {
    try {
        const name = (req.body.name || "").trim();
        const email = (req.body.email || "").trim().toLowerCase();

        if (!name || name.length < 2) {
            return res.status(400).json({ success: false, message: "Name is required." });
        }
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!email || !emailRegex.test(email)) {
            return res.status(400).json({ success: false, message: "Enter a valid email." });
        }

        const now = new Date();
        const ip = req.ip || req.headers["x-forwarded-for"] || "unknown";
        const userAgent = req.headers["user-agent"] || "unknown";

        const existing = await db.collection("ios_waitlist").findOne({ email });

        if (existing) {
            // Update name + updated_at, keep created_at, do NOT re-send email
            await db.collection("ios_waitlist").updateOne(
                { email },
                { $set: { name, updated_at: now, ip_address: ip, user_agent: userAgent } }
            );
            console.log(`ℹ️ iOS waitlist duplicate signup: ${email}`);
            return res.status(200).json({ success: true, alreadySubscribed: true });
        }

        await db.collection("ios_waitlist").insertOne({
            name,
            email,
            status: "waiting",
            created_at: now,
            updated_at: now,
            ip_address: ip,
            user_agent: userAgent,
        });
        console.log(`✅ iOS waitlist signup: ${email}`);

        // Telegram ping to ops (fire-and-forget)
        sendApplicationNotification({
            type: "ios_waitlist",
            name,
            email,
            phone: "",
            message: `🍎 New iOS waitlist signup: ${name} (${email})`,
        }).catch((err) => {
            console.error("⚠️  Telegram ping failed (non-critical):", err.message);
        });

        // Confirmation email to lead (fire-and-forget)
        sendIosWaitlistConfirmation({ name, email }).catch((err) => {
            console.error("⚠️  iOS waitlist confirmation email failed (non-critical):", err.message);
        });

        return res.status(200).json({ success: true, alreadySubscribed: false });
    } catch (err) {
        console.error("❌ POST /api/leads/ios-waitlist error:", err);
        return res.status(500).json({ success: false, message: "Something went wrong. Please try again." });
    }
});
```

**Note on `sendApplicationNotification`:** the existing telegram.js exports it. Read its signature to confirm it accepts a generic `{type, name, email, phone, message}` shape. If the actual signature differs (e.g., it expects a specific `application` shape), use `bot.sendMessage` directly via a small inline helper or extend telegram.js. Check `server/utils/telegram.js` lines 144 onward before relying on the call shape.

If `sendApplicationNotification` doesn't accept the shape above, fallback: use the existing `sendBookingNotification`-style direct bot.sendMessage. Add this import + helper to server.js instead of relying on the application export:

```js
import TelegramBot from "node-telegram-bot-api";

let _iosTgBot;
function getIosTgBot() {
    if (_iosTgBot !== undefined) return _iosTgBot;
    const token = process.env.TELEGRAM_BOT_TOKEN;
    _iosTgBot = token ? new TelegramBot(token, { polling: false }) : null;
    return _iosTgBot;
}

async function pingIosWaitlistTelegram({ name, email }) {
    const bot = getIosTgBot();
    const chatId = process.env.TELEGRAM_CHAT_ID;
    if (!bot || !chatId) {
        console.log("ℹ️  iOS waitlist Telegram skipped (not configured)");
        return;
    }
    const msg = `🍎 *New iOS waitlist signup*\nName: ${name}\nEmail: ${email}\nTime: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`;
    try {
        await bot.sendMessage(chatId, msg, { parse_mode: "Markdown" });
    } catch (err) {
        console.error("iOS waitlist telegram error:", err.message);
    }
}
```

Then in the handler use `pingIosWaitlistTelegram({name, email}).catch(...)` instead of `sendApplicationNotification`.

**Implementer decision:** check telegram.js first, use the existing `sendApplicationNotification` if its shape works, else add the inline helper above.

- [ ] **Step 3: Verify syntax**

Run: `cd /Users/sagarsutaria/Herd/platypus-landing-wave/server && node --check server.js`
Expected: no output.

- [ ] **Step 4: Smoke-test the endpoint**

Start the server in dev:

```bash
cd /Users/sagarsutaria/Herd/platypus-landing-wave/server && node server.js &
SERVER_PID=$!
sleep 3
```

Test happy path:

```bash
curl -s -X POST http://localhost:3000/api/leads/ios-waitlist \
  -H "Content-Type: application/json" \
  -d '{"name":"Test User","email":"test+ios@example.com"}'
```

Expected: `{"success":true,"alreadySubscribed":false}` and a log line `✅ iOS waitlist signup: test+ios@example.com`.

Test duplicate:

```bash
curl -s -X POST http://localhost:3000/api/leads/ios-waitlist \
  -H "Content-Type: application/json" \
  -d '{"name":"Test User Updated","email":"test+ios@example.com"}'
```

Expected: `{"success":true,"alreadySubscribed":true}` and a log line `ℹ️ iOS waitlist duplicate signup: test+ios@example.com`. Mongo confirm: `mongosh --eval 'db.getSiblingDB("platypus").ios_waitlist.findOne({email:"test+ios@example.com"})'` shows `name: "Test User Updated"`.

Test invalid email:

```bash
curl -s -X POST http://localhost:3000/api/leads/ios-waitlist \
  -H "Content-Type: application/json" \
  -d '{"name":"X","email":"not-an-email"}'
```

Expected: `400 {"success":false,"message":"..."}`.

Stop the server: `kill $SERVER_PID`.

- [ ] **Step 5: Commit**

```bash
cd /Users/sagarsutaria/Herd/platypus-landing-wave
git add server/server.js
git commit -m "feat(server): add POST /api/leads/ios-waitlist endpoint"
```

---

## Task 4: Create the IosWaitlistForm client component

**Files:**
- Create: `client/app/ios-access/IosWaitlistForm.tsx`

**Why:** Form lives in its own client component so the page itself stays a server component (better for SEO/CWV; the page has `noindex` but the pattern is good hygiene).

- [ ] **Step 1: Create the file**

Write the complete content below to `/Users/sagarsutaria/Herd/platypus-landing-wave/client/app/ios-access/IosWaitlistForm.tsx`:

```tsx
"use client";

import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const Schema = z.object({
    name: z.string().min(2, "Name is too short"),
    email: z.string().email("Enter a valid email"),
});
type FormValues = z.infer<typeof Schema>;

const STORAGE_KEY = "iosWaitlistDraft";

const IosWaitlistForm: React.FC = () => {
    const [submitted, setSubmitted] = React.useState(false);
    const [serverError, setServerError] = React.useState<string | null>(null);

    const form = useForm<FormValues>({
        resolver: zodResolver(Schema),
        defaultValues: { name: "", email: "" },
        mode: "onChange",
    });

    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting },
        watch,
        reset,
    } = form;

    // Auto-save draft to localStorage so an accidental refresh doesn't lose input
    const values = watch();
    React.useEffect(() => {
        const t = setTimeout(() => {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
            } catch {
                // localStorage may be unavailable (Safari private mode); silently skip
            }
        }, 500);
        return () => clearTimeout(t);
    }, [values]);

    React.useEffect(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed && typeof parsed === "object") {
                    reset(parsed);
                }
            }
        } catch {
            // ignore
        }
    }, [reset]);

    async function onSubmit(data: FormValues) {
        setServerError(null);
        try {
            const res = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_API_URL}/leads/ios-waitlist`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(data),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json?.success) {
                throw new Error(json?.message || "Something went wrong. Please try again.");
            }
            setSubmitted(true);
            try {
                localStorage.removeItem(STORAGE_KEY);
            } catch {
                // ignore
            }
        } catch (err: unknown) {
            setServerError(err instanceof Error ? err.message : "Please try again.");
        }
    }

    if (submitted) {
        return (
            <div className="rounded-lg border border-input bg-background p-6 text-center">
                <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-green-50">
                    <Check className="h-5 w-5 text-green-600" />
                </div>
                <h2 className="text-lg font-semibold text-foreground">You&apos;re on the list.</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                    Watch your inbox. We&apos;ll send the App Store link the moment iOS is back.
                </p>
            </div>
        );
    }

    return (
        <form onSubmit={handleSubmit(onSubmit)} className="rounded-lg border border-input bg-background p-6 space-y-4">
            <div className="space-y-1.5">
                <Label htmlFor="ios-name">Name</Label>
                <Input
                    id="ios-name"
                    autoComplete="name"
                    placeholder="e.g., Sneha Pandey"
                    {...register("name")}
                />
                {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
            </div>
            <div className="space-y-1.5">
                <Label htmlFor="ios-email">Email</Label>
                <Input
                    id="ios-email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    {...register("email")}
                />
                {errors.email && <p className="text-sm text-destructive">{errors.email.message}</p>}
            </div>
            {serverError && (
                <p className="text-sm text-destructive" role="alert">
                    {serverError}
                </p>
            )}
            <Button
                type="submit"
                disabled={isSubmitting}
                className="w-full bg-[#247AFD] hover:bg-[#1A5BC4] text-white font-semibold"
            >
                {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {isSubmitting ? "Adding you..." : "Notify me on iPhone"}
            </Button>
        </form>
    );
};

export default IosWaitlistForm;
```

- [ ] **Step 2: Verify type-check**

Run: `cd /Users/sagarsutaria/Herd/platypus-landing-wave/client && bunx tsc --noEmit 2>&1 | grep -E "ios-access|IosWaitlistForm"`
Expected: no output (no errors specific to this file).

- [ ] **Step 3: Commit**

```bash
cd /Users/sagarsutaria/Herd/platypus-landing-wave
git add client/app/ios-access/IosWaitlistForm.tsx
git commit -m "feat(ios-access): add IosWaitlistForm client component"
```

---

## Task 5: Create the page

**Files:**
- Create: `client/app/ios-access/page.tsx`

**Why:** The Next.js server component that wraps the form, sets metadata, and renders the page chrome (header, accent bar, hero, reassurance card, footer).

- [ ] **Step 1: Create the file**

Write the complete content below to `/Users/sagarsutaria/Herd/platypus-landing-wave/client/app/ios-access/page.tsx`:

```tsx
import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import IosWaitlistForm from "./IosWaitlistForm";

export const metadata: Metadata = {
    title: "iPhone app coming back soon | Platypus",
    description:
        "We're getting Platypus back on the App Store. Drop your email and we'll send the link the moment iOS is relisted.",
    robots: { index: false, follow: false },
};

const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=in.theplatypus.parent";
const PLAY_BADGE_URL =
    "https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png";

export default function IosAccessPage() {
    return (
        <main className="min-h-screen bg-[#FFFCF0]">
            {/* Header */}
            <header className="px-6 pt-7 pb-0">
                <div className="mx-auto max-w-2xl">
                    <Link href="/" aria-label="Platypus home">
                        <Image
                            src="/logo.png"
                            alt="Platypus"
                            width={140}
                            height={44}
                            priority
                            className="h-11 w-auto"
                        />
                    </Link>
                </div>
            </header>

            {/* Yellow accent bar */}
            <div className="mt-6 h-1 w-full bg-[#FFE135]" aria-hidden="true" />

            {/* Hero */}
            <section className="px-6 pt-10 pb-2">
                <div className="mx-auto max-w-2xl">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                        iPhone app
                    </p>
                    <h1 className="mt-2 text-3xl md:text-4xl font-bold text-[#1A1A2E] leading-tight">
                        We&apos;re getting Platypus back on the App Store.
                    </h1>
                    <p className="mt-3 text-base md:text-lg text-[#374151] leading-relaxed">
                        Drop your email. The moment iOS is relisted, we&apos;ll send the App Store link
                        straight to your inbox.
                    </p>
                </div>
            </section>

            {/* Form */}
            <section className="px-6 py-8">
                <div className="mx-auto max-w-2xl">
                    <IosWaitlistForm />
                </div>
            </section>

            {/* Reassurance: Android cross-sell */}
            <section className="px-6 pb-10">
                <div className="mx-auto max-w-2xl">
                    <div className="rounded-lg border border-[#E9E5D0] bg-white p-6">
                        <p className="text-sm font-semibold text-[#1A1A2E]">While you wait</p>
                        <p className="mt-1 text-sm text-[#374151] leading-relaxed">
                            Our Android app is live. Track walks in real time, see your Guardian&apos;s
                            profile, and rate every walk.
                        </p>
                        <a
                            href={PLAY_STORE_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-4 inline-block"
                        >
                            <img
                                src={PLAY_BADGE_URL}
                                alt="Get it on Google Play"
                                className="h-[60px] w-auto"
                            />
                        </a>
                    </div>
                </div>
            </section>

            {/* Footer line */}
            <footer className="px-6 pb-12">
                <div className="mx-auto max-w-2xl">
                    <p className="text-sm text-[#6B7280]">
                        Questions? Email{" "}
                        <a href="mailto:support@theplatypus.in" className="text-[#247AFD] hover:underline">
                            support@theplatypus.in
                        </a>
                        .
                    </p>
                </div>
            </footer>
        </main>
    );
}
```

- [ ] **Step 2: Verify build**

Run: `cd /Users/sagarsutaria/Herd/platypus-landing-wave/client && bun run build 2>&1 | tail -20`
Expected: build completes, route `/ios-access` listed in the route map.

- [ ] **Step 3: Type-check (filtered to new files)**

Run: `cd /Users/sagarsutaria/Herd/platypus-landing-wave/client && bunx tsc --noEmit 2>&1 | grep -E "ios-access"`
Expected: no output.

- [ ] **Step 4: Commit**

```bash
cd /Users/sagarsutaria/Herd/platypus-landing-wave
git add client/app/ios-access/page.tsx
git commit -m "feat(ios-access): add /ios-access waitlist page"
```

---

## Task 6: Browser verification via Playwright MCP

**Why:** No persistent test infra. End-to-end smoke against `next dev`.

- [ ] **Step 1: Start dev environment**

Two shells:

```bash
# Shell 1 - backend
cd /Users/sagarsutaria/Herd/platypus-landing-wave/server && node server.js
```

```bash
# Shell 2 - frontend
cd /Users/sagarsutaria/Herd/platypus-landing-wave/client && bun run dev
```

Wait for both to be ready (`Server running on http://localhost:3000` for backend; `✓ Ready in ...ms` for frontend on 3000 — note: frontend will likely take port 3001 since backend grabbed 3000; check the dev log).

Adjust `NEXT_PUBLIC_BACKEND_API_URL` to point at the actual backend port if needed.

- [ ] **Step 2: Run smoke checklist via Playwright MCP**

Use `mcp__plugin_playwright_playwright__browser_*` tools:

1. `browser_navigate` → `http://localhost:3001/ios-access` (use the actual frontend port from Step 1)
2. Verify: Platypus logo visible, yellow accent bar visible, headline reads exactly `We're getting Platypus back on the App Store.`, form has Name + Email fields, CTA reads `Notify me on iPhone`, "While you wait" card visible with Google Play badge.
3. Click `Notify me on iPhone` with empty fields → both inline error messages appear (`Name is too short` / `Enter a valid email`).
4. Fill Name = `Smoke Test`, Email = `smoke-test@example.com`. Click submit.
5. Verify: button shows spinner + "Adding you...", then success state replaces form: green check + `You're on the list.` + `Watch your inbox.`.
6. `mongosh --eval 'db.getSiblingDB("platypus").ios_waitlist.findOne({email:"smoke-test@example.com"})'` → confirms record with `status:"waiting"`.
7. Reload the page, fill the same email + a different name → success again with the duplicate path. Mongo `name` field updates; backend log shows `duplicate signup`.
8. `browser_resize` to 390×844 (mobile). Verify: card stacks correctly, no horizontal scroll, badge image fits.

- [ ] **Step 3: Take screenshots for the spec record**

`browser_take_screenshot` at: page initial load (desktop), filled form (desktop), success state (desktop), mobile viewport. Save to `/Users/sagarsutaria/Herd/platypus-landing-wave/docs/superpowers/specs/screenshots-2026-05-06/ios-access-*.png`.

- [ ] **Step 4: Confirm confirmation email + telegram (if local env has creds)**

If `BREVO_API_KEY` and `TELEGRAM_*` are set in `server/.env`, the smoke submission should have triggered both. Check Sagar's inbox + the Telegram channel. If creds are not local, document this and rely on staging verification.

- [ ] **Step 5: Stop dev environment**

Stop both shells. Optionally clean test rows: `mongosh --eval 'db.getSiblingDB("platypus").ios_waitlist.deleteMany({email:/smoke-test/})'`.

- [ ] **Step 6: Commit screenshots**

```bash
cd /Users/sagarsutaria/Herd/platypus-landing-wave
git add docs/superpowers/specs/screenshots-2026-05-06/
git commit -m "docs(ios-access): smoke-test screenshots"
```

---

## Task 7: Council pass via feature-dev:code-reviewer

**Files:**
- All modified / created files in this plan

**Why:** Sagar's CLAUDE.md mandates a code-reviewer pass before any deploy. This is the council gate.

- [ ] **Step 1: Capture base + head SHAs**

```bash
cd /Users/sagarsutaria/Herd/platypus-landing-wave
HEAD_SHA=$(git rev-parse HEAD)
BASE_SHA=$(git rev-parse HEAD~6)  # Approximate — adjust to commit just before Task 1
echo "Reviewing $BASE_SHA..$HEAD_SHA"
```

(If commit count off, adjust `HEAD~N` to point to the commit immediately before Task 1.)

- [ ] **Step 2: Dispatch code-reviewer subagent**

Use the Agent tool with `subagent_type: feature-dev:code-reviewer`. Brief:

> Review the iOS waitlist page implementation in `/Users/sagarsutaria/Herd/platypus-landing-wave` between commits `<BASE_SHA>..<HEAD_SHA>`. Reference: `docs/superpowers/specs/2026-05-06-ios-waitlist-page-design.md` and `docs/superpowers/plans/2026-05-06-ios-waitlist-page.md`.
>
> Specifically check:
>   1. Spec coverage — every section of the design spec maps to working code.
>   2. No em-dashes / AI-tell phrases in any user-facing copy (page, form, success message, confirmation email).
>   3. Real Platypus logo via `<Image>` / `<img>`, not typeset.
>   4. Real Google Play badge image (not bare colored rectangle).
>   5. Backend dedup logic correct: same email twice updates name + updated_at, does NOT re-send confirmation email.
>   6. Email validation regex on both client and server.
>   7. Brevo + Telegram side effects fire-and-forget (don't fail the request if they error).
>   8. Page is `noindex` (transactional landing, not SEO content).
>   9. Mobile-first layout correctness.
>   10. Verdict: ship | revise | reject.

Wait for verdict.

- [ ] **Step 3: Address findings**

If verdict = revise: fix issues, commit per concern, re-dispatch reviewer until ship.
If verdict = reject: escalate to Sagar.

- [ ] **Step 4: Final build + lint**

```bash
cd /Users/sagarsutaria/Herd/platypus-landing-wave/client
bun run build 2>&1 | tail -5
bunx tsc --noEmit 2>&1 | grep -E "ios-access" | wc -l   # expect 0
```

- [ ] **Step 5: Push to origin/main**

```bash
cd /Users/sagarsutaria/Herd/platypus-landing-wave
git push origin main
```

---

## Task 8: Trigger redeploy + live verify

**Why:** Code is on `origin/main`; server still runs the previous build. Trigger the redeploy script (now with auto-CF-purge from earlier work).

- [ ] **Step 1: Kick off redeploy**

```bash
ssh quantalynk-new "cd /opt/platypus/landing-page && nohup bash -c 'yes y | bash ./redeploy-platypus-walk-landing.sh --force main' > /opt/platypus/landing-page/deploy-$(date -u +%Y-%m-%d-iosaccess).log 2>&1 < /dev/null & echo started"
```

- [ ] **Step 2: Watch the deploy log**

Use `Monitor` to stream key events. Watch for `Cloudflare cache purged` (auto-purge wired earlier) and `Deployment completed successfully`.

- [ ] **Step 3: Live smoke**

Via Playwright MCP, visit `https://www.theplatypus.in/ios-access`. Repeat steps 2–5 of Task 6 against live. Verify:
- Page renders with logo + accent bar + form.
- Submit with a real test email lands in production Mongo (`mongosh` on the server: `db.ios_waitlist.findOne({email:"<test>"})`).
- Confirmation email arrives in the test inbox.
- Telegram ping fires in the ops channel.

- [ ] **Step 4: Done**

Update `session_tracker.md` with a 2-line entry referencing the spec + plan. Mark all tasks complete in the controller's TodoWrite.

---

## Self-Review

**Spec coverage:**
- Page layout (logo, accent bar, eyebrow, headline, subhead, form, reassurance, footer) → Task 5
- Form fields (name + email, validation, success state, draft autosave) → Task 4
- Backend endpoint (validation, dedup, persistence, Telegram, confirmation email, rate limit) → Task 3
- Confirmation email (Warm Editorial style, Android cross-sell card, footer) → Task 2
- Indexes (unique email, created_at, status) → Task 1
- Page metadata `noindex` → Task 5
- Brand tokens (cream, yellow, blue, ink, body, border, footerBg) → Tasks 2, 5
- Voice rules (no em-dashes, no AI-tells) → Tasks 2, 4, 5; verified by Task 7 reviewer
- Acceptance (page renders, dedup behavior, mobile, council ship) → Tasks 6, 7

**Placeholder scan:** No `TBD` / `TODO` / `implement later`. Task 3 has a documented branch (`use sendApplicationNotification if shape works, else inline pingIosWaitlistTelegram`) but with full code for both paths. Acceptable — that's a real implementer decision, not a placeholder.

**Type consistency:** `name`, `email`, `status` field names consistent across client schema, backend handler, Mongo doc, email helper. `firstName` derivation identical in `parentConfirmationEmail.js` and `iosWaitlistEmail.js`. No drift.

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-05-06-ios-waitlist-page.md`. Two execution options:

**1. Subagent-Driven (recommended)** — I dispatch a fresh subagent per task with skill gates, review between tasks, fast iteration. Best when each task should produce a clean independent commit.

**2. Inline Execution** — Execute tasks sequentially in this session using `superpowers:executing-plans`. Slower but everything stays in this conversation for live steering.

Recommend **Inline Execution** for this scope — only 8 tasks, code is fully specified, no parallelism wins. Subagent overhead is more than the per-task work for tasks this small. Confirm and I move into the next skill.
