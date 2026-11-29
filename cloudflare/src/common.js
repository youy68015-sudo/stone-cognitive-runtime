export class Fault extends Error {
  constructor(code, status = 400) { super(code); this.status = status; }
}
export const utf8 = new TextEncoder();
export const hex = bytes => [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
export async function sha256(value) { return hex(await crypto.subtle.digest("SHA-256", typeof value === "string" ? utf8.encode(value) : value)); }
export function json(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
export async function boundedText(response, max) {
  if (!response.body) return "";
  const reader = response.body.getReader(); let size = 0; const chunks = [];
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.length;
      if (size > max) throw new Fault("payload-too-large", 413);
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
export async function bodyJson(request) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new Fault("json-required", 415);
  try { return JSON.parse(await boundedText(request, 16384)); }
  catch (error) { if (error instanceof Fault) throw error; throw new Fault("invalid-json"); }
}
export function exactObject(args, allowed) {
  if (!args || typeof args !== "object" || Array.isArray(args) || Object.keys(args).some(key => !allowed.includes(key))) throw new Fault("invalid-arguments");
}
export const validName = value => typeof value === "string" && /^[a-z][a-z0-9-]{0,47}$/.test(value);
export function configuredClients(env) {
  if (!env.SNOW_AUTH_JSON) throw new Fault("auth-not-configured", 503);
  let clients;
  try { clients = JSON.parse(env.SNOW_AUTH_JSON); } catch { throw new Fault("auth-not-configured", 503); }
  if (!Array.isArray(clients) || !clients.length || clients.some(c => !validName(c.id) || !validName(c.room) || !/^[a-f0-9]{64}$/.test(c.tokenSha256) || !Array.isArray(c.permissions) || c.permissions.some(p => !["read", "post"].includes(p)))) throw new Fault("auth-not-configured", 503);
  if (new Set(clients.map(c => c.id)).size !== clients.length || new Set(clients.map(c => c.tokenSha256)).size !== clients.length) throw new Fault("auth-not-configured", 503);
  return clients;
}
export async function authenticate(request, env) {
  const clients = configuredClients(env);
  const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_-]{32,128})$/)?.[1];
  if (!token) throw new Fault("unauthorized", 401);
  const hash = await sha256(token);
  const client = clients.find(c => c.tokenSha256 === hash);
  if (!client) throw new Fault("unauthorized", 401);
  return client;
}
