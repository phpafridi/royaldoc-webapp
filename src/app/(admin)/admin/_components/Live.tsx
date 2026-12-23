"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { io, type Socket } from "socket.io-client";

type Toast = { id: number; title: string; body: string };
const Ctx = createContext<{ socket: Socket | null; connected: boolean }>({ socket: null, connected: false });
export const useLive = () => useContext(Ctx);

/** One Socket.IO connection for the whole management app (authenticated by the session cookie). */
export function LiveProvider({ children }: { children: React.ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  useEffect(() => {
    const s = io({ path: "/socket.io", withCredentials: true, transports: ["websocket", "polling"] });
    setSocket(s);
    s.on("connect", () => setConnected(true));
    s.on("disconnect", () => setConnected(false));
    const push = (title: string, body: string) => {
      const id = ++seq.current;
      setToasts((t) => [...t.slice(-3), { id, title, body }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
    };
    s.on("booking:new", (b: any) => push("New request", `${b.code} · ${b.service?.name} · ${b.patient?.name} · ${b.address?.area}`));
    s.on("booking:event", (e: any) => {
      if (["accept", "en_route", "arrived", "complete", "cancelled", "payment", "lab_order", "rating"].includes(e.type)) push("Live update", e.message);
    });
    s.on("support:message", (m: any) => {
      if (m.message && !m.message.fromStaff) push("Support chat", `${m.user?.name ?? "Patient"}: ${m.message.body.slice(0, 90)}`);
    });
    s.on("clinician:duty", (d: any) => push("Clinician", `${d.name} is now ${d.onDuty ? "on duty" : "off duty"}`));
    return () => {
      s.close();
    };
  }, []);

  return (
    <Ctx.Provider value={{ socket, connected }}>
      {children}
      <div className="toasts">
        {toasts.map((t) => (
          <div className="toast" key={t.id}>
            <small>{t.title}</small>
            {t.body}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

/** Re-renders the current server page (debounced) whenever one of these events arrives. */
export function LiveRefresh({ events, bookingId }: { events: string[]; bookingId?: string }) {
  const { socket } = useLive();
  const router = useRouter();
  useEffect(() => {
    if (!socket) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(t);
      t = setTimeout(() => router.refresh(), 250);
    };
    events.forEach((e) => socket.on(e, refresh));
    if (bookingId) socket.emit("booking:watch", { bookingId });
    return () => {
      clearTimeout(t);
      events.forEach((e) => socket.off(e, refresh));
      if (bookingId) socket.emit("booking:unwatch", { bookingId });
    };
  }, [socket, router, bookingId, events.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export function LiveBadge() {
  const { connected } = useLive();
  return (
    <span className={`live ${connected ? "" : "off"}`}>
      <i />
      {connected ? "Live" : "Reconnecting…"}
    </span>
  );
}
