import { useEffect, useRef } from "react";
import { definePluginApp, useBbNavigate, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import { connectLocalChannel } from "./local-channel";
import type { contracts } from "./server";

const windowId = crypto.randomUUID().replaceAll("-", "");
type Target = { hostId: string; path: string };
const pageReady = new EventTarget();
let pageOpen: ((target: Target) => boolean) | undefined;
function getPageOpen() { return pageOpen; }
function Documents() {
  const nav = useBbNavigate();
  useEffect(() => {
    const open = (target: Target) => nav.experimental_openFilePreview({target: {kind: "host", ...target}, location: null});
    pageOpen = open;
    pageReady.dispatchEvent(new Event("ready"));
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
  const channel = useRef<{ key: string; controller: AbortController } | null>(null);
  const handler = useRef<(value: unknown) => void>(() => {});
  useEffect(() => {
    s.alive = true; report("desktop-ready");
    return () => { s.alive = false; channel.current?.controller.abort(); channel.current = null; };
  }, [rpc]);
  async function receive(signal: unknown) {
    if (!signal || typeof signal !== "object" || !("port" in signal) || !("ticket" in signal)) return;
    const { port, ticket } = signal;
    if (typeof ticket !== "string" || !/^[a-f0-9]{64}$/.test(ticket) || typeof port !== "number" ||
        !Number.isInteger(port) || port < 1024 || port > 65535 || s.working.has(ticket)) return;
    s.working.add(ticket);
    const url = `http://127.0.0.1:${port}/bb-finder-open/${ticket}/${windowId}`;
    try {
      if (!document.hasFocus()) await new Promise(resolve => setTimeout(resolve, 60));
      if (!s.alive || document.visibilityState === "hidden") return;
      const options = { cache: "no-store", credentials: "omit", redirect: "error" } as const;
      const result = await fetch(url, { ...options, signal: AbortSignal.timeout(2500) });
      if (!result.ok) return;
      const { hostId, path, channel: advertised } = await result.json();
      if (!s.alive || typeof hostId !== "string" || typeof path !== "string" || !path.startsWith("/") || !/\.(md|markdown)$/i.test(path)) return;
      const controller = new AbortController();
      const stream = connectLocalChannel(advertised, value => handler.current(value), controller);
      if (stream && stream.key !== channel.current?.key) {
        channel.current?.controller.abort();
        channel.current = {key: stream.key, controller};
        void stream.run().catch(() => {}).finally(() => {
          if (channel.current?.controller === controller) channel.current = null;
        });
      }
      report("received");
      if (!s.opened.has(ticket)) {
        const open = pageOpen ?? ((t: Target) => nav.experimental_openFilePreview({ target: { kind: "host", ...t }, location: null }));
        if (!open({ hostId, path })) {
          if (pageOpen) return;
          const ready = new Promise<void>(resolve => {
            const onReady = () => { clearTimeout(timer); pageReady.removeEventListener("ready", onReady); resolve(); };
            const timer = setTimeout(onReady, 1500);
            pageReady.addEventListener("ready", onReady, {once: true});
          });
          nav.toPluginPanel("documents");
          report("panel-open");
          await ready;
          const mounted = getPageOpen();
          if (!s.alive || !mounted?.({ hostId, path })) return;
        }
        if (s.opened.size >= 128) s.opened.delete(s.opened.values().next().value!);
        s.opened.add(ticket);
      }
      const receipt = await fetch(url, { ...options, method: "POST", signal: AbortSignal.timeout(2500) });
      if (!receipt.ok) return;
      report("preview-open");
    } catch { report("local-unreachable"); }
    finally { s.working.delete(ticket); }
  }
  handler.current = receive;
  useRealtime("pending", receive);
  return null;
}
function Receiver() {
  return (window as Window & {bbDesktop?: {platform: string}}).bbDesktop?.platform === "macos" ? <Desktop /> : null;
}
export default definePluginApp(app => {
  app.slots.experimental_appOverlay({ id: "receiver", component: Receiver });
  app.slots.navPanel({ id: "documents", path: "documents", title: "Finder Documents", icon: "FileText", component: Documents });
});
