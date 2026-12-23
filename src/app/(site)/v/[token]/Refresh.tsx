"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
/** Keeps the visit page current while it's open (status, clinician on the way, ETA). */
export function Refresh({ every }: { every: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, every * 1000);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}
