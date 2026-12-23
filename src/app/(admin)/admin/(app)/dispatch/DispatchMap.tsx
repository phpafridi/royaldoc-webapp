"use client";

import dynamic from "next/dynamic";
import type { MapBooking, MapClinician } from "../../_components/LiveMap";

const LiveMap = dynamic(() => import("../../_components/LiveMap"), { ssr: false, loading: () => <div className="map" /> });

export function DispatchMap(props: { clinicians: MapClinician[]; bookings: MapBooking[]; small?: boolean }) {
  return <LiveMap {...props} />;
}
