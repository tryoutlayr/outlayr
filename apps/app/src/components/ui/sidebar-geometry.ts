// Adapted from PanelUI NavRail (MIT), web-v0.18.0

/** The rail's width: the one it is folded to, or the one it opens to. */
export function railWidth(collapsed: boolean, expanded: string, closed: string): string {
    return collapsed ? closed : expanded;
}

export type RovingKey = "ArrowDown" | "ArrowUp" | "Home" | "End";

/** Whether a key is one the rail answers with focus movement. */
export function isRovingKey(key: string): key is RovingKey {
    return key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End";
}

/**
 * The row focus should move to, or `null` when the key is not ours. Disabled rows are stepped over, and the
 * two arrows wrap at the ends; Home and End look inward from the ends so a disabled first or last row does
 * not swallow the jump.
 */
export function rovingIndex(key: string, current: number, disabled: readonly boolean[]): number | null {
    const count = disabled.length;
    if (count === 0) {
        return null;
    }
    const enabled = (index: number) => disabled[index] !== true;
    const inside = current >= 0 && current < count;

    if (key === "Home" || key === "End") {
        const step = key === "Home" ? 1 : -1;
        let index = key === "Home" ? 0 : count - 1;
        for (let moves = 0; moves < count; moves += 1) {
            if (enabled(index)) {
                return index;
            }
            index += step;
        }
        return null;
    }

    if (key !== "ArrowDown" && key !== "ArrowUp") {
        return null;
    }
    const step = key === "ArrowDown" ? 1 : -1;
    let index: number;
    if (inside) {
        index = current;
    } else {
        index = step > 0 ? -1 : count;
    }
    for (let moves = 0; moves < count; moves += 1) {
        index = (index + step + count) % count;
        if (enabled(index)) {
            return index;
        }
    }
    return null;
}
