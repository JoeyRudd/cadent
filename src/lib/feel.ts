// How a run felt, as the check-in asks it: four plain choices stored on the 1–10 effort scale, so
// older 1–10 check-ins and Claude's still read. Pure, so the client form can use it too.

export type Feel = "Easy" | "Steady" | "Hard" | "All out";

/** The choices in order, each with the effort it saves as. */
export const FEELS: { feel: Feel; effort: number }[] = [
  { feel: "Easy", effort: 3 },
  { feel: "Steady", effort: 5 },
  { feel: "Hard", effort: 7 },
  { feel: "All out", effort: 9 },
];

/** The choice a saved 1–10 effort shows as: 1–3 Easy, 4–5 Steady, 6–7 Hard, 8–10 All out. */
export function feelOf(effort: number): Feel {
  if (effort <= 3) return "Easy";
  if (effort <= 5) return "Steady";
  if (effort <= 7) return "Hard";
  return "All out";
}
