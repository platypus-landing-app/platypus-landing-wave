# Pet Parent Inquiry Form Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the 3-step `TrialBookingDialog` with a two-stage lead-capture flow that captures structured address data, expanded dog/walk fields, and post-submit enrichment per `docs/superpowers/specs/2026-05-06-pet-parent-inquiry-form-redesign.md`.

**Architecture:** Frontend gets new composable components (`AddressFields`, `BehaviorChip`, `DogCard`, `EnrichmentScreen`) wired into a refactored `TrialBookingDialog`. Backend extends `partial_leads` schema, adds server-side lead-temperature derivation, and a new PATCH endpoint for stage 2 enrichment. WhatsApp post-submit notification is stubbed via the existing Telegram util until a real WA Business provider is wired.

**Tech Stack:** Next.js 15 + React 18, React Hook Form + Zod, shadcn/ui (Radix), Tailwind, Google Places JS API. Server: Express, MongoDB (`partial_leads`), Brevo (Sendinblue), Firebase Admin SDK, Telegram bot.

**Testing approach:** No Vitest / Jest / Playwright config exists in this repo. Verification uses the Playwright MCP (`mcp__plugin_playwright_playwright__browser_*`) against `next dev` running on `:3000` plus the Express server on `:4000`. Each task has a verification step rather than a TDD failing-test step. Smoke checklist lives in Task 13.

**Branch:** `migration-snapshot-2026-04-25` (current). Cut a fresh branch `feat/inquiry-form-redesign` before starting Task 1.

**Commit author:** `Sagar Sutaria <sagar@quantalynk.com>`. No co-author line.

---

## File Structure

| File | Action | Responsibility |
|---|---|---|
| `client/src/lib/schemas/trialBooking.ts` | **create** | All Zod schemas for the form, exported. Single source of truth. |
| `client/src/lib/leadTemperature.ts` | **create** | Client-side temperature derivation for hint UI. |
| `client/src/components/AddressAutocomplete.tsx` | **modify** | Expose `lat`, `lng`, `pincode` reliably; widen `SelectedAddress`. |
| `client/src/components/booking/AddressFields.tsx` | **create** | Composite: autocomplete + manual flat + landmark + editable city/pincode. |
| `client/src/components/booking/BehaviorChip.tsx` | **create** | Reusable yes/no/sometimes segmented control. |
| `client/src/components/booking/DogCard.tsx` | **create** | Per-dog card with all new fields (gender, weight, behavior chips, medical). |
| `client/src/components/booking/EnrichmentScreen.tsx` | **create** | Stage 2 view rendered inside `TrialBookingDialog`. |
| `client/src/components/booking/TrialBookingDialog.tsx` | **rewrite** | Orchestrates 3 steps + stage 2; uses new components and schemas. |
| `server/utils/leadTemperature.js` | **create** | Server-side hot/warm/cold derivation. |
| `server/utils/whatsappStub.js` | **create** | Telegram-shaped WA-template notification; clean swap point. |
| `server/routes/bookingRoute.js` | **modify** | Accept new payload shape; derive temperature; persist structured address; fire WA stub. |
| `server/routes/leadsRoute.js` | **create or modify** | New PATCH `/leads/:id/enrichment`. |
| `server/server.js` | **modify** | Mount new leads route; add new indexes on startup. |

---

## Task 1: Extract Zod schemas to shared file

**Files:**
- Create: `client/src/lib/schemas/trialBooking.ts`
- Modify: `client/src/components/booking/TrialBookingDialog.tsx:102-145` (remove inline schemas, import)

**Why:** `TrialBookingDialog` is 1080 lines. Extracting the schema to its own file is a precondition for clean diffs in Tasks 5–8. No behavior change in this task.

- [ ] **Step 1: Create the new schema file**

```ts
// client/src/lib/schemas/trialBooking.ts
import { z } from "zod";

export const PINCODE_REGEX = /^\d{6}$/;
export const MUMBAI_CITIES = ["Mumbai", "Navi Mumbai", "Thane"] as const;
export type ServiceCity = typeof MUMBAI_CITIES[number] | string;

export const AddressSchema = z.object({
  houseFlat: z.string().min(1, "Flat / building / house no. is required"),
  addressLine: z.string().min(1, "Address is required"),
  landmark: z.string().optional(),
  area: z.string().optional(),
  city: z.string().min(1, "City is required"),
  pincode: z.string().regex(PINCODE_REGEX, "Enter a valid 6-digit pincode"),
  lat: z.number().optional(),
  lng: z.number().optional(),
});
export type Address = z.infer<typeof AddressSchema>;

export const TernarySchema = z.enum(["yes", "no", "sometimes"]);
export const YesNoSchema = z.enum(["yes", "no"]);

export const DogSchema = z.object({
  name: z.string().min(1, "Dog name is required"),
  breed: z.string().min(1, "Breed is required"),
  breedOther: z.string().optional(),
  age: z.preprocess(
    (v) => (v === "" || v === undefined ? undefined : Number(v)),
    z.number({ invalid_type_error: "Enter a valid age" })
      .min(0, "Age can't be negative")
      .max(30, "Please enter a valid age")
  ),
  gender: z.enum(["male", "female"], { required_error: "Select a gender" }),
  weightKg: z.preprocess(
    (v) => (v === "" || v === undefined ? undefined : Number(v)),
    z.number().min(0).max(100).optional()
  ),
  friendlyWithStrangers: TernarySchema,
  aggressive: YesNoSchema,
  leashTrained: YesNoSchema,
  vaccinated: YesNoSchema.refine((v) => v === "yes", {
    message: "Vaccinations must be up to date for a trial walk",
  }),
  medicalConditions: z.string().optional(),
}).refine((data) => {
  if (data.breed === "Other") {
    return data.breedOther && data.breedOther.trim().length > 0;
  }
  return true;
}, { message: "Please specify the breed", path: ["breedOther"] });
export type Dog = z.infer<typeof DogSchema>;

export const TIME_SLOT_VALUES = ["morning", "afternoon", "evening", "night"] as const;
export const TIME_SLOTS = [
  { value: "morning",   label: "Morning (6 AM to 10 AM)" },
  { value: "afternoon", label: "Afternoon (12 PM to 3 PM)" },
  { value: "evening",   label: "Evening (4 PM to 7 PM)" },
  { value: "night",     label: "Night (7 PM to 10 PM)" },
] as const;

export const TrialBookingSchema = z.object({
  // Section 1
  fullName: z.string().min(2, "Name is too short"),
  mobile: z.string().regex(/^\d{10}$/g, "Enter a 10-digit mobile number"),
  whatsappEnabled: z.boolean().default(true),
  email: z.string().email("Enter a valid email").optional().or(z.literal("")),
  address: AddressSchema,

  // Section 2
  dogs: z.array(DogSchema).min(1, "Please add at least one dog"),

  // Section 3
  preferredDate: z.date({ required_error: "Please select a date" }),
  walksPerDay: z.enum(["1", "2", "3", "custom"]),
  walksPerDayCustom: z.preprocess(
    (v) => (v === "" || v === undefined ? undefined : Number(v)),
    z.number().min(4).max(10).optional()
  ),
  timeSlots: z.array(z.enum(TIME_SLOT_VALUES)).min(1, "Pick at least one time slot"),
  durationMinutes: z.enum(["30", "60"]),
  currentSituation: z.enum(["no_walker", "unsatisfied", "exploring"]),
  superviseHandover: z.boolean().refine((v) => v === true, {
    message: "Please agree to supervise the first handover",
  }),

  // Section 8
  contactConsent: z.boolean().refine((v) => v === true, {
    message: "Consent to contact is required to submit",
  }),
  accuracyConfirmed: z.boolean().refine((v) => v === true, {
    message: "Please confirm details are accurate",
  }),
}).refine((data) => {
  if (data.walksPerDay === "custom") return data.walksPerDayCustom !== undefined;
  return true;
}, { message: "Enter a custom walks-per-day value", path: ["walksPerDayCustom"] });
export type TrialBookingFormValues = z.infer<typeof TrialBookingSchema>;

export const EnrichmentSchema = z.object({
  serviceInterests: z.array(
    z.enum(["grooming", "sitting", "training", "vet", "smart_collar"])
  ).default([]),
  triggers: z.string().optional(),
  walkerNotes: z.string().optional(),
  commitmentType: z.enum(["monthly", "trial", "on_demand"]).optional(),
  notifyOnLaunch: z.boolean().default(false),
});
export type EnrichmentFormValues = z.infer<typeof EnrichmentSchema>;

export const defaultTrialBookingValues: TrialBookingFormValues = {
  fullName: "",
  mobile: "",
  whatsappEnabled: true,
  email: "",
  address: {
    houseFlat: "",
    addressLine: "",
    landmark: "",
    area: "",
    city: "Mumbai",
    pincode: "",
    lat: undefined,
    lng: undefined,
  },
  dogs: [{
    name: "", breed: "", breedOther: "", age: undefined as any,
    gender: undefined as any, weightKg: undefined,
    friendlyWithStrangers: undefined as any, aggressive: undefined as any,
    leashTrained: undefined as any, vaccinated: undefined as any,
    medicalConditions: "",
  }],
  preferredDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
  walksPerDay: "1",
  walksPerDayCustom: undefined,
  timeSlots: [],
  durationMinutes: "30",
  currentSituation: "no_walker",
  superviseHandover: false,
  contactConsent: false,
  accuracyConfirmed: false,
};
```

