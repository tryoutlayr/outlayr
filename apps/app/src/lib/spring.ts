const frequencies = { track: 44, settle: 30, glide: 21 };
export type SpringPreset = keyof typeof frequencies;

type Tick = (seconds: number, immediate?: boolean) => boolean;
type Clock = (tick: Tick) => () => void;

const active = new Set<Tick>();
let cancel: (() => void) | undefined;

function frames(tick: Tick) {
    let last = performance.now();
    function next(now: number) {
        const elapsed = Math.max(0, now - last);
        last = now;
        if (tick(elapsed / 1000)) {
            id = requestAnimationFrame(next);
        }
    }
    let id = requestAnimationFrame(next);
    return () => cancelAnimationFrame(id);
}

let clock: Clock = frames;

// The renderer steps motion before measuring the glass. A separate RAF would sample the preceding frame.
export function setSpringClock(driver: Clock) {
    clock = driver;
    if (cancel) {
        cancel();
        cancel = clock(advance);
    }
}

function advance(seconds: number) {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const tick of active) {
        if (!tick(seconds, reduced)) {
            active.delete(tick);
        }
    }
    if (!active.size) {
        cancel = undefined;
    }
    return active.size > 0;
}

export function createSpring<Key extends string>(
    initial: Record<Key, number>,
    preset: SpringPreset,
    write: (frame: Readonly<Record<Key, number>>, speed: number) => void
) {
    const position = { ...initial };
    const velocity = { ...initial };
    const keys: Key[] = [];
    for (const key in initial) {
        if (Object.hasOwn(initial, key)) {
            keys.push(key);
            velocity[key] = 0;
        }
    }
    const omega = frequencies[preset];
    let target = initial;

    function tick(seconds: number, immediate = false) {
        // Exact critically damped solution, so a dropped frame cannot destabilise the spring.
        const decay = immediate ? 0 : Math.exp(-omega * seconds);
        let moving = false;
        let fastest = 0;
        for (const key of keys) {
            const offset = position[key] - target[key];
            const slope = velocity[key] + omega * offset;
            const remaining = (offset + slope * seconds) * decay;
            const speed = (velocity[key] - omega * slope * seconds) * decay;
            const resting = Math.abs(remaining) < 0.01 && Math.abs(speed) < 0.1;
            velocity[key] = resting ? 0 : speed;
            position[key] = resting ? target[key] : target[key] + remaining;
            fastest = Math.max(fastest, Math.abs(velocity[key]));
            if (!resting) {
                moving = true;
            }
        }
        write(position, fastest);
        return moving;
    }

    function stop() {
        if (active.delete(tick) && !active.size) {
            cancel?.();
            cancel = undefined;
        }
        for (const key of keys) {
            velocity[key] = 0;
        }
    }

    function jump(next: Record<Key, number>) {
        stop();
        target = next;
        tick(0, true);
    }

    function to(next: Record<Key, number>) {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            jump(next);
            return;
        }
        target = next;
        active.add(tick);
        cancel ??= clock(advance);
    }

    return { jump, stop, to };
}
