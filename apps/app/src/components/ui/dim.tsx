import { useState } from "react";
import type { ComponentProps } from "react";

const LIT = ':is([data-slot="dialog-backdrop"], [data-slot="alert-dialog-backdrop"])[data-open]:not([data-nested])';

/**
 * The element a dialog's dim renders. A dialog that replaces another mounts in the commit that drops the old one,
 * so a dim fading in from nothing would let the page blink between the two. One that mounts while another is lit
 * says so with `data-takes-over`, and its class starts it lit.
 */
export function Dim(props: ComponentProps<"div">) {
    const [takesOver] = useState(() => typeof document !== "undefined" && document.querySelector(LIT) !== null);
    // A layer of its own: merged with the dialog's once the fade ends, Chrome paints the tiles around it darker.
    return (
        <div
            {...props}
            data-takes-over={takesOver ? "" : undefined}
            style={{ ...props.style, willChange: "opacity" }}
        />
    );
}
