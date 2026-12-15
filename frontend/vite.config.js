import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function wellcastNeuralTtsDevPlugin() {
  const repoRoot = path.resolve(__dirname, "..");
  const winPy = path.join(repoRoot, ".venv", "Scripts", "python.exe");
  const nixPy = path.join(repoRoot, ".venv", "bin", "python");
  const ttsScript = path.join(repoRoot, "backend", "tts_engine.py");

  return {
    name: "wellcast-neural-tts-dev",
    configureServer(server) {
      server.middlewares.use("/api/tts", (req, res) => {
        if (req.method === "OPTIONS") {
          res.statusCode = 204;
          res.end();
          return;
        }
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
          let payload = {};
          try {
            const raw = Buffer.concat(chunks).toString("utf-8");
            if (raw) {
              payload = JSON.parse(raw);
            } else if (req.url && req.url.includes("?")) {
              const sp = new URLSearchParams(req.url.split("?")[1]);
              payload = {
                text: sp.get("text") || "",
                lang: sp.get("lang") || "en",
                gender: sp.get("gender") || "female",
              };
            }
          } catch {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Invalid JSON payload" }));
            return;
          }

          const pyBin = fs.existsSync(winPy)
            ? winPy
            : fs.existsSync(nixPy)
            ? nixPy
            : "python";

          const proc = spawn(pyBin, [ttsScript], { stdio: ["pipe", "pipe", "pipe"] });
          const outBuf = [];
          const errBuf = [];
          proc.stdout.on("data", (d) => outBuf.push(d));
          proc.stderr.on("data", (d) => errBuf.push(d));
          proc.on("error", (err) => {
            res.statusCode = 502;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: String(err.message || err) }));
          });
          proc.on("close", (code) => {
            if (code === 0 && outBuf.length > 0) {
              res.statusCode = 200;
              res.setHeader("Content-Type", "application/json; charset=utf-8");
              res.end(Buffer.concat(outBuf));
            } else {
              res.statusCode = 502;
              res.setHeader("Content-Type", "application/json");
              res.end(
                JSON.stringify({
                  error:
                    Buffer.concat(errBuf).toString("utf-8").slice(0, 300) ||
                    "Neural TTS synthesis failed",
                })
              );
            }
          });
          proc.stdin.write(JSON.stringify(payload));
          proc.stdin.end();
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), wellcastNeuralTtsDevPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/leaflet")) return "leaflet";
          if (id.includes("node_modules/recharts") || id.includes("node_modules/d3-")) return "recharts";
          if (id.includes("node_modules/react") || id.includes("node_modules/scheduler")) return "react";
          if (id.includes("src/i18n/")) return "i18n";
          if (id.includes("demoFallbackData")) return "fallback";
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
  server: {
    host: true,
    port: 5173,
    allowedHosts: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ""),
      },
    },
  },
});
