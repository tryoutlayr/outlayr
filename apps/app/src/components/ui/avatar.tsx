import { AvatarFallback, Avatar as AvatarPrimitive } from "@ui-sdk/react/avatar";
import type { ComponentProps, CSSProperties } from "react";

import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

const TONES = {
    count: { face: "bg-app-count text-app-on-count font-app-sans text-app-caption" },
    person: {
        root: "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-foreground/10 after:ring-inset",
        face: "bg-[color-mix(in_oklab,var(--avatar-color)_22%,var(--card))] text-[calc(var(--avatar-size)*0.38)] tracking-tight text-[color-mix(in_oklab,var(--avatar-color)_70%,var(--foreground))]",
    },
    tint: {
        face: "text-app-caption tracking-normal bg-[color-mix(in_oklab,var(--color-app-tint)_24%,var(--color-app-group))] text-[color-mix(in_oklab,var(--color-app-tint),var(--foreground)_40%)]",
    },
} as const satisfies Record<string, { face: string; root?: string }>;

/** The same name always lands on the same one of the five chart colors. */
function colorOf(name: string) {
    let hash = 0;
    for (const char of name) {
        hash = Math.imul(hash * 31 + (char.codePointAt(0) ?? 0), 1);
    }
    return `var(--chart-${(Math.abs(hash) % 5) + 1})`;
}

/** First letter of the first and last words: "Noor al-Haddad" is "NA". */
function initialsOf(name: string) {
    const words = name.trim().split(/\s+/u);
    return [words[0], words.length > 1 ? words.at(-1) : undefined]
        .map((word = "") => [...word][0] ?? "")
        .join("")
        .toLocaleUpperCase();
}

/** Someone's initials. A "person" gets a color of their own. */
export function Avatar({
    className,
    name,
    size = 32,
    style,
    tone = "person",
    ...props
}: Omit<Styled<ComponentProps<typeof AvatarPrimitive>>, "children" | "style"> & {
    name: string;
    size?: number;
    style?: CSSProperties;
    tone?: keyof typeof TONES;
}) {
    const look: { face: string; root?: string } = TONES[tone];
    return (
        <AvatarPrimitive
            aria-label={name}
            className={cn(
                "relative inline-flex size-(--avatar-size) shrink-0 rounded-full align-middle select-none",
                look.root,
                className
            )}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- it draws initials, not a file an img could load.
            role="img"
            style={{ "--avatar-color": colorOf(name), "--avatar-size": `${size / 16}rem`, ...style }}
            {...props}
        >
            <AvatarFallback
                aria-hidden="true"
                className={cn("flex size-full items-center justify-center rounded-full font-medium", look.face)}
            >
                {initialsOf(name)}
            </AvatarFallback>
        </AvatarPrimitive>
    );
}
