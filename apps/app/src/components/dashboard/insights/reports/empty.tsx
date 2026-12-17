import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import type { ReactNode } from "react";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { cn } from "@/lib/utils";

import type { ReportWords } from "./words";

interface EmptyStateProps {
    action?: ReactNode;
    align?: "center" | "start";
    body: ReactNode;
    title: ReactNode;
}

/** A settled empty: a short title, one line and the screen's real action, with no outline around it. */
export function EmptyState({ action, align = "center", body, title }: EmptyStateProps) {
    const centered = align === "center";
    return (
        <Empty className={cn("py-10", centered ? "" : "items-start px-4 text-start")}>
            <EmptyHeader className={cn(centered ? "" : "items-start")}>
                <EmptyTitle className="text-app-body text-app-ink font-medium">{title}</EmptyTitle>
                <EmptyDescription className="text-app-label text-app-muted max-w-96">{body}</EmptyDescription>
            </EmptyHeader>
            {action === undefined ? null : (
                <EmptyContent className={cn("mt-0 flex-row flex-wrap", centered ? "justify-center" : "justify-start")}>
                    {action}
                </EmptyContent>
            )}
        </Empty>
    );
}

interface NoDataProps {
    body: string;
    onClear: () => void;
    words: ReportWords;
}

/** The report's empty state, with the filters that emptied it one press from gone. */
export function NoData({ body, onClear, words }: NoDataProps) {
    const { noData } = words.copy;
    return (
        <EmptyState
            action={
                <Button onClick={onClear} size="sm" type="button" variant="outline">
                    <Glyph icon={Cancel01Icon} size={16} />
                    {noData.clear}
                </Button>
            }
            body={body}
            title={noData.title}
        />
    );
}
