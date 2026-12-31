import "./page-motion.css";

/** For a page's rows. React takes them away at once, so a copy slides out while the next page slides in. */
export function slideOut(rows: HTMLElement | null) {
    if (!rows) {
        return;
    }
    // A ref lets go while its element still stands as it was drawn.
    return () => {
        const palette = rows.closest<HTMLElement>('[data-slot="command"]');
        const copy = rows.cloneNode(true);
        if (
            !palette ||
            !(copy instanceof HTMLElement) ||
            window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ) {
            return;
        }
        copy.style.height = `${rows.offsetHeight}px`;
        const scrolled = rows.querySelector('[data-slot="command-list"]')?.scrollTop ?? 0;
        queueMicrotask(() => {
            const next = palette.querySelector<HTMLElement>('[data-slot="palette-page"]');
            const popup = palette.parentElement;
            const { depth, turn } = palette.dataset;
            // Typing a quick expense, or closing, takes the rows away without turning a page.
            if (!popup || !turn || !next || next.dataset.page === rows.dataset.page) {
                return;
            }
            // Turned again before the last turn ended: only the newest page still slides out.
            popup.querySelector("[data-palette-leaving]")?.remove();
            const clip = document.createElement("div");
            clip.ariaHidden = "true";
            clip.inert = true;
            Object.assign(clip.dataset, { depth, paletteLeaving: "", turn });
            clip.className = "pointer-events-none absolute inset-x-0 overflow-hidden";
            // The kit finds its rows by id and by slot, and these are no longer its rows.
            for (const each of [copy, ...copy.querySelectorAll("[id]")]) {
                each.removeAttribute("id");
            }
            delete copy.dataset.slot;
            clip.append(copy);
            popup.append(clip);
            // Where the next page stands: the trail has already moved everything below it.
            clip.style.top = `${next.offsetTop}px`;
            clip.style.bottom = `${palette.querySelector<HTMLElement>('[data-slot="palette-footer"]')?.offsetHeight ?? 0}px`;
            const list = copy.querySelector('[data-slot="command-list"]');
            if (list) {
                list.scrollTop = scrolled;
            }
            copy.addEventListener("animationend", ({ target }) => (target === copy ? clip.remove() : undefined));
        });
    };
}
