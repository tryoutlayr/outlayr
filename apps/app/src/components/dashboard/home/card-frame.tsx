import type { ReactNode } from "react";

export const PANEL = "app-panel min-w-0 rounded-app-xl";
export const COMPACT =
    "@max-[40rem]:rounded-none @max-[40rem]:border-0 @max-[40rem]:bg-transparent @max-[40rem]:shadow-none";

export function PanelHeading({ action, children }: { action?: ReactNode; children: ReactNode }) {
    return (
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h2 className="text-app-title min-w-0 truncate font-semibold tracking-[-0.035em]">{children}</h2>
            {action ? <div className="flex max-w-full items-center gap-1.5">{action}</div> : null}
        </div>
    );
}

export function CardFrame({
    action,
    children,
    className = "",
    footer,
    title,
}: {
    action?: ReactNode;
    children?: ReactNode;
    className?: string;
    footer?: ReactNode;
    title: ReactNode;
}) {
    return (
        <section className={`${PANEL} ${COMPACT} ${className}`}>
            <div className="flex h-full min-w-0 flex-col p-5 @max-[40rem]:p-0">
                <PanelHeading action={action}>{title}</PanelHeading>
                <div className="@container mt-3 min-w-0">{children}</div>
                {footer ? (
                    <div className="border-app-rule text-app-caption mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-3">
                        {footer}
                    </div>
                ) : null}
            </div>
        </section>
    );
}
