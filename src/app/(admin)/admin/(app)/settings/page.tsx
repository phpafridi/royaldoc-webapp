import { requireStaff } from "@/server/session";
import { settingsForAdmin, systemInfo } from "@/server/settings";
import { toJson } from "@/server/serialize";
import { SettingsForm, type SettingRow } from "./SettingsForm";
import { ThemeEditor } from "./ThemeEditor";

export default async function Settings() {
  const me = await requireStaff(["ADMIN"]);
  const [rows, system] = [await settingsForAdmin(), systemInfo()];
  return (
    <>
      <div className="top">
        <div>
          <h1>Settings</h1>
          <p>Changes apply straight away — no restart needed. Every change is recorded in the audit log.</p>
        </div>
      </div>
      {(() => { const t = rows.find((r) => r.key === "ui.theme"); return <ThemeEditor saved={t?.value ?? ""} updatedBy={t?.updatedBy ?? null} updatedAt={t?.updatedAt ? new Date(t.updatedAt).toISOString() : null} />; })()}
      <SettingsForm rows={toJson(rows) as SettingRow[]} myEmail={me.name} />
      <div className="card" style={{ marginTop: 18 }}>
        <h3>Server <small>set in the server&apos;s .env file by your developer / hosting</small></h3>
        <dl className="dl">
          {system.map((s) => (
            <div key={s.label} style={{ display: "contents" }}>
              <dt>{s.label}</dt>
              <dd>{s.value}</dd>
            </div>
          ))}
        </dl>
        <p className="muted small" style={{ marginBottom: 0 }}>Database address, secret key, port and allowed websites stay in .env because the server needs them before it can read settings.</p>
      </div>
    </>
  );
}
