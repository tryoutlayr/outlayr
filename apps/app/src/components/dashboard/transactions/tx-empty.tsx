import type { ReactNode } from "react";

/** The Transactions empty: one centred title, one line and the tab's real action. */
export function TxEmpty({
    action,
    body,
    className,
    title,
}: {
    action?: ReactNode;
    body?: ReactNode;
    className?: string;
    title: ReactNode;
}) {
    return (
        <div className={`flex flex-col items-center justify-center gap-1.5 px-6 py-10 text-center ${className ?? ""}`}>
            <p className="text-app-title text-app-ink font-semibold">{title}</p>
            {body ? <p className="text-app-label text-muted-foreground max-w-[320px]">{body}</p> : null}
            {action ? (
                <div className="mt-2.5 flex flex-wrap justify-center gap-2" data-empty-action>
                    {action}
                </div>
            ) : null}
        </div>
    );
}
