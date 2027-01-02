import type { ReactNode } from "react";

interface KeyboardRoomProps {
    /** The screen's own background, which this replaces. */
    surface: string;
}

/** Ends its screen at the keyboard, so the last row can scroll clear. iOS scroll views do that themselves. */
export function KeyboardRoom(_props: KeyboardRoomProps): ReactNode {
    return null;
}
