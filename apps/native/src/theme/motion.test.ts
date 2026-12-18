import { describe, expect, it } from "vite-plus/test";

import { SPRING, swiftUISpring } from "./motion";

describe("swiftUISpring", () => {
    // The press spring was tuned in SwiftUI terms first; a wrong conversion would split the blur from the hero.
    it("turns the press preset back into the SwiftUI spring it came from", () => {
        const { dampingFraction, response } = swiftUISpring(SPRING.press);
        expect(response).toBeCloseTo(0.25, 2);
        expect(dampingFraction).toBeCloseTo(0.7, 2);
    });
});
