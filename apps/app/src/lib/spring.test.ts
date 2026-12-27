import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { createSpring } from "./spring";

let reduced = false;
const pending = new Set<FrameRequestCallback>();
let time = 0;

function frame(ms: number) {
    time += ms;
    const due = [...pending];
    pending.clear();
    for (const step of due) {
        step(time);
    }
}

beforeEach(() => {
    reduced = false;
    time = 0;
    vi.stubGlobal("performance", { now: () => time });
    vi.stubGlobal("window", { matchMedia: () => ({ matches: reduced }) });
    vi.stubGlobal("requestAnimationFrame", (step: FrameRequestCallback) => {
        pending.add(step);
        return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => pending.clear());
});

afterEach(() => {
    frame(3000);
    vi.unstubAllGlobals();
});

it("keeps momentum through a reversal, then lands exactly even after a long frame", () => {
    let x = 0;
    const spring = createSpring({ x }, "settle", (point) => {
        ({ x } = point);
    });
    spring.to({ x: 100 });
    frame(32);
    const before = x;
    expect(before).toBeGreaterThan(0);
    spring.to({ x: 0 });
    frame(2);
    expect(x).toBeGreaterThan(before);
    frame(1500);
    expect(x).toBe(0);
    expect(pending.size).toBe(0);
});

it("settles simultaneous moves and resizes on one clock and stops scheduling work", () => {
    const box = { x: 0, y: 4, width: 32, height: 18 };
    const point = { x: 0 };
    const lens = createSpring(box, "glide", (next) => Object.assign(box, next));
    const marker = createSpring(point, "track", (next) => Object.assign(point, next));
    lens.to({ x: 112, y: -20, width: 99, height: 40 });
    marker.to({ x: 23 });
    for (let i = 0; i < 90; i += 1) {
        expect(pending.size).toBeLessThanOrEqual(1);
        frame(16);
    }
    expect(box).toEqual({ x: 112, y: -20, width: 99, height: 40 });
    expect(point.x).toBe(23);
    expect(pending.size).toBe(0);
});

it("lands immediately on reduced motion, including when enabled mid-flight", () => {
    let x = 0;
    const spring = createSpring({ x }, "settle", (next) => {
        ({ x } = next);
    });
    spring.to({ x: 60 });
    frame(16);
    reduced = true;
    frame(16);
    expect(x).toBe(60);
    spring.to({ x: 120 });
    expect(x).toBe(120);
    expect(pending.size).toBe(0);
});
