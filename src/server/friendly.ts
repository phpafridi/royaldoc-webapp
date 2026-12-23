import type { ZodError } from "zod";

/** Plain-language names for request fields, used in validation messages. */
const LABELS: Record<string, string> = {
  name: "Full name", username: "Username", password: "Password", current: "Current password", next: "New password",
  phone: "Mobile number", email: "Email", dob: "Date of birth (YYYY-MM-DD, e.g. 1985-04-12)", gender: "Gender",
  relation: "Relation", conditions: "Conditions", allergies: "Allergies", insurer: "Insurance company", insuranceNo: "Insurance number",
  label: "Address name", line1: "Address", area: "Area", emirate: "Emirate", lat: "Map location", lng: "Map location",
  serviceSlug: "Service", patientId: "Patient", addressId: "Address", scheduledFor: "Visit time", symptoms: "Symptoms",
  diagnosis: "Diagnosis", notes: "Notes", code: "Code", priceAed: "Price (AED)", durationMin: "Duration (minutes)",
  turnaroundHours: "Results within (hours)", sampleType: "Sample", category: "Category", clinicianType: "Clinician type",
  licenseNo: "DHA licence no.", type: "Type", body: "Message", subject: "Subject", reason: "Reason", amount: "Amount",
  method: "Payment method", stars: "Rating", to: "Email", token: "Link", components: "Values the lab reports", items: "Medicines",
  drug: "Medicine", dose: "Dose", times: "Dose times", days: "Number of days", value: "Result", unit: "Unit",
};

function label(path: PropertyKey[]) {
  const keys = path.filter((p): p is string => typeof p === "string");
  const last = keys[keys.length - 1];
  const row = path.find((p) => typeof p === "number");
  const base = (last && LABELS[last]) ?? (last ? last.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()) : "This field");
  return typeof row === "number" ? `${base} (row ${row + 1})` : base;
}

type Issue = { code: string; path: PropertyKey[]; message: string; minimum?: number | bigint; maximum?: number | bigint; origin?: string; format?: string; values?: unknown[]; expected?: string; input?: unknown };

function explain(i: Issue): string {
  const what = label(i.path);
  // A message written in the schema (e.g. "Map location: the pin must be in the UAE") wins over the generic wording.
  if (i.message && !/^(Invalid|Too (big|small)|Expected|Required)/i.test(i.message) && !/^(Number|String|Array) must/i.test(i.message)) return i.message;
  switch (i.code) {
    case "invalid_type":
      return i.input === undefined || i.input === null || i.input === "" ? `${what} is required` : `${what} has the wrong format`;
    case "too_small":
      if (i.origin === "string") return Number(i.minimum) <= 1 ? `${what} is required` : `${what} must be at least ${i.minimum} characters`;
      if (i.origin === "array") return Number(i.minimum) <= 1 ? `${what}: add at least one` : `${what}: add at least ${i.minimum}`;
      return `${what} must be at least ${i.minimum}`;
    case "too_big":
      if (i.origin === "string") return `${what} can be at most ${i.maximum} characters`;
      if (i.origin === "array") return `${what}: at most ${i.maximum}`;
      return `${what} can be at most ${i.maximum}`;
    case "invalid_format":
      if (i.format === "email") return `${what}: enter a valid email, e.g. name@example.com`;
      if (i.format === "regex") return `${what} has characters that aren't allowed`;
      return `${what} has the wrong format`;
    case "invalid_value":
      return `${what}: choose one of ${(i.values ?? []).map(String).join(", ")}`;
    case "unrecognized_keys":
      return "The request has fields the server doesn't know";
    default:
      return `${what}: ${i.message}`;
  }
}

/** "Username must be at least 3 characters. Password is required." — instead of "Some fields are invalid". */
export function friendlyZod(e: ZodError) {
  const lines = [...new Set((e.issues as unknown as Issue[]).map(explain))];
  return lines.slice(0, 3).join(". ") + (lines.length > 3 ? ` (and ${lines.length - 3} more)` : "") + ".";
}

/** Per-field messages for forms: { username: "Username must be at least 3 characters" }. */
export function fieldErrors(e: ZodError) {
  const out: Record<string, string> = {};
  for (const i of e.issues as unknown as Issue[]) {
    const key = i.path.filter((p) => typeof p === "string").join(".") || "_";
    out[key] ??= explain(i);
  }
  return out;
}
