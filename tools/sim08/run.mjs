#!/usr/bin/env bun
/**
 * Draft 0.8 movement metrics (DesignPlan0.8.md §11), 0.7 baselines alongside.
 *
 * Usage: bun tools/sim08/run.mjs [--sweep] [--svg=<file>]
 */
import { writeFileSync } from "node:fs";
import { accelerate, bestUTurn, brake, DEG, hullV08, orbitRate, relativeMotionPenalty, summarize, turnAt } from "./model.mjs";
import { CANDIDATES, LEGACY } from "./hulls.mjs";

const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, "").split("=")).map(([k, v]) => [k, v ?? true]));
const f = (value, digits = 2) => (value == null ? "—" : Number(value).toFixed(digits));
const deg = (value) => (value == null ? "—" : `${Math.round(value)}°`);

function table(headers, rows) {
  return [`| ${headers.join(" | ")} |`, `|${headers.map(() => "---").join("|")}|`, ...rows.map((row) => `| ${row.join(" | ")} |`)].join("\n");
}

const ALL = [...LEGACY, ...CANDIDATES];

const SUMMARY = new Map(ALL.map((hull) => [hull, summarize(hull)]));

function straightRows(hulls) {
  return hulls.map((hull) => {
    const s = SUMMARY.get(hull);
    return [hull.label, f(hull.vmax, 1), f(hull.k), f(s.accel), f(s.brakeRetro), f(s.brakeFlip), `${s.bestBrake.method} ${f(s.bestBrake.time)} (${f(s.bestBrake.distance, 1)} HL)`];
  });
}

function turningRows(hulls) {
  return hulls.map((hull) => {
    const s = SUMMARY.get(hull);
    return [hull.label, deg(s.turnCap1), deg(s.turnCap2), deg(s.turnEvading1), `${deg(s.turnSlow1)} → ${f(s.turnSlowSpeed, 1)}`, s.turnAfterburner1 == null ? "n/a" : deg(s.turnAfterburner1)];
  });
}

function uTurnRows(hulls) {
  return hulls.map((hull) => {
    const { fastest, tightest } = bestUTurn(hull);
    const name = (c) => (c.alpha === "flip" ? "flip & burn" : `nose ${c.alpha}°`);
    return [hull.label, name(fastest), f(fastest.uTurn), f(fastest.depth, 1), f(fastest.width, 1), name(tightest), f(tightest.uTurn), f(tightest.depth, 1)];
  });
}

function afterburnerRows(hulls) {
  return hulls.filter((hull) => hull.model === "v08").map((hull) => {
    const s = SUMMARY.get(hull);
    return [hull.label, `${f(s.afterburnerDash, 2)} HL`, f(s.brakeFlip), f(s.afterburnerBrake)];
  });
}

function sweepRows() {
  const rows = [];
  for (const k of [0.5, 0.67, 0.8, 1.0]) {
    for (const rotation of [180, 255, 330]) {
      const hull = hullV08({ id: "sweep", vmax: 5, k, reverseShare: 0.75, rotation });
      const stop = brake(hull);
      const cap = turnAt(hull, { alpha: 90, turns: 2 });
      const u = bestUTurn(hull).fastest;
      rows.push([f(k), `${rotation}°`, f(accelerate(hull).time), f(stop.retro.time), f(stop.flip.time), deg(cap.headingAfter[0]), deg(cap.headingAfter[1] - cap.headingAfter[0]), f(u.uTurn), f(u.depth, 1)]);
    }
  }
  return rows;
}

