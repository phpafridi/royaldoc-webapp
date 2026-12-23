/** Meta lead form answers (field_data) → our lead fields. Custom questions are kept as answers. */
export function mapMetaFields(fields: { name: string; values?: string[] }[]) {
  const answers: Record<string, string> = {};
  for (const f of fields) answers[f.name] = (f.values ?? []).join(", ");
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const hit = Object.keys(answers).find((a) => a.toLowerCase() === k);
      if (hit && answers[hit]) return answers[hit];
    }
    return null;
  };
  const first = pick("first_name"), last = pick("last_name");
  const name = pick("full_name", "name") ?? ([first, last].filter(Boolean).join(" ") || null);
  const phone = pick("phone_number", "phone", "mobile", "whatsapp_number");
  const email = pick("email", "work_email");
  const area = pick("city", "area", "location", "street_address", "state");
  const known = new Set(["full_name", "name", "first_name", "last_name", "phone_number", "phone", "mobile", "whatsapp_number", "email", "work_email", "city", "area", "location", "street_address", "state"]);
  const custom = Object.entries(answers).filter(([k]) => !known.has(k.toLowerCase()));
  // The first custom question usually asks which service they need.
  const interestQ = custom.find(([k]) => /service|need|interest|treatment|looking/i.test(k)) ?? custom[0];
  const message = custom.filter((c) => c !== interestQ).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join("\n") || null;
  return { name, phone, email, area, interest: interestQ?.[1] ?? null, message, answers };
}
