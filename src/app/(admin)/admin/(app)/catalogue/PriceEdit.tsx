"use client";

import { useState } from "react";
import { api } from "../../_lib/api";

export function PriceEdit({ kind, id, value, allowNull }: { kind: "services" | "lab-tests"; id: string; value: number | null; allowNull?: boolean }) {
  const [v, setV] = useState(value === null ? "" : String(value));
  const [state, setState] = useState<"" | "saving" | "saved" | string>("");
  const dirty = v !== (value === null ? "" : String(value));
  return (
    <span className="row" style={{ justifyContent: "flex-end", gap: 6 }}>
      <input className="input mono" style={{ width: 96, height: 32, textAlign: "right" }} value={v} placeholder={allowNull ? "on request" : ""} onChange={(e) => { setV(e.target.value); setState(""); }} />
      <button
        className="btn sm"
        disabled={!dirty || state === "saving"}
        onClick={async () => {
          setState("saving");
          try {
            const priceAed = v.trim() === "" && allowNull ? null : Number(v);
            await api("PATCH", `/admin/${kind}/${id}`, { priceAed });
            setState("saved");
          } catch (e) {
            setState((e as Error).message);
          }
        }}
      >
        {state === "saved" ? "Saved" : "Save"}
      </button>
      {state && !["saving", "saved"].includes(state) && <span className="err">{state}</span>}
    </span>
  );
}
