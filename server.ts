import { type BbPluginApi, defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";
export const contracts = defineRpcContract({
  report: { input: z.enum(["desktop-ready", "received", "panel-open", "preview-open", "local-unreachable"]), output: z.null() },
});
export default function plugin(bb: BbPluginApi) {
  bb.rpc.register(contracts, { report(stage) { bb.log.info(stage); return null; } });
  bb.cli.register({
    name: "finder-open", summary: "Notify BB Desktop of a local macOS document-open event",
    commands: [{name: "notify", summary: "Wake the local desktop receiver", usage: "bb finder-open notify <port> <ticket>"}],
    async run([command, portText, ticket, ...extra]) {
      const port = Number(portText);
      if (command !== "notify" || extra.length || !Number.isInteger(port) || port < 1024 ||
          port > 65535 || !/^[0-9a-f]{64}$/.test(ticket ?? "")) {
        return { exitCode: 1, stderr: "Expected notify, a listener port and a 256-bit hex ticket." };
      }
      bb.realtime.publish("pending", { port, ticket });
      return { exitCode: 0, stdout: "notified" };
    },
  });
}
