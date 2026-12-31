import { OverlayHost } from "@ui-sdk/react/overlays";
import { Toast, ToastAction, ToastClose, ToastDescription, ToastTitle } from "@ui-sdk/react/toast";
import type { ToastRegionProps } from "@ui-sdk/react/toast";

import { popupContainer } from "./popup-container";

import "./toast.css";

export { toast } from "@ui-sdk/react/toast";

const VISIBLE = 3;

const renderToast: ToastRegionProps["children"] = (_toast, { index }) => {
    const hidden = index >= VISIBLE;
    return (
        <Toast
            data-hidden={hidden ? "" : undefined}
            inert={hidden}
            className="rounded-app-lg border-app-strong bg-app-float text-app-body text-app-ink flex min-h-14 w-full items-center gap-3 border py-2 pr-2 pl-4 font-sans shadow-(--shadow-app-popover)"
        >
            {/* First in the markup and last on screen, so Tab reaches Close before the action, as it always has. */}
            <ToastClose
                aria-label="Close toast"
                className="text-app-muted! hover:bg-app-hover! hover:text-app-ink! focus-visible:outline-app-tint order-last inline-flex size-8 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 [&_svg]:size-3.5"
            >
                <svg
                    aria-hidden="true"
                    fill="none"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.5"
                    viewBox="0 0 24 24"
                >
                    <line x1="18" x2="6" y1="6" y2="18" />
                    <line x1="6" x2="18" y1="6" y2="18" />
                </svg>
            </ToastClose>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <ToastTitle className="text-app-body font-medium" />
                <ToastDescription className="text-app-label text-app-muted! block truncate" />
            </div>
            <ToastAction className="rounded-app-sm text-app-body text-app-tint hover:bg-app-hover focus-visible:outline-app-tint inline-flex shrink-0 items-center px-2.5 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2" />
        </Toast>
    );
};

/**
 * A Base UI modal hides the rest of the page from screen readers, live regions excepted. This region is not
 * one, so the attribute comes off again, until the last Base UI modal has left the app.
 */
function keepReadable(region: HTMLElement) {
    const observer = new MutationObserver(() => region.removeAttribute("aria-hidden"));
    observer.observe(region, { attributeFilter: ["aria-hidden"], attributes: true });
    return () => observer.disconnect();
}

/** Mounted once at the root: shows what `toast()` opens, in the top layer, above every dialog and sheet. */
export function Toaster() {
    return (
        <OverlayHost
            toast={{
                align: "center",
                children: renderToast,
                className: "ph-no-capture",
                container: popupContainer,
                // UI SDK stops the clock of a toast past its limit, so an old Retry could come back much later.
                // Every toast counts down here, and the stack shows the newest three.
                maxVisible: Infinity,
                // A toast keeps counting down while another window has focus, as it always has.
                pauseOnWindowBlur: false,
                ref: keepReadable,
                shortcut: "alt+t",
            }}
        />
    );
}
