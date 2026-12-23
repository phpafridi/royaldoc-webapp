import { route } from "@/server/http";
import { S } from "@/server/settings";
import { CONSENT_VERSION } from "@/server/legal";

/** Public app configuration: support contacts, consent version, payment methods switched on, map tiles. */
export const GET = route(async () => {
  const s = S();
  return {
    company: s.company.name,
    support: { phone: s.company.phone, whatsapp: s.company.whatsapp, email: s.company.email },
    consentVersion: CONSENT_VERSION,
    paymentMethods: (Object.keys(s.payMethods) as (keyof typeof s.payMethods)[]).filter((k) => s.payMethods[k]),
    mapTiles: s.mapTiles || null,
    routingUrl: s.routingUrl,
    timeZone: "Asia/Dubai",
  };
}, { auth: false });