const out = [];
out.push("# Draft 0.8 movement metrics\n");
out.push("Units: HL (Medium hull length = one grid square = one engine distance unit), HL/turn, turns. 0.7 rows approximate the shipped rules with their playtest starting power; their Safe Velocity is treated as a cap because overspeed costs Hull.\n");
out.push("## Straight line\n");
out.push(table(["Hull", "Vmax", "k", "0 → Vmax", "Brake: retro", "Brake: flip & burn", "Best brake (distance)"], straightRows(ALL)));
out.push("\n## Turning (course change)\n");
out.push("From Vmax, nose held 90° off the velocity, full main thrust (0.7 also spends its pivot). 'Evading' keeps 20% idle output for Standard Evasion. 'From ½ Vmax' shows the slow-down-to-turn effect and the speed reached.\n");
out.push(table(["Hull", "Turn 1 at cap", "Turn 2 at cap", "Turn 1 evading", "Turn 1 from ½ Vmax → speed", "Turn 1 w/ Afterburner"], turningRows(ALL)));
out.push("\n## U-turn (from Vmax until moving back at ≥ ½ Vmax)\n");
out.push("Fastest and tightest of: nose held 90–165° off the velocity with full thrust, or flip & burn. Depth = how far past the starting point the ship travels; it drives how far two ships fly apart after a pass.\n");
out.push(table(["Hull", "Fastest", "Turns", "Depth", "Width", "Tightest", "Turns", "Depth"], uTurnRows(ALL)));
out.push("\n## Afterburner (0.8)\n");
out.push(table(["Hull", "Dash gain (1 turn from Vmax)", "Flip & burn brake", "… with Afterburner every turn"], afterburnerRows(ALL)));
out.push("\n## Rotation economy (0.8)\n");
out.push("A 180° flip spends pool share; whatever is left idle decides evasion (≥ 20% Standard, ≥ 30% Hard). Below 225°/turn a flip can never keep Standard Evasion; below ~257°/turn never Hard.\n");
out.push(table(["Hull", "Rotation", "180° flip costs", "Evasion after a flip", "Max rotation keeping Standard / Hard"], CANDIDATES.map((hull) => {
  const s = SUMMARY.get(hull);
  return [hull.label, `${hull.rotation}°`, `${f(s.flip.share)} of a turn`, s.flip.evasion ? `+${s.flip.evasion}` : "none", `${Math.round(hull.rotation * 0.8)}° / ${Math.round(hull.rotation * 0.7)}°`];
})));
{
  const [corvette, fighter] = CANDIDATES;
  out.push("\n## Dogfight geometry: fighter circling the corvette, nose (fixed guns) on it\n");
  out.push("Orbit is thrust-limited: main thrust supplies the centripetal force while rotation follows the orbit. Tracking = share of the corvette's output needed just to keep its nose on the fighter.\n");
  out.push(table(["Radius", "Fighter orbit, full output", "… keeping Standard Evasion", "Corvette tracking share", "Corvette left for thrust + idle"], [3, 4, 5].map((radius) => {
    const omega = orbitRate(fighter, radius);
    const share = omega / (corvette.rotation * DEG);
    return [`${radius} HL`, `${Math.round(omega / DEG)}°/turn`, `${Math.round(orbitRate(fighter, radius, 0.8) / DEG)}°/turn`, `${Math.round(share * 100)}%`, `${Math.round((1 - share) * 100)}%`];
  })));
}
{
  const [corvette, fighter] = CANDIDATES;
  const orbitRadius = 4;
  const slowOrbit = orbitRate(fighter, orbitRadius) * orbitRadius;
  const scenarios = [
    ["Approach / tail chase at fighter Vmax", 0, fighter.vmax],
    ["Head-on joust, fighter vs corvette at Vmax", 0, fighter.vmax + corvette.vmax],
    [`Fighter circling a corvette at top speed (${orbitRadius} HL)`, Math.min(slowOrbit, fighter.vmax - corvette.vmax), 0],
    [`Fighter circling a slowed corvette (${orbitRadius} HL)`, slowOrbit, 0],
    ["Corvette sliding past a stationary target", corvette.vmax, 0],
    ["Close crossing at fighter Vmax", fighter.vmax, 0],
  ];
  const classes = ["instant", "fast", "medium", "slow"];
  out.push("\n## Relative motion (working bands, §2)\n");
  out.push("Effective motion = (transverse + 0.25 × radial) × projectile multiplier; 0 up to 2, −2 to 3.25, −4 to 4.25, −6 to 5.25 HL/turn, then −8. The penalty is symmetric: both ships in an exchange see the same relative motion.\n");
  out.push(table(["Situation", "Transverse / radial", ...classes.map((c) => c[0].toUpperCase() + c.slice(1))], scenarios.map(([label, transverse, radial]) => [label, `${Number(transverse.toFixed(2))} / ${radial}`, ...classes.map((projectileClass) => String(relativeMotionPenalty({ transverse, radial, projectileClass }).penalty))])));
}
if (args.sweep) {
  out.push("\n## Corvette sweep (Vmax 5, reverse 75% of main)\n");
  out.push(table(["k", "Rotation", "0 → Vmax", "Brake retro", "Brake flip", "Turn 1 at cap", "Turn 2 at cap", "U-turn", "U-turn depth"], sweepRows()));
}
console.log(out.join("\n"));

