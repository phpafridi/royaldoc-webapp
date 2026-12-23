/** Hovering a clinician in Dispatch → the live map draws their line to the patient. */
export type RoutePreview = { clinicianId: string; bookingId: string; label: string } | null;
export const ROUTE_PREVIEW = "rd:route-preview";
export function previewRoute(p: RoutePreview) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<RoutePreview>(ROUTE_PREVIEW, { detail: p }));
}
