import {spawnSync} from "node:child_process";
import {readFileSync,realpathSync} from "node:fs";
if (!readFileSync("/proc/self/maps", "utf8").includes(realpathSync("/opt/policy/no-exec.so")) ||
    spawnSync("/usr/bin/pwd").error?.code !== "EPERM") throw Error("Execution restriction unavailable");
const config = JSON.parse(readFileSync("/data/.openmausbot/config.json", "utf8"));
const entry = config.instances.olares.config;
const host = process.env.APP_HOST;
const label = process.env.MODEL_ENTRANCE;
if (!host || !host.includes(".") || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label || "") ||
    entry.url !== "https://" + label + host.slice(host.indexOf(".")) + "/v1" || !entry.model?.trim()) {
  throw Error("Configure an Olares model entrance label and model ID before starting.");
}
// The official OpenAI-compatible driver uses fetch for model discovery and turns.
const endpoint = new URL(entry.url);
const modelRoutes = new Map([
  ["/v1/models", "GET"], ["/v1/chat/completions", "POST"], ["/v1/responses", "POST"]
]);
const send = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.origin !== endpoint.origin || modelRoutes.get(url.pathname) !== request.method) {
    return Promise.reject(new Error("Endpoint disabled in Olares API mode"));
  }
  return send(request, {redirect: "error"});
};
await import("/app/dist-server/index.js");
