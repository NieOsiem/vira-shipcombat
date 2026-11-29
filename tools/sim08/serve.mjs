#!/usr/bin/env bun
/**
 * Serves this folder for tuner.html, which imports model.mjs as an ES module.
 * Foundry serves module .html files as text/plain, and file:// blocks module imports.
 *
 * Usage: bun tools/sim08/serve.mjs   (PORT=8808 by default, localhost only)
 */
const root = import.meta.dir;
const port = Number(process.env.PORT ?? 8808);

Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(request) {
    const pathname = decodeURIComponent(new URL(request.url).pathname);
    const name = pathname === "/" ? "tuner.html" : pathname.slice(1);
    if (name.includes("/") || name.includes("..")) return new Response("Not found", { status: 404 });
    const file = Bun.file(`${root}/${name}`);
    return (await file.exists()) ? new Response(file) : new Response("Not found", { status: 404 });
  },
});
console.log(`Movement tuner: http://localhost:${port}/`);
