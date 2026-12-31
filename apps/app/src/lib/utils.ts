import { clsx } from "clsx";
import type { ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const isAppToken = (value: string) => value.startsWith("app-");

// tailwind-merge only knows Tailwind's default scales: unregistered, text-app-label
// reads as a colour and drops text-muted-foreground.
const twMerge = extendTailwindMerge({
    extend: {
        theme: {
            ease: [isAppToken],
            radius: [isAppToken],
            spacing: [isAppToken],
            text: [
                "app-micro",
                "app-caption",
                "app-label",
                "app-body",
                "app-title",
                "app-compact",
                "app-brand",
                "app-heading",
                "app-figure",
                "app-display",
                "app-hero",
                "app-hero-lg",
                "app-field",
            ],
        },
    },
});

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}

/** A kit part's props with a plain class name: the kit also takes a function there, which `cn` cannot merge. */
export type Styled<Props> = Omit<Props, "className"> & { className?: string };
