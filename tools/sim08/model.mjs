/**
 * Draft 0.8 movement model (DesignPlan0.8.md §3.2–3.5) plus a 0.7 approximation for baselines.
 * Pure ES module with no imports, so the same file runs under Bun and in a browser page.
 *
 * Units: HL (one Medium hull length = one grid square = one engine distance unit) for distance, HL/turn for speed and Δv,
 * degrees/turn for rotation and pivot rates, turns for time. Angles in state are radians,
 * measured counter-clockwise from +x.
 *
 * 0.8: one output pool per turn shared by thrust (max over axes, as 0.7) and rotation; speed is
 * clamped to the cap continuously; Afterburner raises cap and main thrust for one activation and
 * speed clamps back to base Vmax when the activation ends.
 * 0.7 approximation: thrust uses the timeline, facing rotation is a free per-turn budget applied
 * instantly, Vector Authority pivot is a free per-turn budget applied uniformly while requested.
 * 0.7 has no cap, but players avoid overspeed Hull damage, so its Safe Velocity is treated as one.
 */

export const DEG = Math.PI / 180;
export const DEFAULT_STEPS = 240;

const EPS = 1e-9;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
export const speedOf = (state) => Math.hypot(state.vx, state.vy);
export const headingOf = (state) => Math.atan2(state.vy, state.vx);

/** 0.8 hull from design-language stats: main = k · Vmax, reverse/lateral as shares of main. */
export function hullV08(spec) {
  const main = spec.k * spec.vmax;
  return {
    model: "v08",
    id: spec.id,
    label: spec.label ?? spec.id,
    size: spec.size ?? 1,
    vmax: spec.vmax,
    k: spec.k,
    main,
    reverseShare: spec.reverseShare ?? 0.7,
    lateralShare: spec.lateralShare ?? 0.33,
    reverse: main * (spec.reverseShare ?? 0.7),
    lateral: main * (spec.lateralShare ?? 0.33),
    rotation: spec.rotation,
    hardEvasion: spec.hardEvasion ?? false,
    abCap: spec.abCap ?? 1.5,
    abThrust: spec.abThrust ?? 1.5,
  };
}

/** 0.7 hull in HL (= engine DU, unconverted): { vmax (Safe Velocity), main, reverse, lateral, rotation, pivot }. */
export function hullV07(spec) {
  return { model: "v07", size: 1, pivot: 0, hardEvasion: false, ...spec, k: spec.main / spec.vmax };
}

export function initState({ speed = 0, heading = 0, facing = heading, x = 0, y = 0 } = {}) {
  return {
    x,
    y,
    vx: speed * Math.cos(heading * DEG),
    vy: speed * Math.sin(heading * DEG),
    facing: facing * DEG,
  };
}

/** §3.5: idle share → evasion, gated by helm and ≥ 30% of base Vmax. */
export function evasionFor(hull, idle, speed, helm = true) {
  if (!helm || speed < 0.3 * hull.vmax - EPS) return 0;
  if (hull.hardEvasion && idle >= 0.3 - EPS) {
    return Math.min(4, 2 + (speed >= 0.5 * hull.vmax - EPS ? 1 : 0) + (speed >= 0.9 * hull.vmax - EPS ? 1 : 0));
  }
  return idle >= 0.2 - EPS ? 2 : 0;
}

/**
 * Integrates whole activations. `controller(view)` returns an intent each step:
 *   { facing?: target facing (rad), fwd?: −1..1 (share of main / reverse), lat?: −1..1, pivot?: −1|0|1 }
 * Options:
 *   turns, steps, until(view) → stop, afterburner: boolean | (turnIndex) → boolean,
 *   outputBudget: max output share used per turn (0.8 keeps Standard evasion), helm, record.
 */
