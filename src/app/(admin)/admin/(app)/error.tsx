"use client";

import { useEffect } from "react";

/** Management app error boundary: reports the crash, offers a retry. */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    void fetch("/api/v1/client-errors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source: "admin", message: error.message, stack: error.stack, context: { digest: error.digest, path: location.pathname } }),
    }).catch(() => undefined);
  }, [error]);
  return (
    <div className="card" style={{ maxWidth: 520 }}>
      <h3>Something went wrong</h3>
      <p className="muted">The error was reported to the team.</p>
      <button className="btn" onClick={reset}>Try again</button>
    </div>
  );
}
