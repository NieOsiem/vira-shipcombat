import { hullV07, hullV08 } from "./model.mjs";

/**
 * 0.7 ships as flown in the playtest (live campaign data, DesignPlan0.8.md §0.1). The engine's distance
 * unit is one grid square (scripts/foundry/scene-geometry.js), and a Medium token is one square, so
 * 0.7 stats are already in HL: no conversion. Starting power: Engines 3 (×1.00) except Perła at
 * Engines 4 (×1.25, which also scales rotation); pivot is the Inertial Anchor at its starting power.
 */
export const LEGACY = [
  hullV07({ id: "canadensis-07", label: "Canadensis 0.7 (anchor 60°)", vmax: 30, main: 6, reverse: 3, lateral: 2, rotation: 60, pivot: 60 }),
  hullV07({ id: "canadensis-07-noanchor", label: "Canadensis 0.7 (no anchor)", vmax: 30, main: 6, reverse: 3, lateral: 2, rotation: 60, pivot: 0 }),
  hullV07({ id: "gnat-07", label: "Gnat 0.7 (anchor 45°)", size: 0.5, vmax: 26, main: 6, reverse: 4, lateral: 2, rotation: 60, pivot: 45 }),
  hullV07({ id: "perla-07", label: "Perła 0.7 (Engines 4, anchor 60°)", vmax: 36, main: 10, reverse: 3.75, lateral: 2.5, rotation: 75, pivot: 60 }),
];

/** 0.8 hull from absolute drive values: agility and shares are derived. */
const fromDrives = ({ main, reverse, lateral, ...spec }) =>
  hullV08({ ...spec, k: main / spec.vmax, reverseShare: reverse / main, lateralShare: lateral / main });

/**
 * 0.8 working numbers (DesignPlan0.8.md §3.8, rev 9): the round-6 scale (about 4–6× tighter than
 * the playtest), in 0.25 steps. The heavy is the 90°/turn "brick" that lives on broadsides.
 */
export const CANDIDATES = [
  fromDrives({ id: "corvette-08", label: "Corvette 0.8", size: 1, vmax: 5, main: 4, reverse: 3, lateral: 1.25, rotation: 180, hardEvasion: true }),
  fromDrives({ id: "fighter-08", label: "Fighter 0.8", size: 0.5, vmax: 7, main: 9, reverse: 7, lateral: 3, rotation: 300, hardEvasion: true }),
  fromDrives({ id: "heavy-08", label: "Heavy 0.8", size: 1.5, vmax: 3.5, main: 1.75, reverse: 1.25, lateral: 0.5, rotation: 90 }),
];