export function simulate(hull, start, controller, options = {}) {
  const steps = options.steps ?? DEFAULT_STEPS;
  const h = 1 / steps;
  const maxTurns = options.turns ?? 8;
  const budget = options.outputBudget ?? 1;
  const record = options.record ?? true;
  const state = { ...start };
  const path = record ? [snapshot(state, 0)] : [];
  const turns = [];
  let time = 0;
  let stopped = false;

  for (let turn = 0; turn < maxTurns && !stopped; turn += 1) {
    const afterburner =
      hull.model === "v08" &&
      (typeof options.afterburner === "function" ? options.afterburner(turn) : Boolean(options.afterburner));
    const cap = hull.vmax * (afterburner ? hull.abCap : 1);
    const mainMultiplier = afterburner ? hull.abThrust : 1;
    let used = 0;
    let lostDv = 0;
    let rotationLeft = hull.rotation;
    let pivotLeft = hull.pivot ?? 0;

    for (let step = 0; step < steps; step += 1) {
      const view = { state, time, turn, turnTime: step * h, hull, speed: speedOf(state), heading: headingOf(state), used };
      if (options.until?.(view)) {
        stopped = true;
        break;
      }
      const intent = controller(view) ?? {};
      let fwd = clamp(intent.fwd ?? 0, -1, 1);
      let lat = clamp(intent.lat ?? 0, -1, 1);
      let omega = 0;
      const budgetLeft = budget - used;

      if (hull.model === "v08") {
        if (budgetLeft <= EPS) {
          fwd = 0;
          lat = 0;
        } else {
          let rotationShare = 0;
          if (intent.facing != null) {
            const error = wrap(intent.facing - state.facing);
            rotationShare = Math.min(1, Math.abs(error) / (hull.rotation * DEG * h));
            omega = Math.sign(error) * rotationShare * hull.rotation * DEG;
          }
          let thrustShare = Math.max(Math.abs(fwd), Math.abs(lat));
          const room = Math.max(0, 1 - rotationShare);
          if (thrustShare > room) {
            const scale = thrustShare > EPS ? room / thrustShare : 0;
            fwd *= scale;
            lat *= scale;
            thrustShare = room;
          }
          let share = thrustShare + rotationShare;
          if (share * h > budgetLeft) {
            const scale = budgetLeft / (share * h);
            fwd *= scale;
            lat *= scale;
            omega *= scale;
            share *= scale;
          }
          used += share * h;
        }
      } else {
        if (intent.facing != null && rotationLeft > EPS) {
          const error = wrap(intent.facing - state.facing);
          const applied = Math.sign(error) * Math.min(Math.abs(error), rotationLeft * DEG);
          state.facing += applied;
          rotationLeft -= Math.abs(applied) / DEG;
        }
        if (budgetLeft <= EPS) {
          fwd = 0;
          lat = 0;
        }
        used += Math.max(Math.abs(fwd), Math.abs(lat)) * h;
        if (intent.pivot && pivotLeft > EPS) {
          const turnBy = Math.sign(intent.pivot) * Math.min(pivotLeft, hull.pivot * h);
          const c = Math.cos(turnBy * DEG);
          const s = Math.sin(turnBy * DEG);
          [state.vx, state.vy] = [state.vx * c - state.vy * s, state.vx * s + state.vy * c];
          pivotLeft -= Math.abs(turnBy);
        }
      }

      const mid = state.facing + (omega * h) / 2;
      const accelForward = fwd >= 0 ? fwd * hull.main * mainMultiplier : fwd * hull.reverse;
      const accelLateral = lat * hull.lateral;
      const ax = accelForward * Math.cos(mid) - accelLateral * Math.sin(mid);
      const ay = accelForward * Math.sin(mid) + accelLateral * Math.cos(mid);
      let nvx = state.vx + ax * h;
      let nvy = state.vy + ay * h;
      const nextSpeed = Math.hypot(nvx, nvy);
      if (nextSpeed > cap) {
        lostDv += nextSpeed - cap;
        nvx *= cap / nextSpeed;
        nvy *= cap / nextSpeed;
      }
      state.x += ((state.vx + nvx) / 2) * h;
      state.y += ((state.vy + nvy) / 2) * h;
      state.vx = nvx;
      state.vy = nvy;
      state.facing += omega * h;
      time += h;
      if (record) path.push(snapshot(state, time));
    }

    const partial = stopped;
    if (afterburner && !partial) {
      const speed = speedOf(state);
      if (speed > hull.vmax) {
        state.vx *= hull.vmax / speed;
        state.vy *= hull.vmax / speed;
      }
    }
    const speed = speedOf(state);
    const idle = Math.max(0, 1 - used);
    turns.push({ turn, partial, used, idle, speed, afterburner, lostDv, evasion: evasionFor(hull, idle, speed, options.helm ?? true), end: snapshot(state, time) });
  }
  return { state, path, turns, time };
}