if (args.svg) {
  writeFileSync(args.svg, renderSvg(ALL));
  console.error(`wrote ${args.svg}`);
}

function xml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;");
}

/** Fastest U-turn path per hull, one panel each, HL grid, a ship circle at every turn boundary. */
function renderSvg(hulls) {
  const panel = 300;
  const pad = 30;
  const scale = 10; // px per HL
  const columns = 4;
  const rows = Math.ceil(hulls.length / columns);
  const width = columns * panel;
  const height = rows * (panel + 20);
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="sans-serif" font-size="12"><rect width="100%" height="100%" fill="#fff"/>`];
  hulls.forEach((hull, index) => {
    const ox = (index % columns) * panel;
    const oy = Math.floor(index / columns) * (panel + 20);
    const { fastest } = bestUTurn(hull);
    const path = fastest.run.path;
    const originX = ox + pad + 40;
    const originY = oy + panel / 2 + 10;
    const toX = (x) => originX + x * scale;
    const toY = (y) => originY - y * scale;
    parts.push(`<g><rect x="${ox + 4}" y="${oy + 4}" width="${panel - 8}" height="${panel + 8}" fill="none" stroke="#ccc"/>`);
    for (let gx = -4; gx <= 22; gx += 1) parts.push(`<line x1="${toX(gx)}" y1="${oy + 24}" x2="${toX(gx)}" y2="${oy + panel + 8}" stroke="${gx % 5 === 0 ? "#ddd" : "#f3f3f3"}"/>`);
    for (let gy = -12; gy <= 14; gy += 1) {
      const y = toY(gy);
      if (y > oy + 24 && y < oy + panel + 8) parts.push(`<line x1="${ox + 8}" y1="${y}" x2="${ox + panel - 8}" y2="${y}" stroke="${gy % 5 === 0 ? "#ddd" : "#f3f3f3"}"/>`);
    }
    const d = path.filter((_, i) => i % 4 === 0).map((p, i) => `${i ? "L" : "M"}${toX(p.x).toFixed(1)},${toY(p.y).toFixed(1)}`).join(" ");
    parts.push(`<path d="${d}" fill="none" stroke="#2563eb" stroke-width="2"/>`);
    for (const turn of fastest.run.turns) {
      const p = turn.end;
      parts.push(`<circle cx="${toX(p.x)}" cy="${toY(p.y)}" r="${(hull.size * scale) / 2}" fill="#f59e0b" opacity="0.8"/>`);
      parts.push(`<line x1="${toX(p.x)}" y1="${toY(p.y)}" x2="${toX(p.x + Math.cos(p.facing) * hull.size)}" y2="${toY(p.y + Math.sin(p.facing) * hull.size)}" stroke="#111" stroke-width="1.5"/>`);
    }
    parts.push(`<circle cx="${toX(0)}" cy="${toY(0)}" r="3" fill="#111"/>`);
    const method = fastest.alpha === "flip" ? "flip & burn" : `nose ${fastest.alpha}°`;
    parts.push(`<text x="${ox + 10}" y="${oy + 18}" font-weight="bold">${xml(hull.label)}</text>`);
    parts.push(`<text x="${ox + 10}" y="${oy + panel + 2}" fill="#444">${xml(method)}: ${f(fastest.uTurn)} turns, depth ${f(fastest.depth, 1)} HL (grid 1 HL)</text></g>`);
  });
  parts.push("</svg>");
  return parts.join("\n");
}
