import type { IncomingMessage } from "node:http";
import type { Plugin } from "vite";
import { WebSocketServer } from "ws";
import { tutorPath } from "../src/lib/tutor";

function toRequest(req: IncomingMessage) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers))
    for (const item of Array.isArray(v) ? v : v === undefined ? [] : [v]) headers.append(k, item);
  return new Request(new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`), {
    headers,
  });
}

export function tutorDev(): Plugin {
  return {
    name: "speakup-tutor",
    apply: "serve",
    configureServer(server) {
      const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
      server.httpServer?.on("upgrade", (req, socket, head) => {
        if (req.url?.split("?", 1)[0] !== tutorPath) return;
        socket.on("error", () => {});
        void (async () => {
          try {
            const relay = (await server.ssrLoadModule(
              "/src/lib/tutor-relay.server.ts",
            )) as typeof import("../src/lib/tutor-relay.server");
            wss.handleUpgrade(req, socket, head, (ws) =>
              relay.bindTutorSocket(
                {
                  send: (d) => ws.send(d),
                  close: (c) => ws.close(c ?? 1000),
                  onMessage: (h) => ws.on("message", (d) => h(d.toString())),
                  onClose: (h) => ws.on("close", h),
                },
                toRequest(req),
              ),
            );
          } catch {
            socket.destroy();
          }
        })();
      });
      server.httpServer?.once("close", () => wss.close());
    },
  };
}