- [ ] **Step 2: Replace inline schemas in TrialBookingDialog**

In `client/src/components/booking/TrialBookingDialog.tsx`, delete the inline `DogSchema`, `TrialBookingSchema`, `TrialBookingFormValues`, `defaultValues`, `TIME_SLOTS`, and `DOG_BREEDS` block (lines ~67–160). Replace with:

```ts
import {
  TrialBookingSchema,
  type TrialBookingFormValues,
  defaultTrialBookingValues,
} from "@/lib/schemas/trialBooking";

const DOG_BREEDS = [
  "Labrador Retriever", "Golden Retriever", "German Shepherd", "Beagle", "Pug",
  "Shih Tzu", "Pomeranian", "Indian Spitz", "Indian Pariah Dog", "Siberian Husky",
  "Rottweiler", "Dachshund", "Cavalier King Charles Spaniel", "Boxer",
  "French Bulldog", "Great Dane", "Rajapalayam", "Chippiparai", "Kombai",
  "Jonangi", "Haofa (Tangkhul Hui)", "Bakharwal Dog", "Kanni", "Rampur Greyhound",
  "Gull Terrier", "Other",
];
```

Update `useForm` call: `defaultValues: defaultTrialBookingValues`.

- [ ] **Step 3: Verify build**

Run: `cd /Users/sagarsutaria/Herd/platypus-landing-wave/client && bun run build`
Expected: Build completes with no type errors. Existing form still renders (visual check via dev server).

- [ ] **Step 4: Commit**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add \
  client/src/lib/schemas/trialBooking.ts \
  client/src/components/booking/TrialBookingDialog.tsx
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "refactor(booking): extract trial booking schemas to lib/schemas"
```

---

## Task 2: Enhance AddressAutocomplete to expose lat/lng + pincode

**Files:**
- Modify: `client/src/components/AddressAutocomplete.tsx`

**Why:** Current component drops lat/lng and inconsistently surfaces pincode. The new `AddressFields` needs them.

- [ ] **Step 1: Widen SelectedAddress type**

In `client/src/components/AddressAutocomplete.tsx`, replace the `SelectedAddress` interface:

```ts
export interface SelectedAddress {
    addressLine?: string;
    area?: string;
    city?: string;
    state?: string;
    pincode?: string;
    lat?: number;
    lng?: number;
}
```

- [ ] **Step 2: Pass lat/lng/pincode through**

In `getDetails` callback (currently lines ~103–137), update fields request and parsedAddress assembly:

```ts
placesService.current.getDetails(
    { placeId, fields: ['address_components', 'formatted_address', 'geometry'] },
    (place: any, status: any) => {
        if (status === window.google?.maps?.places?.PlacesServiceStatus?.OK && place) {
            const components = place.address_components || [];
            const parsedAddress: SelectedAddress = {
                addressLine: place.formatted_address || description,
            };
            const loc = place.geometry?.location;
            if (loc) {
                parsedAddress.lat = typeof loc.lat === 'function' ? loc.lat() : loc.lat;
                parsedAddress.lng = typeof loc.lng === 'function' ? loc.lng() : loc.lng;
            }
            components.forEach((component: any) => {
                const types = component.types;
                if (types.includes('sublocality') || types.includes('neighborhood')) {
                    parsedAddress.area = component.long_name;
                } else if (types.includes('locality')) {
                    parsedAddress.city = component.long_name;
                } else if (types.includes('administrative_area_level_1')) {
                    parsedAddress.state = component.long_name;
                } else if (types.includes('postal_code')) {
                    parsedAddress.pincode = component.long_name;
                }
            });
            setInputValue(description);
            setShowSuggestions(false);
            onSelect(parsedAddress);
        }
    }
);
```

- [ ] **Step 3: Verify build + behavior**

Run: `cd client && bun run build`
Then dev-server smoke: open dialog on `theplatypus.in` (local), type "Bandra", select a suggestion, console-log to verify `lat`, `lng`, `pincode` populate. Use Playwright MCP `browser_navigate` + `browser_evaluate` to inspect. (Visual verification only; no commit yet — proceed to Task 3.)

- [ ] **Step 4: Commit**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add client/src/components/AddressAutocomplete.tsx
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "feat(address): expose lat/lng + pincode from Google Places"
```

---

## Task 3: BehaviorChip — yes/no/sometimes segmented control

**Files:**
- Create: `client/src/components/booking/BehaviorChip.tsx`

**Why:** Section 2 has four behavior questions. Reusable segmented control keeps DogCard clean.

- [ ] **Step 1: Create the component**

```tsx
// client/src/components/booking/BehaviorChip.tsx
"use client";
import * as React from "react";
import { cn } from "@/lib/utils";

type Option = { value: string; label: string };

interface BehaviorChipProps {
  value: string | undefined;
  onChange: (next: string) => void;
  options: Option[];
  ariaLabel: string;
  className?: string;
}

const BehaviorChip: React.FC<BehaviorChipProps> = ({
  value, onChange, options, ariaLabel, className,
}) => {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn("inline-flex rounded-md border border-input p-0.5 gap-0.5", className)}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              "px-3 py-1.5 text-sm rounded-[5px] transition-colors",
              active
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
};

export const YES_NO_OPTIONS: Option[] = [
  { value: "yes", label: "Yes" },
  { value: "no",  label: "No"  },
];
export const TERNARY_OPTIONS: Option[] = [
  { value: "yes",       label: "Yes"       },
  { value: "no",        label: "No"        },
  { value: "sometimes", label: "Sometimes" },
];

export default BehaviorChip;
```

- [ ] **Step 2: Verify build**

Run: `cd client && bun run build`
Expected: clean build.

- [ ] **Step 3: Commit**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add client/src/components/booking/BehaviorChip.tsx
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "feat(booking): add BehaviorChip segmented control"
```

---

## Task 4: AddressFields composite

**Files:**
- Create: `client/src/components/booking/AddressFields.tsx`

**Why:** Section 1 mandates structured address. Wraps `AddressAutocomplete` and adds the manual flat / landmark / city / pincode fields.

- [ ] **Step 1: Create the component**

```tsx
// client/src/components/booking/AddressFields.tsx
"use client";
import * as React from "react";
import { useFormContext, Controller } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import AddressAutocomplete, { SelectedAddress } from "@/components/AddressAutocomplete";
import { MUMBAI_CITIES } from "@/lib/schemas/trialBooking";

