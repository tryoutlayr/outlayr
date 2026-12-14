import { useMirror, useTimers } from "@outlayr/shared/lifecycle";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

const PRINT_CSS = `
#rp-print { position: fixed; top: 0; left: -10000px; width: 1000px; visibility: hidden; pointer-events: none; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
#rp-print * { animation: none !important; }
#rp-print table { font-size: 12px; }
#rp-print thead { display: table-header-group; }
#rp-print th { white-space: normal; }
#rp-print tr { break-inside: avoid; }
#rp-print .overflow-x-auto { overflow: visible; }
#rp-print [data-slot="table-head"], #rp-print [data-slot="table-cell"] { position: static; min-width: 0; height: auto; padding: 4px; font-size: 10px; }
@media print {
    body > *:not(#rp-print) { display: none !important; }
    #rp-print { position: static; width: auto; visibility: visible; padding: 0; color: var(--color-app-ink); background: var(--color-app-float); }
    @page { margin: 12mm; }
}`;

interface PrintSheetProps {
    children: ReactNode;
    onDone: () => void;
    title: string;
}

/** Prints what it holds through the browser's own print dialog, in the light theme whatever the app wears. */
export function PrintSheet({ children, onDone, title }: PrintSheetProps) {
    const timers = useTimers();
    useMirror([onDone, title], () => {
        const root = document.documentElement;
        const { theme } = root.dataset;
        const previousTitle = document.title;
        root.dataset.theme = "light";
        document.title = title;
        const restore = () => {
            if (theme === undefined) {
                delete root.dataset.theme;
            } else {
                root.dataset.theme = theme;
            }
            document.title = previousTitle;
        };
        const finish = () => {
            restore();
            onDone();
        };
        window.addEventListener("afterprint", finish, { once: true });
        const frame = timers.frame(() => window.print());
        return () => {
            frame();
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
