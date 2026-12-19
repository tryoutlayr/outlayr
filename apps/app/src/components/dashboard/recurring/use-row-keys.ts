import { useEventListener } from "@outlayr/shared/lifecycle";

// Detail owns the global hotkeys. List navigation only handles keys from the current list or page body.
export function useRowKeys(enabled: boolean, openKey: string | null = null, collapse?: () => void) {
    useEventListener(
        (listener: (event: KeyboardEvent) => void) => {
            window.addEventListener("keydown", listener);
            return () => window.removeEventListener("keydown", listener);
        },
        (event) => {
            const { target, key } = event;
            if (
                !enabled ||
                event.defaultPrevented ||
                event.metaKey ||
                event.ctrlKey ||
                event.altKey ||
                event.isComposing ||
                !(target instanceof Element) ||
                (target !== document.body &&
                    target !== document.documentElement &&
                    !target.closest("[data-recurring-list]")) ||
                target.closest("input, textarea, select, [contenteditable=true], [role=dialog], [role=alertdialog]") ||
                document.querySelector("[aria-modal=true], [role=menu]")
            ) {
                return;
            }
            if (key === "Escape" && openKey && collapse) {
                event.preventDefault();
                collapse();
                document.querySelector<HTMLElement>(`[data-recurring-opener="${CSS.escape(openKey)}"]`)?.focus();
                return;
            }
            const direction = key.toLowerCase();
            if (direction !== "j" && direction !== "k") {
                return;
            }
            const rows = [
                ...document.querySelectorAll<HTMLElement>("[data-recurring-list] [data-recurring-opener]"),
            ].filter((row) => row.getClientRects().length > 0 && !row.closest("[inert]"));
            if (!rows.length) {
                return;
            }
            const current = target.closest("[data-row-head], [data-agenda-row], [data-month-row]") ?? target;
            const index = rows.findIndex(
                (row) =>
                    row === target ||
                    (current !== document.body && current !== document.documentElement && current.contains(row))
            );
            const next = direction === "j" ? index + 1 : (index === -1 ? rows.length : index) - 1;
            event.preventDefault();
            rows[(next + rows.length) % rows.length]?.focus();
        }
    );
}