function snapshot(state, time) {
  return { t: time, x: state.x, y: state.y, vx: state.vx, vy: state.vy, facing: state.facing };
}

/** Unwrapped change of velocity heading along a path (rad), sampled per step. */
function headingTracker(startHeading) {
  let last = startHeading;
  let total = 0;
  return (vx, vy) => {
    if (Math.hypot(vx, vy) < 1e-6) return total;
    const heading = Math.atan2(vy, vx);
    total += wrap(heading - last);
    last = heading;
    return total;
  };
}

/* ------------------------------------------------------------------ *
 * Metrics
 * ------------------------------------------------------------------ */

/** Standstill → Vmax on the main drive. */
export function accelerate(hull) {
  const run = simulate(hull, initState({ speed: 0 }), () => ({ facing: 0, fwd: 1 }), {
    turns: 12,
    until: (view) => view.speed >= hull.vmax - 1e-9,
  });
  return { time: run.time, distance: run.state.x, run };
}

/** Vmax → stop on the reverse drive alone (facing along the velocity). */
export function brakeRetro(hull) {
  const run = simulate(hull, initState({ speed: hull.vmax }), () => ({ fwd: -1 }), {
    turns: 20,
    until: (view) => view.state.vx <= 1e-6,
  });
  return { time: run.time, distance: run.state.x, run };
}

/**
 * Vmax → stop by flipping and burning the main drive.
 * 0.8: sequential preset (rotate, then burn). 0.7: rotation is free and budget-limited, so while the
 * nose is still swinging the best braking axis (main or reverse, plus laterals) is used.
 */
export function brakeFlip(hull, { afterburner = false } = {}) {
  const controller =
    hull.model === "v08"
      ? (view) => ({ facing: Math.PI, fwd: Math.abs(wrap(Math.PI - view.state.facing)) < 1e-6 ? 1 : 0 })
      : (view) => ({ facing: Math.PI, ...bestBrakingAxes(view) });
  const run = simulate(hull, initState({ speed: hull.vmax }), controller, {
    turns: 20,
    afterburner,
    until: (view) => view.state.vx <= 1e-6,
  });
  return { time: run.time, distance: run.state.x, run };
}

function bestBrakingAxes(view) {
  const { state, hull } = view;
  const speed = speedOf(state);
  if (speed < EPS) return {};
  const ux = state.vx / speed;
  const uy = state.vy / speed;
  const fx = Math.cos(state.facing);
  const fy = Math.sin(state.facing);
  const along = fx * ux + fy * uy; // facing · velocity
  const side = -fy * ux + fx * uy; // left-lateral · velocity
  const mainBrake = -along * hull.main;
  const reverseBrake = along * hull.reverse;
  return {
    fwd: mainBrake >= reverseBrake ? (mainBrake > 0 ? 1 : 0) : -1,
    lat: Math.abs(side) > 1e-3 ? -Math.sign(side) : 0,
  };
}

export function brake(hull) {
  const retro = brakeRetro(hull);
  const flip = brakeFlip(hull);
  return { retro, flip, best: retro.time <= flip.time ? { method: "retro", ...retro } : { method: "flip & burn", ...flip } };
}

/**
 * Hold the nose at `alpha` degrees off the velocity (left turn) with full main thrust, from
 * `startSpeed`. alpha 90 = pure turn at the cap; larger alphas also brake (tighter, slower).
 * 0.7 also spends its full pivot budget turning left every turn.
 */
