import { useCallback, useEffect, useRef } from "react";
import { definePluginApp, useBbNavigate, useRealtime, useRpc, useSdk } from "@get-bb/plugin-sdk/app";
import type { contract } from "./server";

type Request = { id: string; hostId: string; path: string };
type Open = (request: Request) => boolean;
let panelOpen: Open | null = null;
const panelReady = new EventTarget();

function FinderPage() {
  const navigate = useBbNavigate();
  useEffect(() => {
    const open: Open = ({ hostId, path }) => navigate.experimental_openFilePreview({
      target: { kind: "host", hostId, path }, location: null,
    });
    panelOpen = open;
    panelReady.dispatchEvent(new Event("ready"));
    return () => { if (panelOpen === open) panelOpen = null; };
  }, [navigate]);
  return <p className="p-4 text-muted-foreground">Open a Markdown document in Finder to view it here.</p>;
}

function DesktopReceiver() {
  const rpc = useRpc<typeof contract>();
  const navigate = useBbNavigate();
  const sdk = useSdk();
  const state = useRef({ busy: false, hostId: "", lastOpened: "", live: false, stage: "" });
  const wake = useCallback(async () => {
    const s = state.current;
    if (s.busy || !s.live) return;
    s.busy = true;
    const report = (stage: "looking-for-mac" | "mac-unavailable" | "ready" | "route" | "accepted" | "error") => {
      if (s.stage === stage) return;
      s.stage = stage;
      void rpc.call("receiver", { stage, focused: document.hasFocus() }).catch(() => {});
    };
    try {
      if (!s.hostId) {
        report("looking-for-mac");
        const config = await sdk.system.config();
        for (const port of config.localHelperPorts) {
          try {
            const res = await fetch(`http://127.0.0.1:${port}/status`, { signal: AbortSignal.timeout(1500) });
            if (!res.ok) continue;
            const status = await res.json();
            if (status.connected && typeof status.hostId === "string" &&
                new URL(status.serverUrl).origin === location.origin) {
              s.hostId = status.hostId;
              break;
            }
          } catch { /* An enrolled helper can be offline. */ }
        }
      }
      if (!s.hostId) { report("mac-unavailable"); return; }
      if (!s.live) return;
      report("ready");
      const job = await rpc.call("next", { hostId: s.hostId });
      if (!job || !s.live) return;
      if (!document.hasFocus()) {
        await new Promise(resolve => setTimeout(resolve, 650));
        if (!s.live || document.visibilityState !== "visible" || (await rpc.call("next", { hostId: s.hostId }))?.id !== job.id) return;
      }
      if (job.id !== s.lastOpened) {
        const open = panelOpen ?? ((r: Request) => navigate.experimental_openFilePreview({
          target: { kind: "host", hostId: r.hostId, path: r.path }, location: null,
        }));
        if (!open(job)) {
          report("route");
          if (!panelOpen) navigate.toPluginPanel("documents");
          return;
        }
        s.lastOpened = job.id;
      }
      await rpc.call("opened", job);
      report("accepted");
    } catch (error) {
      report("error");
      console.warn("Finder Open delivery:", error instanceof Error ? error.message : String(error));
    } finally { s.busy = false; }
  }, [rpc, navigate, sdk]);
  useRealtime("pending", wake);
  useEffect(() => {
    state.current.live = true;
    void wake();
    window.addEventListener("focus", wake);
    panelReady.addEventListener("ready", wake);
    return () => {
      state.current.live = false;
      window.removeEventListener("focus", wake);
      panelReady.removeEventListener("ready", wake);
    };
  }, [wake]);
  return null;
}

function Receiver() {
  return (window as Window & { bbDesktop?: { platform: string } }).bbDesktop?.platform === "macos"
    ? <DesktopReceiver /> : null;
}
export default definePluginApp(app => {
  app.slots.experimental_appOverlay({ id: "receiver", component: Receiver });
  app.slots.navPanel({ id: "documents", path: "documents", title: "Finder Documents", icon: "FileText", component: FinderPage });
});
