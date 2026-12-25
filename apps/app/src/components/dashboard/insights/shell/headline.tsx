import { Fragment } from "react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface HeadlineProps {
    className?: string;
    /** The supporting line under the sentence. */
    support?: ReactNode;
    /** The large sentence, the h1 of the section. */
    title: ReactNode;
}

/** A section's large sentence and one support line; both accept inline HeadlineFigure values. */
export function Headline({ className, support, title }: HeadlineProps) {
    return (
        <div className={cn("pt-8 pb-6 max-md:pt-5 max-md:pb-4", className)}>
            <h1 className="text-app-display text-app-ink min-w-0 font-semibold text-balance">{title}</h1>
            {support === undefined || support === null ? null : (
                <p className="text-app-title text-muted-foreground mt-2.5 min-w-0 leading-5">{support}</p>
            )}
        </div>
    );
}

/** A figure inside a sentence: proportional Geist with tabular figures, never the mono face. */
export function HeadlineFigure({ children, className }: { children: ReactNode; className?: string }) {
    return <span className={cn("text-app-ink font-sans tabular-nums", className)}>{children}</span>;
}

const MARK = "\uE000";

export const token = (slot: string) => `${MARK}${slot}${MARK}`;

export const figure = (value: string) => <HeadlineFigure>{value}</HeadlineFigure>;

export function marked(template: string, nodes: Record<string, ReactNode>): ReactNode {
    const keys = Object.keys(nodes);
    if (keys.length === 0) {
        return template;
    }
    const pattern = new RegExp(`(${keys.join("|")})`, "u");
    return template
        .split(pattern)
        .filter((part) => part !== "")
        .map((part, index) => {
            const node = nodes[part];
            return node === undefined ? part : <Fragment key={index}>{node}</Fragment>;
        });
}
