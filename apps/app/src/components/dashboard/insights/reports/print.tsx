import { useMirror, useTimers } from "@outlayr/shared/lifecycle";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

const PRINT_CSS = `
#rp-print { position: fixed; top: 0; left: -10000px; width: 11in; visibility: hidden; pointer-events: none; print-color-adjust: exact; -webkit-print-color-adjust: exact; background: var(--color-app-bg); color: var(--color-app-ink); }
#rp-print * { animation: none !important; transition: none !important; }
#rp-print table { font-size: var(--text-app-label); }
#rp-print thead { display: table-header-group; }
#rp-print th { white-space: normal; }
#rp-print tr { break-inside: avoid; }
#rp-print .overflow-x-auto { overflow: visible; }
#rp-print [data-slot="table-head"], #rp-print [data-slot="table-cell"] { position: static; min-width: 0; height: auto; min-height: 0; padding: 12px 8px; font-size: var(--text-app-label); }
#rp-print [data-slot="table-head"] { color: var(--color-app-muted); font-weight: 400; }
#rp-print .sticky { position: static; }
@media print {
    @page { size: letter landscape; margin: 0; }
    html, body { background: var(--color-app-bg); }
    body > *:not(#rp-print) { display: none !important; }
    #rp-print { position: static; width: auto; visibility: visible; pointer-events: auto; margin: 0; padding: 0; color: var(--color-app-ink); background: var(--color-app-bg); }
}`;

interface PrintSheetProps {
    children: ReactNode;
    onDone: () => void;
    title: string;
}

/** Prints what it holds through the browser's own print dialog, in the light paper palette whatever the app wears. */
export function PrintSheet({ children, onDone, title }: PrintSheetProps) {
    const timers = useTimers();
    useMirror([onDone, title], () => {
        const root = document.documentElement;
        const { theme } = root.dataset;
        const previousTitle = document.title;
        const previousColorScheme = root.style.colorScheme;
        root.dataset.theme = "light";
        root.style.colorScheme = "light";
        document.title = title;
        const restore = () => {
            if (theme === undefined) {
                delete root.dataset.theme;
            } else {
                root.dataset.theme = theme;
            }
            root.style.colorScheme = previousColorScheme;
            document.title = previousTitle;
        };
        const finish = () => {
            restore();
            onDone();
        };
        window.addEventListener("afterprint", finish, { once: true });
        timers.frame(() => timers.frame(() => window.print()));
        return () => {
            timers.clear();
            window.removeEventListener("afterprint", finish);
            restore();
        };
    });
    return createPortal(
        <div className="app-shell ph-no-capture" id="rp-print">
            <style>{PRINT_CSS}</style>
            {children}
        </div>,
        document.body
    );
}
