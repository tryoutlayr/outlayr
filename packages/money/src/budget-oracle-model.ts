import * as fc from "fast-check";

export type Spot = "start" | "startPlus" | "mid" | "endMinus" | "end";

const spots: readonly Spot[] = ["start", "startPlus", "mid", "endMinus", "end"];
export const spotArb = fc.constantFrom(...spots);

export function spotIn(spot: Spot, from: number, to: number): number {
    switch (spot) {
        case "start": {
            return from;
        }
        case "startPlus": {
            return from + 1;
        }
        case "mid": {
            return from + Math.floor((to - from) / 2);
        }
        case "endMinus": {
            return to - 1;
        }
        case "end": {
            return to;
        }
        default: {
            return from;
        }
    }
}
