import { GestureHandlerRootView } from "react-native-gesture-handler";

import type { SheetGestureRootProps } from "./sheet-gesture-root";

const FILL = { flex: 1 } as const;

/** Sized by its content: the sheet fits to it, so the root must not take `flex: 1`. */
export const FIT_CONTENT = { alignSelf: "stretch" } as const;

export function SheetGestureRoot({ children, fill = false, style }: SheetGestureRootProps) {
    return <GestureHandlerRootView style={fill ? [FILL, style] : style}>{children}</GestureHandlerRootView>;
}
