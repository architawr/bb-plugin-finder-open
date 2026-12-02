import { useEffect, useRef } from "react";
import { definePluginApp, useBbNavigate, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type { contracts } from "./server";

const windowId = crypto.randomUUID().replaceAll("-", "");
type Target = { hostId: string; path: string };
let pageOpen: ((target: Target) => boolean) | undefined;
function Documents() {
  const nav = useBbNavigate();
  useEffect(() => {
    const open = (target: Target) => nav.experimental_openFilePreview({target: {kind: "host", ...target}, location: null});
    pageOpen = open;
    return () => { if (pageOpen === open) pageOpen = undefined; };
  }, [nav]);
  return <p className="p-4 text-muted-foreground">Markdown documents opened from Finder appear in the file panel.</p>;
}
function Desktop() {
  const nav = useBbNavigate();
  const rpc = useRpc<typeof contracts>();
  const state = useRef({ working: new Set<string>(), opened: new Set<string>(), alive: false, lastStage: "" });
  const s = state.current;
  function report(stage: "received" | "panel-open" | "preview-open" | "local-unreachable" | "desktop-ready") {
    if (s.lastStage === stage) return;
    s.lastStage = stage;
    void rpc.call("report", stage).catch(() => {});
  }
  useEffect(() => {
    s.alive = true; report("desktop-ready");
    return () => { s.alive = false; };
  }, [rpc]);
  useRealtime("pending", async signal => {
    if (!signal || typeof signal !== "object" || !("port" in signal) || !("ticket" in signal)) return;
    const { port, ticket } = signal;
    if (typeof ticket !== "string" || !/^[a-f0-9]{64}$/.test(ticket) || typeof port !== "number" ||
        !Number.isInteger(port) || port < 1024 || port > 65535 || s.working.has(ticket)) return;
    s.working.add(ticket);
    const url = `http://127.0.0.1:${port}/bb-finder-open/${ticket}/${windowId}`;
    try {
      if (!document.hasFocus()) await new Promise(resolve => setTimeout(resolve, 550));
      if (!s.alive || document.visibilityState === "hidden") return;
      const options = { cache: "no-store", credentials: "omit", redirect: "error" } as const;
      const result = await fetch(url, { ...options, signal: AbortSignal.timeout(2500) });
      if (!result.ok) return;
      const { hostId, path } = await result.json();
      if (!s.alive || typeof hostId !== "string" || typeof path !== "string" || !path.startsWith("/") || !/\.(md|markdown)$/i.test(path)) return;
      report("received");
      if (!s.opened.has(ticket)) {
        const open = pageOpen ?? ((t: Target) => nav.experimental_openFilePreview({ target: { kind: "host", ...t }, location: null }));
        if (!open({ hostId, path })) {
          if (!pageOpen) { nav.toPluginPanel("documents"); report("panel-open"); }
          return;
        }
        if (s.opened.size >= 128) s.opened.delete(s.opened.values().next().value!);
        s.opened.add(ticket);
      }
      const receipt = await fetch(url, { ...options, method: "POST", signal: AbortSignal.timeout(2500) });
      if (!receipt.ok) return;
      report("preview-open");
    } catch { report("local-unreachable"); }
    finally { s.working.delete(ticket); }
  });
  return null;
}
function Receiver() {
  return (window as Window & {bbDesktop?: {platform: string}}).bbDesktop?.platform === "macos" ? <Desktop /> : null;
}
export default definePluginApp(app => {
  app.slots.experimental_appOverlay({ id: "receiver", component: Receiver });
  app.slots.navPanel({ id: "documents", path: "documents", title: "Finder Documents", icon: "FileText", component: Documents });
});
