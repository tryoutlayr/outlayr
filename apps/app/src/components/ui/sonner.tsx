import { useSyncExternalStore } from "react";
import type { CSSProperties } from "react";
import { Toaster as Sonner } from "sonner";
import type { ToasterProps } from "sonner";

import { cn } from "@/lib/utils";

import "./popup-motion.css";

const subscribeTheme = (onChange: () => void) => {
    const observer = new MutationObserver(onChange);
    observer.observe(document.documentElement, { attributeFilter: ["data-theme"], attributes: true });
    return () => observer.disconnect();
};
const readTheme = (): ToasterProps["theme"] => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");
const serverTheme: ToasterProps["theme"] = "light";

const icons = { error: null, info: null, loading: null, success: null, warning: null };

const classNames = {
    toast: "flex min-h-14 w-full items-center gap-3 rounded-app-lg border border-app-strong bg-app-float py-2 pr-2 pl-4 font-sans text-app-body text-app-ink shadow-(--shadow-app-popover)",
    content: "flex min-w-0 flex-1 flex-col gap-0.5",
    title: "text-app-body font-medium",
    description: "block truncate text-app-label text-app-muted!",
    actionButton:
        "inline-flex shrink-0 items-center rounded-app-sm px-2.5 py-2 text-app-body font-medium text-app-tint hover:bg-app-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-tint",
    closeButton:
        "order-last inline-flex size-8 shrink-0 items-center justify-center rounded-full text-app-muted! hover:bg-app-hover! hover:text-app-ink! focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-tint [&_svg]:size-3.5",
};

export function Toaster({ className, style, toastOptions, ...props }: ToasterProps) {
    const theme = useSyncExternalStore(subscribeTheme, readTheme, () => serverTheme);
    // SAFETY: Sonner reads these custom properties as its card and stack dimensions.
    const widthStyle = {
        "--width": "25rem",
        "--normal-bg": "var(--color-app-float)",
        "--normal-bg-hover": "var(--color-app-hover)",
        "--normal-border": "var(--color-app-strong)",
        "--normal-border-hover": "var(--color-app-strong)",
        "--normal-text": "var(--color-app-ink)",
        ...style,
    } as CSSProperties;
    return (
        <Sonner
            closeButton
            className={cn("group ph-no-capture", className)}
            duration={5000}
            icons={icons}
            position="bottom-center"
            mobileOffset={{ bottom: "calc(1rem + var(--app-bottom-bar, 0px))" }}
            style={widthStyle}
            theme={theme}
            toastOptions={{
                ...toastOptions,
                classNames: { ...classNames, ...toastOptions?.classNames },
                unstyled: true,
            }}
            {...props}
        />
    );
}
