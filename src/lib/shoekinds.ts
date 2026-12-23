// What shoes are for and who makes them. Plain data, so forms can use it in the browser (shoes.ts is server-only).

import { longTime } from "./format";
import type { RunType } from "./plan";

/** The kinds of run a pair can be the usual one for. `runs` is the kind mid-sentence. */
export const SHOE_KINDS = [
  { kind: "easy", label: "Easy", runs: "easy runs" },
  { kind: "long", label: "Long", runs: "long runs" },
  { kind: "tempo", label: "Tempo", runs: "tempo runs" },
  { kind: "intervals", label: "Intervals", runs: "intervals" },
  { kind: "race", label: "Race", runs: "races" },
] as const satisfies readonly { kind: RunType; label: string; runs: string }[];
export type ShoeKind = (typeof SHOE_KINDS)[number]["kind"];

/** Which of the kinds a run counts as: recovery runs and shakeouts are easy, and so is a run the plan doesn't have. */
export function shoeKind(type: RunType | undefined) {
  return SHOE_KINDS.find((k) => k.kind === type) ?? SHOE_KINDS[0];
}

/** Brands to pick from. A pair can have any other brand, typed in. */
export const BRANDS = [
  {
    group: "Popular",
    names: ["Adidas", "Altra", "Asics", "Brooks", "Hoka", "Mizuno", "New Balance", "Nike", "On", "Puma", "Salomon", "Saucony"],
  },
  {
    group: "Chinese brands",
    names: ["361 Degrees", "Anta", "Bmai", "Do-win", "Erke", "Kailas", "Li-Ning", "Peak", "Qiaodan", "Xtep"],
  },
  {
    group: "More brands",
    names: [
      "Craft",
      "Decathlon Kiprun",
      "Diadora",
      "Inov8",
      "Karhu",
      "La Sportiva",
      "Merrell",
      "Mount to Coast",
      "Newton",
      "Nnormal",
      "Norda",
      "Reebok",
      "Scarpa",
      "Skechers",
      "Topo Athletic",
      "Under Armour",
      "Vivobarefoot",
      "Xero Shoes",
    ],
  },
] as const;

export type Shoe = {
  id: string;
  brand: string;
  model: string;
  /** What was already on them when added, and the time that took at the runner's usual pace. */
  start_m: number;
  start_s: number;
  retired: boolean;
};

/** A pair and everything on it: what it started with plus the runs done in it. */
export type WornShoe = Shoe & { distance_m: number; duration_s: number; runs: number };

/** The time in a pair: "about" when part of it was worked out from a distance. */
export function wornTime(shoe: WornShoe): string {
  return `${shoe.start_m > 0 ? "about " : ""}${longTime(shoe.duration_s)}`;
}

export function shoeName(shoe: Shoe): string {
  return `${shoe.brand} ${shoe.model}`;
}
