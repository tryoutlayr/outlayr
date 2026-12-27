import { useLayoutMirror, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useLocation } from "@tanstack/react-router";
import { useRef } from "react";

import { createSpring } from "@/lib/spring";

export function SidebarHighlight() {
    const marker = useRef<HTMLDivElement>(null);
    const travelling = useRef(false);
    const spring = useRef<ReturnType<typeof createSpring<"y">>>(null);
    const section = useLocation({ select: ({ pathname }) => pathname.split("/")[1] });
    useLayoutMirror([section], () => {
        const node = marker.current;
        const rail = node?.parentElement;
        if (!node || !rail) {
            return;
        }
        let lastY: number | undefined;
        function align(travel: boolean) {
            const current = rail?.querySelector<HTMLElement>("[data-sidebar=menu-button][data-active]");
            if (!node || !rail || !current?.offsetHeight) {
                node?.setAttribute("hidden", "");
                lastY = undefined;
                return;
            }
            const y = current.getBoundingClientRect().top - rail.getBoundingClientRect().top + rail.scrollTop;
            if (y === lastY) {
                return;
            }
            lastY = y;
            const visible = !node.hidden;
            node.hidden = false;
            if (!spring.current) {
                spring.current = createSpring({ y }, "settle", (frame, speed) => {
                    travelling.current = speed > 0;
                    node.style.translate = `0 ${frame.y}px`;
                });
            }
            // A fold moves the row itself, so the marker sticks to it unless it is still on its way there.
            if (visible && (travel || travelling.current)) {
                spring.current.to({ y });
            } else {
                spring.current.jump({ y });
            }
        }
        align(true);
        const resize = new ResizeObserver(() => align(false));
        for (const group of rail.children) {
            if (group !== node) {
                resize.observe(group);
            }
        }
        return () => resize.disconnect();
    });
    useOnUnmount(() => spring.current?.stop());
    return (
        <div
            aria-hidden="true"
            hidden
            data-sidebar-highlight=""
            ref={marker}
            className="bg-sidebar-accent rounded-app-sm pointer-events-none absolute top-0 h-9.5"
        />
    );
}
