import { useMirror } from "@outlayr/shared/lifecycle";
import { useRef } from "react";
import type { ReactNode } from "react";

export function WizardFocus({ children, step, back }: { children: ReactNode; step: string; back: boolean }) {
    const root = useRef<HTMLDivElement>(null);
    const edits = useRef(new Map<string, string>());
    const remember = (target: EventTarget) => {
        if (target instanceof Element) {
            const key = target.closest<HTMLElement>("[data-edit]")?.dataset.edit;
            if (key) {
                edits.current.set(step, key);
            }
        }
    };
    useMirror([step], () => {
        const page = root.current;
        if (!page) {
            return;
        }
        const key = edits.current.get(step);
        const recovery = page.querySelector<HTMLElement>("[data-recovery]:enabled");
        if (back && key && !recovery) {
            const control = [...page.querySelectorAll<HTMLElement>("[data-edit]")].find(
                (item) => item.dataset.edit === key && item.getClientRects().length > 0
            );
            if (control) {
                control.focus();
                if (document.activeElement === control) {
                    return;
                }
            }
        }
        page.closest<HTMLElement>('[data-scroll-restoration-id="dashboard-content"]')?.scrollTo(0, 0);
        const title = page.querySelector<HTMLElement>("[data-step-title]");
        const heading = title?.getClientRects().length ? title : page.querySelector("h1");
        (recovery ?? heading)?.focus({ preventScroll: !recovery });
    });
    return (
        <div
            className="flex min-h-full min-w-0 flex-1 flex-col"
            ref={root}
            onClickCapture={(event) => remember(event.target)}
            onFocusCapture={(event) => remember(event.target)}
        >
            {children}
        </div>
    );
}