export function turnAt(hull, { alpha = 90, startSpeed = hull.vmax, afterburner = false, outputBudget = 1, turns = 10, stopAtUTurn = true } = {}) {
  const track = headingTracker(0);
  let maxX = 0;
  let maxY = 0;
  let minSpeed = startSpeed;
  let t90 = null;
  let t180 = null;
  let uTurn = null;
  const headingAfter = [];
  const run = simulate(
    hull,
    initState({ speed: startSpeed }),
    (view) => {
      const turned = track(view.state.vx, view.state.vy);
      maxX = Math.max(maxX, view.state.x);
      maxY = Math.max(maxY, Math.abs(view.state.y));
      minSpeed = Math.min(minSpeed, view.speed);
      if (t90 == null && turned >= Math.PI / 2) t90 = view.time;
      if (t180 == null && turned >= Math.PI - 1e-6) t180 = view.time;
      if (uTurn == null && view.state.vx <= -0.5 * hull.vmax) uTurn = view.time;
      return { facing: view.heading + alpha * DEG, fwd: 1, pivot: 1 };
    },
    { turns, afterburner, outputBudget, until: stopAtUTurn ? () => uTurn != null : undefined },
  );
  for (const turn of run.turns) if (!turn.partial) headingAfter.push(headingTrackerFrom(run.path, turn.end.t));
  return {
    alpha,
    t90,
    t180,
    uTurn,
    depth: maxX,
    width: maxY,
    minSpeed,
    headingAfter, // degrees of course change at the end of each completed turn
    run,
  };
}

/** Course change (deg) along a recorded path up to time t. */
function headingTrackerFrom(path, t) {
  const track = headingTracker(Math.atan2(path[0].vy, path[0].vx));
  let total = 0;
  for (const point of path) {
    if (point.t > t + 1e-9) break;
    total = track(point.vx, point.vy);
  }
  return total / DEG;
}

/** Full course reversal by flip & burn: from Vmax heading +x until moving −x at ≥ 50% Vmax. */
export function reverseByFlip(hull, { afterburner = false } = {}) {
  let maxX = 0;
  const controller =
    hull.model === "v08"
      ? (view) => ({ facing: Math.PI, fwd: Math.abs(wrap(Math.PI - view.state.facing)) < 1e-6 ? 1 : 0 })
      : (view) => (view.state.vx > 0 ? { facing: Math.PI, ...bestBrakingAxes(view) } : { facing: Math.PI, fwd: 1 });
  const run = simulate(
    hull,
    initState({ speed: hull.vmax }),
    (view) => {
      maxX = Math.max(maxX, view.state.x);
      return controller(view);
    },
    { turns: 20, afterburner, until: (view) => view.state.vx <= -0.5 * hull.vmax },
  );
  return { alpha: "flip", uTurn: run.time, depth: maxX, width: Math.abs(run.state.y), run };
}

/** Fastest of the turn-at-alpha sweep and flip & burn, for "how quickly can it come back". */
export function bestUTurn(hull, options = {}) {
  const alphas = options.alphas ?? [90, 105, 120, 135, 150, 165];
  const candidates = [...alphas.map((alpha) => turnAt(hull, { alpha, ...options })), reverseByFlip(hull, options)].filter(
    (candidate) => candidate.uTurn != null,
  );
  const fastest = candidates.reduce((best, c) => (c.uTurn < best.uTurn ? c : best));
  const tightest = candidates.reduce((best, c) => (c.depth < best.depth ? c : best));
  return { fastest, tightest, candidates };
}

/** One straight turn from Vmax with Afterburner: distance gained over a normal turn. */
export function afterburnerDash(hull) {
  const run = simulate(hull, initState({ speed: hull.vmax }), () => ({ facing: 0, fwd: 1 }), { turns: 1, afterburner: true });
  return { distance: run.state.x, gain: run.state.x - hull.vmax };
}