const AddressFields: React.FC = () => {
  const { control, setValue, watch, formState: { errors } } = useFormContext();
  const address = watch("address");

  const handleAutocompleteSelect = (sel: SelectedAddress) => {
    if (sel.addressLine) setValue("address.addressLine", sel.addressLine, { shouldValidate: true });
    if (sel.area)        setValue("address.area",        sel.area,        { shouldValidate: true });
    if (sel.city)        setValue("address.city",        sel.city,        { shouldValidate: true });
    if (sel.pincode)     setValue("address.pincode",     sel.pincode,     { shouldValidate: true });
    if (sel.lat !== undefined) setValue("address.lat",   sel.lat);
    if (sel.lng !== undefined) setValue("address.lng",   sel.lng);
  };

  const addrErrs = (errors.address as any) || {};

  return (
    <div className="space-y-3">
      <div>
        <Label>Search your address *</Label>
        <Controller
          name="address.addressLine"
          control={control}
          render={({ field }) => (
            <AddressAutocomplete
              value={field.value || ""}
              onSelect={handleAutocompleteSelect}
              placeholder="Start typing your area or society..."
              className="w-full mt-1"
            />
          )}
        />
        {addrErrs.addressLine?.message && (
          <p className="text-sm text-destructive mt-1">{addrErrs.addressLine.message}</p>
        )}
      </div>

      <div>
        <Label htmlFor="address.houseFlat">Flat / Building / House no. *</Label>
        <Controller
          name="address.houseFlat"
          control={control}
          render={({ field }) => (
            <Input id="address.houseFlat" placeholder="e.g., A-1402, Lodha Park" {...field} className="mt-1" />
          )}
        />
        {addrErrs.houseFlat?.message && (
          <p className="text-sm text-destructive mt-1">{addrErrs.houseFlat.message}</p>
        )}
      </div>

      <div>
        <Label htmlFor="address.landmark">Landmark</Label>
        <Controller
          name="address.landmark"
          control={control}
          render={({ field }) => (
            <Input id="address.landmark" placeholder="Near Phoenix Marketcity" {...field} className="mt-1" />
          )}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="address.city">City *</Label>
          <Controller
            name="address.city"
            control={control}
            render={({ field }) => (
              <Select onValueChange={field.onChange} value={field.value || "Mumbai"}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MUMBAI_CITIES.map((c) => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            )}
          />
          {addrErrs.city?.message && (
            <p className="text-sm text-destructive mt-1">{addrErrs.city.message}</p>
          )}
        </div>
        <div>
          <Label htmlFor="address.pincode">Pincode *</Label>
          <Controller
            name="address.pincode"
            control={control}
            render={({ field }) => (
              <Input
                id="address.pincode"
                inputMode="numeric"
                maxLength={6}
                placeholder="400050"
                {...field}
                className="mt-1"
              />
            )}
          />
          {addrErrs.pincode?.message && (
            <p className="text-sm text-destructive mt-1">{addrErrs.pincode.message}</p>
          )}
        </div>
      </div>

      {address?.lat && address?.lng && (
        <p className="text-xs text-muted-foreground">
          Detected location pinned. We'll match you to the nearest Guardian.
        </p>
      )}
    </div>
  );
};

export default AddressFields;
```

- [ ] **Step 2: Verify build**

Run: `cd client && bun run build`. Expected clean.

- [ ] **Step 3: Commit**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add client/src/components/booking/AddressFields.tsx
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "feat(booking): add structured AddressFields composite"
```

---

## Task 5: DogCard with new fields

**Files:**
- Create: `client/src/components/booking/DogCard.tsx`

**Why:** Per-dog card extracted from inline. Adds gender, weight, behavior chips, vaccinated migrated to per-dog.

- [ ] **Step 1: Create the component**

```tsx
// client/src/components/booking/DogCard.tsx
"use client";
import * as React from "react";
import { useFormContext, Controller } from "react-hook-form";
import { Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import BehaviorChip, { YES_NO_OPTIONS, TERNARY_OPTIONS } from "./BehaviorChip";

interface DogCardProps {
  index: number;
  totalDogs: number;
  breeds: string[];
  onRemove: () => void;
}

const DogCard: React.FC<DogCardProps> = ({ index, totalDogs, breeds, onRemove }) => {
  const { control, watch, formState: { errors } } = useFormContext();
  const breedValue = watch(`dogs.${index}.breed`);
  const dogErrs = (errors.dogs as any)?.[index] || {};

  const fieldError = (key: string) => dogErrs?.[key]?.message as string | undefined;

  return (
    <div className="space-y-4 p-4 border rounded-lg bg-muted/20">
      <div className="flex items-center justify-between">
        <h4 className="font-medium text-foreground">Dog {index + 1}</h4>
        {totalDogs > 1 && (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove}
            className="text-destructive hover:text-destructive">
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>

      <div>
        <Label>Dog's Name *</Label>
        <Controller name={`dogs.${index}.name`} control={control}
          render={({ field }) => <Input placeholder="e.g., Simba" {...field} className="mt-1" />} />
        {fieldError("name") && <p className="text-sm text-destructive mt-1">{fieldError("name")}</p>}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Breed *</Label>
          <Controller name={`dogs.${index}.breed`} control={control}
            render={({ field }) => (
              <Select onValueChange={field.onChange} value={field.value}>
                <SelectTrigger className="mt-1"><SelectValue placeholder="Select breed" /></SelectTrigger>
                <SelectContent className="max-h-64">
                  {breeds.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                </SelectContent>
              </Select>
            )} />
          {fieldError("breed") && <p className="text-sm text-destructive mt-1">{fieldError("breed")}</p>}
        </div>
        <div>
          <Label>Age (years) *</Label>
          <Controller name={`dogs.${index}.age`} control={control}
            render={({ field }) => (
              <Input type="number" min="0" max="30" placeholder="3" {...field}
                className="mt-1"
                onChange={(e) => field.onChange(e.target.value ? Number(e.target.value) : undefined)} />
            )} />
          {fieldError("age") && <p className="text-sm text-destructive mt-1">{fieldError("age")}</p>}
        </div>
      </div>

      {breedValue === "Other" && (
        <div>
          <Label>Specify breed *</Label>
          <Controller name={`dogs.${index}.breedOther`} control={control}
            render={({ field }) => <Input placeholder="Enter breed" {...field} className="mt-1" />} />
          {fieldError("breedOther") && <p className="text-sm text-destructive mt-1">{fieldError("breedOther")}</p>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Gender *</Label>
          <Controller name={`dogs.${index}.gender`} control={control}
            render={({ field }) => (
              <BehaviorChip
                value={field.value} onChange={field.onChange}
                options={[{ value: "male", label: "Male" }, { value: "female", label: "Female" }]}
                ariaLabel="Gender" className="mt-1" />
            )} />
          {fieldError("gender") && <p className="text-sm text-destructive mt-1">{fieldError("gender")}</p>}
        </div>
        <div>
          <Label>Weight (kg)</Label>
          <Controller name={`dogs.${index}.weightKg`} control={control}
            render={({ field }) => (
              <Input type="number" min="0" max="100" placeholder="e.g., 18" {...field}
                className="mt-1"
                onChange={(e) => field.onChange(e.target.value ? Number(e.target.value) : undefined)} />
            )} />
        </div>
      </div>

      <div className="space-y-2">
        <Label>Friendly with strangers? *</Label>
        <Controller name={`dogs.${index}.friendlyWithStrangers`} control={control}
          render={({ field }) => (
            <BehaviorChip value={field.value} onChange={field.onChange}
              options={TERNARY_OPTIONS} ariaLabel="Friendly with strangers" />
          )} />
        {fieldError("friendlyWithStrangers") && (
          <p className="text-sm text-destructive">{fieldError("friendlyWithStrangers")}</p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2">
        {[
          { name: "aggressive",     label: "Shows aggression? *" },
          { name: "leashTrained",   label: "Leash trained? *"    },
          { name: "vaccinated",     label: "Vaccinated? *"       },
        ].map((q) => (
          <div key={q.name} className="space-y-2">
            <Label>{q.label}</Label>
            <Controller name={`dogs.${index}.${q.name}`} control={control}
              render={({ field }) => (
                <BehaviorChip value={field.value} onChange={field.onChange}
                  options={YES_NO_OPTIONS} ariaLabel={q.label} />
              )} />
            {fieldError(q.name) && <p className="text-sm text-destructive">{fieldError(q.name)}</p>}
          </div>
        ))}
      </div>

      <div>
        <Label>Medical conditions / allergies</Label>
        <Controller name={`dogs.${index}.medicalConditions`} control={control}
          render={({ field }) => (
            <Textarea placeholder="e.g., hip dysplasia, food allergy" rows={3} {...field} className="mt-1" />
          )} />
      </div>
    </div>
  );
};

export default DogCard;
```

- [ ] **Step 2: Verify build**

Run: `cd client && bun run build`. Expected clean.

- [ ] **Step 3: Commit**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add client/src/components/booking/DogCard.tsx
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "feat(booking): add DogCard with gender/weight/behavior chips"
```

---

## Task 6: Rewrite TrialBookingDialog Step 1 (Pet Parent Details)

**Files:**
- Modify: `client/src/components/booking/TrialBookingDialog.tsx` (Step 1 block, lines ~582–730)

**Why:** Replace single `location` text-input with `<AddressFields />`.

- [ ] **Step 1: Replace step 1 body**

Inside the `{step === 1 && (...)}` block, replace the existing fields after the OTP/email block with:

```tsx
{/* keep existing fullName, mobile + OTP, whatsappEnabled, email blocks */}

<div className="pt-4 border-t space-y-2">
  <h3 className="text-base font-semibold text-foreground">Where are you based?</h3>
  <p className="text-xs text-muted-foreground">
    We use this to match you with the nearest Guardian.
  </p>
  <AddressFields />
</div>
```

Add the import at the top:

```ts
import AddressFields from "@/components/booking/AddressFields";
```

- [ ] **Step 2: Update Step 1 trigger validation**

Change `nextStep` for step 1:

```ts
if (step === 1) {
  const isValid = await trigger([
    "fullName",
    "mobile",
    "address.houseFlat",
    "address.addressLine",
    "address.city",
    "address.pincode",
  ]);
  if (!isValid) return;
  if (!phoneVerified) {
    toast({ title: "Phone Verification Required",
            description: "Please verify your phone number to continue",
            variant: "destructive" });
    return;
  }
  setStep(step + 1);
}
```

- [ ] **Step 3: Wrap form children in FormProvider**

To use `useFormContext` from `AddressFields`/`DogCard`, replace:

```tsx
<Form {...form}>
```

with React Hook Form's `FormProvider`:

```tsx
import { FormProvider } from "react-hook-form";
// ...
<FormProvider {...form}>
  {/* existing <Form {...form}> children */}
</FormProvider>
```

(Keep the existing `<Form>` usage too if shadcn `<Form>` is just a re-export of FormProvider — verify in `client/src/components/ui/form.tsx`. If it IS a re-export, no change needed. If not, add `FormProvider` wrap.)

- [ ] **Step 4: Verify in browser via Playwright MCP**

Start dev server: `cd client && bun run dev` (run in background; port 3000).
Then via MCP: `browser_navigate` to `http://localhost:3000`, click trial booking CTA, verify:
- Step 1 renders the address block
- "Search your address" autocomplete works (type "Bandra")
- Manual flat field is required (try Next without filling — blocked)
- Pincode validation rejects "12345"
- Phone OTP flow still functions (no regression)

- [ ] **Step 5: Commit**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add client/src/components/booking/TrialBookingDialog.tsx
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "feat(booking): wire structured address into Step 1"
```

---

## Task 7: Rewrite TrialBookingDialog Step 2 (Dog Details)

**Files:**
- Modify: `client/src/components/booking/TrialBookingDialog.tsx` (Step 2 block, lines ~733–871)

**Why:** Replace the inline per-dog form with `<DogCard />` and wire the `useFieldArray` to the new schema's `defaultDog` shape.

- [ ] **Step 1: Replace step 2 body**

Inside `{step === 2 && (...)}`, replace the entire existing inline dog map with:

```tsx
<div className="space-y-6">
  <div className="flex items-center justify-between">
    <h3 className="text-lg font-semibold text-foreground">Dog Details</h3>
    {dogFields.length > 1 && (
      <span className="text-sm text-muted-foreground">
        {dogFields.length} dog{dogFields.length > 1 ? 's' : ''}
      </span>
    )}
  </div>

  {dogFields.map((field, index) => (
    <DogCard
      key={field.id}
      index={index}
      totalDogs={dogFields.length}
      breeds={DOG_BREEDS}
      onRemove={() => removeDog(index)}
    />
  ))}

  <Button
    type="button"
    variant="outline"
    onClick={addDog}
    className="w-full flex items-center gap-2"
  >
    <Plus className="h-4 w-4" />
    Add Another Dog
  </Button>
</div>
```

Add import:

```ts
import DogCard from "@/components/booking/DogCard";
```

- [ ] **Step 2: Update addDog default shape**

```ts
const addDog = () => {
  appendDog({
    name: "", breed: "", breedOther: "", age: undefined as any,
    gender: undefined as any, weightKg: undefined,
    friendlyWithStrangers: undefined as any, aggressive: undefined as any,
    leashTrained: undefined as any, vaccinated: undefined as any,
    medicalConditions: "",
  });
};
```

- [ ] **Step 3: Verify in browser**

Via Playwright MCP: navigate to step 2, verify all 9 fields render per dog. Click "Add Another Dog", verify second card appears with empty state. Try "Next" without filling vaccinated=yes — blocked with "Vaccinations must be up to date" message.

- [ ] **Step 4: Commit**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add client/src/components/booking/TrialBookingDialog.tsx
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "feat(booking): wire DogCard into Step 2"
```

---

## Task 8: Rewrite TrialBookingDialog Step 3 (Walk Preferences + Consent)

**Files:**
- Modify: `client/src/components/booking/TrialBookingDialog.tsx` (Step 3 block, lines ~875–1021)

**Why:** Replace existing step 3 with the docx-mandated fields: walks/day, multi-select time slots, duration, current situation, consent checkboxes.

- [ ] **Step 1: Replace step 3 body**

Inside `{step === 3 && (...)}`, replace fully with:

```tsx
<div className="space-y-6">
  <div>
    <h3 className="text-lg font-semibold text-foreground mb-1">Walking Requirements</h3>
    <p className="text-xs text-muted-foreground">Tell us how you'd like the walks to work.</p>
  </div>

  {/* Preferred start date - keep existing FormField block */}
  <FormField
    control={form.control} name="preferredDate"
    render={({ field }) => (
      <FormItem className="flex flex-col">
        <FormLabel>When do you want to start? *</FormLabel>
        <Popover>
          <PopoverTrigger asChild>
            <FormControl>
              <Button variant="outline"
                className={cn("w-full pl-3 text-left font-normal",
                              !field.value && "text-muted-foreground")}>
                {field.value ? format(field.value, "PPP") : <span>Pick a date</span>}
                <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
              </Button>
            </FormControl>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar mode="single" selected={field.value} onSelect={field.onChange}
              disabled={(date) => date < new Date()} initialFocus
              className="p-3 pointer-events-auto" />
          </PopoverContent>
        </Popover>
        <FormMessage />
      </FormItem>
    )} />

  {/* Walks per day - segmented + custom number */}
  <FormField
    control={form.control} name="walksPerDay"
    render={({ field }) => (
      <FormItem>
        <FormLabel>Number of walks per day *</FormLabel>
        <BehaviorChip
          value={field.value} onChange={field.onChange}
          options={[
            { value: "1", label: "1" }, { value: "2", label: "2" },
            { value: "3", label: "3" }, { value: "custom", label: "Custom" },
          ]}
          ariaLabel="Walks per day" className="mt-1" />
        {watch("walksPerDay") === "custom" && (
          <FormField control={form.control} name="walksPerDayCustom"
            render={({ field: cf }) => (
              <FormItem className="mt-2">
                <FormControl>
                  <Input type="number" min="4" max="10" placeholder="4 to 10"
                    onChange={(e) => cf.onChange(e.target.value ? Number(e.target.value) : undefined)}
                    value={cf.value ?? ""} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />
        )}
        <FormMessage />
      </FormItem>
    )} />

  {/* Time slots - multi-select chips */}
  <FormField
    control={form.control} name="timeSlots"
    render={({ field }) => (
      <FormItem>
        <FormLabel>Preferred time slots * <span className="text-muted-foreground">(pick all that work)</span></FormLabel>
        <div className="grid grid-cols-2 gap-2 mt-1">
          {TIME_SLOTS.map((slot) => {
            const checked = (field.value || []).includes(slot.value);
            return (
              <button key={slot.value} type="button"
                aria-pressed={checked}
                onClick={() => {
                  const cur = new Set(field.value || []);
                  cur.has(slot.value) ? cur.delete(slot.value) : cur.add(slot.value);
                  field.onChange(Array.from(cur));
                }}
                className={cn(
                  "px-3 py-2 text-sm rounded-md border transition-colors text-left",
                  checked
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-foreground border-input hover:bg-muted")}>
                {slot.label}
              </button>
            );
          })}
        </div>
        <FormMessage />
      </FormItem>
    )} />

  {/* Duration */}
  <FormField
    control={form.control} name="durationMinutes"
    render={({ field }) => (
      <FormItem>
        <FormLabel>Duration per walk *</FormLabel>
        <BehaviorChip
          value={field.value} onChange={field.onChange}
          options={[{ value: "30", label: "30 min" }, { value: "60", label: "60 min" }]}
          ariaLabel="Duration per walk" className="mt-1" />
        <FormMessage />
      </FormItem>
    )} />

  {/* Current situation */}
  <FormField
    control={form.control} name="currentSituation"
    render={({ field }) => (
      <FormItem>
        <FormLabel>What's your current situation?</FormLabel>
        <Select onValueChange={field.onChange} value={field.value}>
          <FormControl><SelectTrigger className="mt-1"><SelectValue /></SelectTrigger></FormControl>
          <SelectContent>
            <SelectItem value="no_walker">I don't have a walker</SelectItem>
            <SelectItem value="unsatisfied">I have one but I'm not satisfied</SelectItem>
            <SelectItem value="exploring">Just exploring</SelectItem>
          </SelectContent>
        </Select>
        <FormMessage />
      </FormItem>
    )} />

  {/* Consent block */}
  <div className="space-y-3 border-t pt-4">
    <h4 className="font-medium text-foreground">Consent</h4>

    <FormField control={form.control} name="superviseHandover"
      render={({ field }) => (
        <FormItem className="flex flex-row items-start space-x-3 space-y-0">
          <FormControl>
            <Checkbox checked={field.value} onCheckedChange={field.onChange} />
          </FormControl>
          <div className="space-y-1 leading-none">
            <FormLabel>I'll supervise the first trial walk handover *</FormLabel>
            <FormMessage />
          </div>
        </FormItem>
      )} />

    <FormField control={form.control} name="contactConsent"
      render={({ field }) => (
        <FormItem className="flex flex-row items-start space-x-3 space-y-0">
          <FormControl>
            <Checkbox checked={field.value} onCheckedChange={field.onChange} />
          </FormControl>
          <div className="space-y-1 leading-none">
            <FormLabel>I agree to be contacted by Platypus via call and WhatsApp *</FormLabel>
            <FormMessage />
          </div>
        </FormItem>
      )} />

    <FormField control={form.control} name="accuracyConfirmed"
      render={({ field }) => (
        <FormItem className="flex flex-row items-start space-x-3 space-y-0">
          <FormControl>
            <Checkbox checked={field.value} onCheckedChange={field.onChange} />
          </FormControl>
          <div className="space-y-1 leading-none">
            <FormLabel>I confirm the details I've shared are accurate *</FormLabel>
            <FormMessage />
          </div>
        </FormItem>
      )} />

    <div className="text-xs text-muted-foreground bg-muted p-3 rounded-md">
      <strong>Trust and safety:</strong> Platypus Guardians follow strict hygiene, safety, and backup protocols.
    </div>
  </div>
</div>
```

Imports needed at top of file:

```ts
import { TIME_SLOTS } from "@/lib/schemas/trialBooking";
import BehaviorChip from "@/components/booking/BehaviorChip";
```

- [ ] **Step 2: Verify in browser**

Via Playwright MCP: complete steps 1-2, reach step 3. Verify:
- Calendar picker works
- Walks/day "Custom" reveals numeric input that validates 4–10
- Time slot multi-select toggles correctly
- Submit blocked without all 3 consent checkboxes

- [ ] **Step 3: Commit**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add client/src/components/booking/TrialBookingDialog.tsx
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "feat(booking): rebuild Step 3 with walks/day, time-slot multi, consent block"
```

---

## Task 9: EnrichmentScreen + stage 2 transition

**Files:**
- Create: `client/src/components/booking/EnrichmentScreen.tsx`
- Modify: `client/src/components/booking/TrialBookingDialog.tsx` (add stage state + render)

**Why:** Stage 2 unlocks Sections 4–7 post-submit. Same modal, different view.

- [ ] **Step 1: Create EnrichmentScreen**

```tsx
// client/src/components/booking/EnrichmentScreen.tsx
"use client";
import * as React from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { humanError } from "@/lib/humanError";
import BehaviorChip from "./BehaviorChip";
import {
  EnrichmentSchema, type EnrichmentFormValues,
} from "@/lib/schemas/trialBooking";

const SERVICES: { value: EnrichmentFormValues["serviceInterests"][number]; label: string }[] = [
  { value: "grooming",     label: "Grooming"                    },
  { value: "sitting",      label: "Pet Sitting / Boarding"      },
  { value: "training",     label: "Dog Training"                },
  { value: "vet",          label: "Vet / Healthcare"            },
  { value: "smart_collar", label: "Smart Collar (Coming Soon)"  },
];

interface EnrichmentScreenProps {
  leadId: string;
  pincode: string;
  isInArea: boolean;
  onComplete: () => void;
  onSkip: () => void;
}

const EnrichmentScreen: React.FC<EnrichmentScreenProps> = ({
  leadId, pincode, isInArea, onComplete, onSkip,
}) => {
  const form = useForm<EnrichmentFormValues>({
    resolver: zodResolver(EnrichmentSchema),
    defaultValues: {
      serviceInterests: [],
      triggers: "",
      walkerNotes: "",
      commitmentType: undefined,
      notifyOnLaunch: !isInArea,
    },
  });
  const { handleSubmit, control, watch, setValue, formState: { isSubmitting } } = form;
  const services = watch("serviceInterests");

  async function onSubmit(values: EnrichmentFormValues) {
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_BACKEND_API_URL}/leads/${leadId}/enrichment`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(values),
        },
      );
      if (!res.ok) throw new Error((await res.json())?.message || "Save failed");
      toast({ title: "Thanks", description: "We've got everything we need." });
      onComplete();
    } catch (err) {
      toast({
        title: "Couldn't save",
        description: humanError(err, { fallback: "Please try again." }),
        variant: "destructive",
      });
    }
  }

  function toggleService(v: EnrichmentFormValues["serviceInterests"][number]) {
    const cur = new Set(services);
    cur.has(v) ? cur.delete(v) : cur.add(v);
    setValue("serviceInterests", Array.from(cur));
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6 px-6 py-4">
      <div className="space-y-1">
        <h3 className="text-lg font-semibold">Almost done. A few quick optional bits.</h3>
        <p className="text-sm text-muted-foreground">
          Helps us prep the right Guardian for you. Skip anything you'd rather not answer.
        </p>
      </div>

      {/* Launch offer card */}
      <div className={`rounded-lg p-4 ${isInArea ? "bg-yellow-50 border border-yellow-200" : "bg-blue-50 border border-blue-200"}`}>
        {isInArea ? (
          <>
            <p className="font-semibold text-foreground">Launch offer (Mumbai only)</p>
            <p className="text-sm text-muted-foreground mt-1">
              Get 5 walks for ₹499 when we launch in your area. Platypus-trained Guardians, live tracking, premium care.
            </p>
          </>
        ) : (
          <>
            <p className="font-semibold text-foreground">We'll launch in your area soon</p>
            <p className="text-sm text-muted-foreground mt-1">
              Pincode {pincode} is outside our current launch zone. We've added you to the notify list.
            </p>
          </>
        )}
      </div>

      <Controller name="notifyOnLaunch" control={control}
        render={({ field }) => (
          <div className="flex items-start space-x-3">
            <Checkbox
              checked={field.value} disabled={!isInArea}
              onCheckedChange={field.onChange} />
            <Label className="leading-snug">
              Notify me when service goes live in my area
            </Label>
          </div>
        )} />

      <div className="space-y-2">
        <Label>Other services you'd be interested in</Label>
        <div className="grid grid-cols-2 gap-2">
          {SERVICES.map((s) => {
            const active = services.includes(s.value);
            return (
              <button key={s.value} type="button"
                aria-pressed={active}
                onClick={() => toggleService(s.value)}
                className={`px-3 py-2 text-sm rounded-md border text-left transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-foreground border-input hover:bg-muted"}`}>
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <Label>Anything that triggers your dog?</Label>
        <Controller name="triggers" control={control}
          render={({ field }) => (
            <Textarea placeholder="e.g., crackers, other dogs, vehicles" rows={2}
              {...field} className="mt-1" />
          )} />
      </div>

      <div>
        <Label>Anything specific you want the walker to know?</Label>
        <Controller name="walkerNotes" control={control}
          render={({ field }) => (
            <Textarea placeholder="e.g., she pulls hard on leash, prefers quiet routes" rows={2}
              {...field} className="mt-1" />
          )} />
      </div>

      <div className="space-y-2">
        <Label>You're looking for</Label>
        <Controller name="commitmentType" control={control}
          render={({ field }) => (
            <BehaviorChip
              value={field.value} onChange={field.onChange}
              options={[
                { value: "monthly",   label: "Monthly subscription" },
                { value: "trial",     label: "Trial first"          },
                { value: "on_demand", label: "Occasional / on-demand" },
              ]}
              ariaLabel="Commitment type" />
          )} />
      </div>

      <div className="flex justify-between gap-3 pt-2">
        <Button type="button" variant="ghost" onClick={onSkip}>
          Skip — we're done
        </Button>
        <Button type="submit" disabled={isSubmitting}
          className="bg-[#247AFD] hover:bg-[#247AFD]/90 text-white font-semibold">
          {isSubmitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          {isSubmitting ? "Saving..." : "Save and finish"}
        </Button>
      </div>
    </form>
  );
};

export default EnrichmentScreen;
```

- [ ] **Step 2: Wire stage 2 into TrialBookingDialog**

Add state and stage transition:

```ts
const [stage, setStage] = React.useState<"capture" | "enrichment" | "done">("capture");
const [leadId, setLeadId] = React.useState<string>("");

// In onSubmit, after successful POST, replace closeTrialBooking() with:
async function onSubmit(values: TrialBookingFormValues) {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_API_URL}/bookings/save-send-booking-email`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.message || "Booking failed");
    }
    const data = await response.json();
    setLeadId(data.leadId);
    trackTrialBooking(values.address?.city || "website");
    toast({ title: "Booking received", description: "Almost done — a few optional questions." });
    setStage("enrichment");
  } catch (err: any) {
    toast({ title: "Booking failed", description: err.message,
            variant: "destructive" });
  }
}

// Reset stage on close
React.useEffect(() => {
  if (!isTrialBookingOpen) {
    setStage("capture");
    setLeadId("");
  }
}, [isTrialBookingOpen]);
```

In the JSX, conditionally render:

```tsx
{stage === "capture" && (
  /* existing 3-step capture body */
)}
{stage === "enrichment" && (
  <EnrichmentScreen
    leadId={leadId}
    pincode={form.getValues("address.pincode") || ""}
    isInArea={["Mumbai", "Navi Mumbai", "Thane"].includes(form.getValues("address.city") || "")}
    onComplete={() => { setStage("done"); setTimeout(closeTrialBooking, 1500); }}
    onSkip={closeTrialBooking}
  />
)}
{stage === "done" && (
  <div className="px-6 py-12 text-center space-y-3">
    <Check className="h-12 w-12 mx-auto text-green-600" />
    <p className="text-lg font-semibold">You're set</p>
    <p className="text-sm text-muted-foreground">
      We'll WhatsApp you within 30 minutes with Guardian options.
    </p>
  </div>
)}
```

Add `import { Check } from "lucide-react";` and `import EnrichmentScreen from "@/components/booking/EnrichmentScreen";`.

- [ ] **Step 3: Verify build + flow**

`cd client && bun run build`. Then dev-server: complete stage 1, see enrichment screen, submit it, see done state. Try with backend disabled to verify graceful failure on PATCH.

- [ ] **Step 4: Commit**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add \
  client/src/components/booking/EnrichmentScreen.tsx \
  client/src/components/booking/TrialBookingDialog.tsx
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "feat(booking): two-stage flow with EnrichmentScreen post-submit"
```

---

## Task 10: Backend leadTemperature + WhatsApp stub

**Files:**
- Create: `server/utils/leadTemperature.js`
- Create: `server/utils/whatsappStub.js`

**Why:** Reusable utils for the bookingRoute extension.

- [ ] **Step 1: Create leadTemperature**

```js
// server/utils/leadTemperature.js
export function deriveLeadTemperature({ preferredDate, currentSituation }) {
  if (currentSituation === "exploring") return "cold";
  if (!preferredDate) return "warm";
  const target = new Date(preferredDate);
  if (Number.isNaN(target.getTime())) return "warm";
  const days = Math.ceil((target.getTime() - Date.now()) / 86400000);
  if (days <= 3) return "hot";
  if (days <= 14) return "warm";
  return "cold";
}
```

- [ ] **Step 2: Create whatsappStub**

```js
// server/utils/whatsappStub.js
import { sendBookingNotification } from "./telegram.js";

/**
 * Sends a WhatsApp-template-shaped notification.
 * Currently routes to internal Telegram channel until a real WA Business
 * provider (Wati / AiSensy / 360Dialog / Twilio) is wired.
 *
 * Swap point: replace this body with the WA provider call when ready.
 */
export async function sendWhatsAppLikeNotification({ fullName, phone, leadTemperature, address }) {
  const message = [
    `🐾 *NEW LEAD — ${leadTemperature?.toUpperCase()}*`,
    `Name: ${fullName}`,
    `Phone: ${phone}`,
    `Area: ${address?.area || "—"} · ${address?.city || "—"} · ${address?.pincode || "—"}`,
    "",
    `WA-template draft:`,
    `Hey ${(fullName || "").split(" ")[0]}, thanks for your request!`,
    `Our team is checking Guardian availability in your area.`,
    `We'll get back to you within 30 minutes.`,
  ].join("\n");
  try {
    await sendBookingNotification({ message });
  } catch (err) {
    console.error("whatsappStub: failed to dispatch", err);
  }
}
```

- [ ] **Step 3: Commit**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add \
  server/utils/leadTemperature.js \
  server/utils/whatsappStub.js
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "feat(server): add leadTemperature + whatsappStub utils"
```

---

## Task 11: Extend bookingRoute to accept new schema

**Files:**
- Modify: `server/routes/bookingRoute.js`

**Why:** Persist structured address, derive lead temperature, fire WA stub, return `leadId` for stage 2.

- [ ] **Step 1: Inspect existing handler**

Read `server/routes/bookingRoute.js` end-to-end. Identify the `createBooking` (or equivalent) handler — it currently posts to `/send-booking-email`.

- [ ] **Step 2: Update handler**

Modify the handler to:
1. Accept the new payload shape (full schema from `client/src/lib/schemas/trialBooking.ts`).
2. Insert into `partial_leads` collection with computed `leadTemperature` and `address.*` structured fields.
3. Send Brevo email with the new fields rendered.
4. Send Telegram notification AND `sendWhatsAppLikeNotification`.
5. Return `{ success: true, leadId: <inserted _id> }`.

Pseudocode of the handler body (adapt to existing patterns in the file):

```js
import { deriveLeadTemperature } from "../utils/leadTemperature.js";
import { sendWhatsAppLikeNotification } from "../utils/whatsappStub.js";

export const createBooking = async (req, res) => {
  try {
    const body = req.body;
    const leadTemperature = deriveLeadTemperature({
      preferredDate: body.preferredDate,
      currentSituation: body.currentSituation,
    });

    const doc = {
      ...body,
      leadTemperature,
      status: "captured",
      created_at: new Date(),
      updated_at: new Date(),
      enrichment: null,
      enrichment_completed_at: null,
    };

    const result = await req.app.locals.db
      .collection("partial_leads")
      .findOneAndUpdate(
        { phone: body.mobile },
        { $set: doc },
        { upsert: true, returnDocument: "after" },
      );
    const leadId = result.value?._id?.toString() || result?._id?.toString();

    // Existing Brevo email send — adapt to new fields
    await sendBookingEmail(body, leadTemperature);

    // Notifications — fire-and-forget, don't fail the request
    sendBookingNotification({ ...body, leadTemperature }).catch(console.error);
    sendWhatsAppLikeNotification({
      fullName: body.fullName,
      phone: body.mobile,
      leadTemperature,
      address: body.address,
    }).catch(console.error);

    return res.status(200).json({ success: true, leadId, leadTemperature });
  } catch (err) {
    console.error("createBooking error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
};
```

(Adjust `req.app.locals.db` to whatever the existing pattern is — likely a module-scope `db` from `connectDB`. Match the existing style.)

- [ ] **Step 3: Update Brevo email template body**

Wherever `sendBookingEmail` (or the existing email-sending function) builds its HTML, add the new fields: address block, dog behavior chips per dog, walks/day, time slots (joined), duration, current situation, lead temperature badge.

- [ ] **Step 4: Smoke-test the route**

Start server: `cd server && node server.js` (background).
Curl with sample payload:

```bash
curl -X POST http://localhost:4000/api/bookings/save-send-booking-email \
  -H "Content-Type: application/json" \
  -d '{
    "fullName": "Test Parent",
    "mobile": "9999999999",
    "email": "test@example.com",
    "whatsappEnabled": true,
    "address": {
      "houseFlat": "A-101", "addressLine": "Linking Rd, Bandra W",
      "landmark": "Near McDonalds", "area": "Bandra West",
      "city": "Mumbai", "pincode": "400050",
      "lat": 19.06, "lng": 72.83
    },
    "dogs": [{"name":"Simba","breed":"Labrador Retriever","age":3,
      "gender":"male","weightKg":25,"friendlyWithStrangers":"yes",
      "aggressive":"no","leashTrained":"yes","vaccinated":"yes",
      "medicalConditions":""}],
    "preferredDate": "'"$(date -v+2d -u +'%Y-%m-%dT%H:%M:%SZ')"'",
    "walksPerDay": "2", "timeSlots": ["morning","evening"],
    "durationMinutes": "30", "currentSituation": "no_walker",
    "superviseHandover": true, "contactConsent": true, "accuracyConfirmed": true
  }'
```

Expected: `200` with `{"success":true,"leadId":"...","leadTemperature":"hot"}`.
Then `mongosh` query: `db.partial_leads.findOne({phone:"9999999999"})` — verify all fields persisted.

- [ ] **Step 5: Commit**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add server/routes/bookingRoute.js
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "feat(server): persist structured address + derive lead temperature in bookingRoute"
```

---

## Task 12: Enrichment PATCH endpoint

**Files:**
- Create or modify: `server/routes/leadsRoute.js`
- Modify: `server/server.js` (mount route)

**Why:** Stage 2 submit hits this endpoint with `serviceInterests`, `triggers`, `walkerNotes`, `commitmentType`, `notifyOnLaunch`.

- [ ] **Step 1: Create leadsRoute**

```js
// server/routes/leadsRoute.js
import express from "express";
import { ObjectId } from "mongodb";

const router = express.Router();

router.patch("/:id/enrichment", async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid lead id" });
    }
    const allowed = ["serviceInterests", "triggers", "walkerNotes", "commitmentType", "notifyOnLaunch"];
    const enrichment = {};
    for (const k of allowed) {
      if (req.body[k] !== undefined) enrichment[k] = req.body[k];
    }
    const db = req.app.locals.db;
    const result = await db.collection("partial_leads").updateOne(
      { _id: new ObjectId(id) },
      {
        $set: {
          enrichment,
          enrichment_completed_at: new Date(),
          updated_at: new Date(),
        },
      },
    );
    if (result.matchedCount === 0) {
      return res.status(404).json({ success: false, message: "Lead not found" });
    }
    return res.json({ success: true });
  } catch (err) {
    console.error("PATCH /leads/:id/enrichment error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
```

- [ ] **Step 2: Mount in server.js**

In `server/server.js`, add (near other route mounts):

```js
import leadsRouter from "./routes/leadsRoute.js";
// ...
app.locals.db = db;  // ensure db is available to route handlers (after connectDB)
app.use("/api/leads", leadsRouter);
```

(If `app.locals.db = db` already exists or there's a different pattern, match the existing convention. The `bookingRoute` already accesses `db` somehow — mirror that.)

- [ ] **Step 3: Smoke-test**

```bash
LEAD_ID=<id from Task 11 step 4>
curl -X PATCH http://localhost:4000/api/leads/$LEAD_ID/enrichment \
  -H "Content-Type: application/json" \
  -d '{"serviceInterests":["grooming","training"],"triggers":"crackers",
       "walkerNotes":"prefers quiet routes","commitmentType":"trial",
       "notifyOnLaunch":true}'
```

Expected: `200` with `{"success":true}`. Mongo confirm: `db.partial_leads.findOne({_id:ObjectId("...")})` shows `enrichment.*` populated.

- [ ] **Step 4: Commit**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add \
  server/routes/leadsRoute.js \
  server/server.js
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "feat(server): add PATCH /leads/:id/enrichment endpoint"
```

---

## Task 13: Indexes + back-compat read shim

**Files:**
- Modify: `server/server.js` (add indexes in `connectDB`)

**Why:** Pincode and leadTemperature queries will be common; index them up front. No backfill needed — back-compat is read-side only (clients reading old docs see undefined `address.*`, which is fine).

- [ ] **Step 1: Add indexes to connectDB**

In the `connectDB` function (`server/server.js` ~line 30), append after existing index creations:

```js
await db.collection("partial_leads").createIndex({ "address.pincode": 1 });
await db.collection("partial_leads").createIndex({ leadTemperature: 1 });
console.log("✅ Address pincode + leadTemperature indexes ensured");
```

- [ ] **Step 2: Restart server, verify**

```bash
mongosh
> use platypus
> db.partial_leads.getIndexes()
```

Expected: `address.pincode_1` and `leadTemperature_1` present.

- [ ] **Step 3: Commit**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add server/server.js
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "feat(server): index partial_leads by pincode + leadTemperature"
```

---

## Task 14: Browser verification — full flow smoke test via Playwright MCP

**Why:** No persistent test suite. This is the end-to-end gate before code review.

- [ ] **Step 1: Start dev environment**

```bash
# Terminal 1
cd /Users/sagarsutaria/Herd/platypus-landing-wave/server && node server.js

# Terminal 2
cd /Users/sagarsutaria/Herd/platypus-landing-wave/client && bun run dev
```

- [ ] **Step 2: Run smoke checklist via Playwright MCP**

Use `mcp__plugin_playwright_playwright__browser_*` tools:

1. `browser_navigate` → `http://localhost:3000`
2. Click trial booking CTA → modal opens at step 1
3. Fill name "Test Parent", mobile "9999999999", verify OTP flow (will fail in local without Firebase emulator — flag and use a test bypass if available, else proceed)
4. Type "Bandra" in address autocomplete → select first suggestion → verify autofill of city/pincode
5. Type "A-101" in flat field
6. Click Next → advances to step 2
7. Fill Dog 1: name=Simba, breed=Labrador Retriever, age=3, gender=Male, weight=25, friendly=Yes, aggressive=No, leash=Yes, vaccinated=Yes
8. Click "Add Another Dog" → fill minimum, then remove via trash icon → verify card disappears
9. Click Next → advances to step 3
10. Pick a date 2 days from now (hot lead)
11. Walks per day = 2; click Custom → numeric appears; switch back to 2
12. Time slots → tap morning + evening (multi-select)
13. Duration = 30 min
14. Current situation = "I don't have a walker"
15. Tick all 3 consent checkboxes
16. Click "Book My Trial Walk Now"
17. Expect success toast + transition to enrichment screen
18. Pick services: Grooming, Training; commitment = Trial; tick notify-on-launch
19. Submit → "You're set" final state, modal auto-closes
20. Verify in mongoshell: `db.partial_leads.findOne({phone:"9999999999"})` shows complete doc with `address.*`, `dogs[0].*` (full behavior), `timeSlots:["morning","evening"]`, `leadTemperature:"hot"`, `enrichment.*` populated

- [ ] **Step 3: Mobile viewport check (390 × 844)**

`browser_resize` → 390x844 → re-run abbreviated checklist (steps 2-7, 13-19). Verify modal scrollable, OTP input legible, chips wrap to 2-up grid.

- [ ] **Step 4: Edge cases**

- Empty house/flat → step 1 Next blocked
- Pincode "12345" → blocked by regex
- Pincode "411001" (Pune) → soft-warn at submit, lead saved as cold, enrichment screen swaps launch-offer copy
- Vaccinated = No → blocked at step 2 with "Vaccinations must be up to date"
- No time slots picked → blocked at step 3
- Skip enrichment → modal closes, lead exists in DB without `enrichment`

- [ ] **Step 5: Take screenshots for the commit reference**

`browser_take_screenshot` at: step 1 filled, step 2 filled, step 3 filled, enrichment screen, done state. Save under `docs/superpowers/specs/screenshots-2026-05-06/`.

- [ ] **Step 6: Commit screenshots if any saved**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave add docs/superpowers/specs/screenshots-2026-05-06/
git -C /Users/sagarsutaria/Herd/platypus-landing-wave commit -m "docs(booking): inquiry form QA screenshots 2026-05-06"
```

---

## Task 15: Code review pass

**Files:**
- All modified / created files in this plan

**Why:** CLAUDE.md mandates `feature-dev:code-reviewer` before deploy.

- [ ] **Step 1: Invoke code-reviewer skill**

Invoke `feature-dev:code-reviewer` agent on the diff: `git diff main...HEAD` from the feat branch. Address any high-confidence findings inline.

- [ ] **Step 2: Address findings**

Fix issues, commit per concern (`fix(booking): address review feedback on X`).

- [ ] **Step 3: Final build + lint**

```bash
cd /Users/sagarsutaria/Herd/platypus-landing-wave/client && bun run build && bun run lint
```

Expected: clean.

---

## Task 16: Push to staging + verify on `theplatypus.in`

- [ ] **Step 1: Merge feat branch back to migration-snapshot**

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave checkout migration-snapshot-2026-04-25
git -C /Users/sagarsutaria/Herd/platypus-landing-wave merge --no-ff feat/inquiry-form-redesign
```

(Or open a PR if Sagar prefers PR-based merge — confirm before push.)

- [ ] **Step 2: Push (CONFIRM with Sagar before this step — staging push is operationally significant)**

Halt here. Get explicit go from Sagar. Then:

```bash
git -C /Users/sagarsutaria/Herd/platypus-landing-wave push origin migration-snapshot-2026-04-25
```

- [ ] **Step 3: Watch staging deploy**

Confirm deploy script `redeploy-platypus-walk-landing.sh` runs cleanly on the staging server. Tail logs.

- [ ] **Step 4: Live smoke**

`browser_navigate` → `https://theplatypus.in/`, repeat abbreviated Task 14 checklist. Verify a real partial lead lands in production Mongo (use a test phone number).

- [ ] **Step 5: Done**

Update `session_tracker.md` with the completion note. No commit beyond what's already in the feat branch.

---

## Self-Review (run after writing this plan)

**Spec coverage:**
- Section 1 (Basic Details, structured address) → Tasks 4, 6
- Section 2 (Dog details, gender / weight / behavior chips) → Tasks 3, 5, 7
- Section 3 (Walk requirements, multi-slot, walks/day, duration, situation) → Task 8
- Section 4 (Service interest) → Task 9 (`EnrichmentScreen.SERVICES`)
- Section 5 (Triggers, walker notes) → Task 9
- Section 6 (Commitment type) → Task 9
- Section 7 (Launch offer + notify) → Task 9
- Section 8 (Consent) → Task 8
- GTM 1 (Progressive form) → Task 9 (stage transition)
- GTM 2 (Hot/Warm/Cold tagging) → Tasks 10, 11
- GTM 3 (WhatsApp post-submit) → Task 10 (stub)
- GTM 4 (Pincode cluster index) → Task 13

**Type consistency:** `address.*` field names match across schema, AddressFields, AddressAutocomplete enhancement, backend handler. `timeSlots` array is consistent (no leftover singular `timeSlot` in new code; existing field kept for back-compat read only). `leadTemperature` enum identical client/server. Behavior-chip values (`yes`/`no`/`sometimes`) match Zod enums.

**Placeholder scan:** No "TBD" / "TODO" / "implement later". Backend handler in Task 11 says "adapt to existing patterns in the file" once — that's a real signal to inspect the file (Step 1), not a placeholder.

**Risks acknowledged in spec, addressed here:** form length (auto-save retained), India pincode coverage (manual fallback in AddressFields), field migration (back-compat read), WhatsApp stub (clear swap point in `whatsappStub.js`).

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-05-06-pet-parent-inquiry-form.md`. Two execution options:

**1. Subagent-Driven (recommended)** — I dispatch a fresh subagent per task with the relevant skill gates, review between tasks. Best for parallelism and clean per-task diffs.

**2. Inline Execution** — execute tasks sequentially in this session using `superpowers:executing-plans`. Slower but everything stays in this conversation for live steering.

Recommend **Subagent-Driven** given the 16-task scope. Confirm and I'll move into the next skill.
