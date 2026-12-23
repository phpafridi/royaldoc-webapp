"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../_lib/api";

/** On/off: switched-off services can't be booked; switched-off tests can't be ordered. History is kept. */
export function ActiveSwitch({ kind, id, active }: { kind: "services" | "lab-tests"; id: string; active: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(active);
  const [err, setErr] = useState("");
  return (
    <span className="col" style={{ gap: 2 }}>
      <input
        type="checkbox"
        title={on ? "Available — click to switch off" : "Switched off — click to make available"}
        checked={on}
        style={{ width: 18, height: 18, cursor: "pointer" }}
        onChange={async (e) => {
          const next = e.target.checked;
          setOn(next);
          setErr("");
          try {
            await api("PATCH", `/admin/${kind}/${id}`, { active: next });
            router.refresh();
          } catch (x) {
            setOn(!next);
            setErr((x as Error).message);
          }
        }}
      />
      {err && <span className="err">{err}</span>}
    </span>
  );
}