/** Every headline metric for one hull; shared by run.mjs and tuner.html. */
export function summarize(hull) {
  const accel = accelerate(hull);
  const stop = brake(hull);
  const cap = turnAt(hull, { alpha: 90, turns: 3, stopAtUTurn: false });
  const evading = turnAt(hull, { alpha: 90, turns: 1, outputBudget: 0.8 });
  const slow = turnAt(hull, { alpha: 90, turns: 1, startSpeed: hull.vmax / 2 });
  const uTurn = bestUTurn(hull).fastest;
  const v08 = hull.model === "v08";
  const boostedTurn = v08 ? turnAt(hull, { alpha: 90, turns: 1, afterburner: true }) : null;
  // 0.8: a 180° flip spends pool share; 0.7: rotation was free but capped per turn.
  const flipShare = v08 ? Math.min(1, 180 / hull.rotation) : 0;
  const flip = { share: flipShare, turns: Math.max(1, 180 / hull.rotation), evasion: evasionFor(hull, 1 - flipShare, hull.vmax) };
  return {
    flip,
    accel: accel.time,
    brakeRetro: stop.retro.time,
    brakeFlip: stop.flip.time,
    bestBrake: { method: stop.best.method, time: stop.best.time, distance: stop.best.distance },
    turnCap1: cap.headingAfter[0],
    turnCap2: cap.headingAfter[1] - cap.headingAfter[0],
    turnCap3: cap.headingAfter[2] - cap.headingAfter[1],
    turnEvading1: evading.headingAfter[0],
    turnSlow1: slow.headingAfter[0],
    turnSlowSpeed: slow.run.turns[0].speed,
    turnAfterburner1: boostedTurn?.headingAfter[0] ?? null,
    uTurn: { method: uTurn.alpha === "flip" ? "flip & burn" : `nose ${uTurn.alpha}°`, time: uTurn.uTurn, depth: uTurn.depth, width: uTurn.width, path: uTurn.run.path, turns: uTurn.run.turns },
    capTurn: { path: cap.run.path, turns: cap.run.turns },
    afterburnerDash: v08 ? afterburnerDash(hull).gain : null,
    afterburnerBrake: v08 ? brakeFlip(hull, { afterburner: true }).time : null,
  };
}

/**
 * Fastest steady orbit (rad/turn) around a point at `radius` HL with the nose on the centre, as a
 * fixed-gun fighter circling its target: main thrust supplies the centripetal v²/r while rotation
 * follows the orbit at ω = v/r, so ω²·r/main + ω/rotation ≤ budget, and ω·r ≤ Vmax.
 */
export function orbitRate(hull, radius, budget = 1) {
  const a = radius / hull.main;
  const b = 1 / (hull.rotation * DEG);
  const omega = (-b + Math.sqrt(b * b + 4 * a * budget)) / (2 * a);
  return Math.min(omega, hull.vmax / radius);
}

/**
 * Working relative-motion bands (DesignPlan0.8.md §2), in HL/turn of effective motion:
 * upper edges for 0 / −2 / −4 / −6; anything faster is −8. Edges ≈ 30/45/60/75% of fighter Vmax 7,
 * rounded to 0.25 so every reference example keeps its penalty.
 * The 0.7 formula is kept: (transverse + 0.25 · radial) × projectile multiplier (0.7 §9.3).
 */
export const RELATIVE_MOTION_BANDS = [
  [2, 0],
  [3.25, -2],
  [4.25, -4],
  [5.25, -6],
];
export const PROJECTILE_MULTIPLIERS = { instant: 0.5, fast: 0.75, medium: 1, slow: 1.25, verySlow: 1.5 };

export function relativeMotionPenalty({ transverse, radial, projectileClass = "medium" }) {
  const effective = (Math.abs(transverse) + 0.25 * Math.abs(radial)) * PROJECTILE_MULTIPLIERS[projectileClass];
  for (const [edge, penalty] of RELATIVE_MOTION_BANDS) if (effective <= edge + 1e-9) return { effective, penalty };
  return { effective, penalty: -8 };
}
