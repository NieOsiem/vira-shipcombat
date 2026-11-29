import { hullV07, hullV08 } from "./model.mjs";

/**
 * 0.7 ships as flown in the playtest (live campaign data, DesignPlan0.8.md §0.1), converted to
 * HL (÷ 5 scene units). Starting power: Engines 3 (×1.00) except Perła at Engines 4 (×1.25, which
 * also scales rotation); pivot is the Inertial Anchor at its starting Inertia power.
 */
export const LEGACY = [
  hullV07({ id: "canadensis-07", label: "Canadensis 0.7 (anchor 60°)", vmax: 6, main: 1.2, reverse: 0.6, lateral: 0.4, rotation: 60, pivot: 60 }),
  hullV07({ id: "canadensis-07-noanchor", label: "Canadensis 0.7 (no anchor)", vmax: 6, main: 1.2, reverse: 0.6, lateral: 0.4, rotation: 60, pivot: 0 }),
  hullV07({ id: "gnat-07", label: "Gnat 0.7 (anchor 45°)", size: 0.5, vmax: 5.2, main: 1.2, reverse: 0.8, lateral: 0.4, rotation: 60, pivot: 45 }),
  hullV07({ id: "perla-07", label: "Perła 0.7 (Engines 4, anchor 60°)", vmax: 7.2, main: 2.0, reverse: 0.75, lateral: 0.5, rotation: 75, pivot: 60 }),
];

/**
 * 0.8 working numbers after the simulator pass (DesignPlan0.8.md §3.4 / §3.8, rev 5). Rotation sits
 * in the decided ranges (corvette 180–200°/turn, fighter 280–320°/turn); the heavy is not tuned yet.
 */
export const CANDIDATES = [
  hullV08({ id: "corvette-08", label: "Corvette 0.8", size: 1, vmax: 3.5, k: 0.8, reverseShare: 0.75, rotation: 190, hardEvasion: true }),
  hullV08({ id: "fighter-08", label: "Fighter 0.8", size: 0.5, vmax: 5, k: 1.3, reverseShare: 0.75, rotation: 300, hardEvasion: true }),
  hullV08({ id: "heavy-08", label: "Heavy 0.8 (untuned)", size: 1.5, vmax: 2.5, k: 0.4, reverseShare: 0.6, rotation: 150 }),
];
