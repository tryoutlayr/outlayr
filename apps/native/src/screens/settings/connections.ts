import type { ReactNode } from "react";

import type { ConnectionState } from "@/components/settings/connection-status";
import { formatSentenceDate, formatTime } from "@/domain/dates";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

/** Something the user has connected. */
export interface Connection {
    readonly detail?: string;
    readonly id: string;
    readonly logo: (size: number) => ReactNode;
    readonly onPress: () => void;
    readonly state: ConnectionState;
    readonly title: string;
}

/** For a picture with no room for all of them. */
export const workingFirst = (connections: readonly Connection[]): readonly Connection[] => [
    ...connections.filter(({ state }) => state === "active"),
    ...connections.filter(({ state }) => state !== "active"),
];

/** Something the user can still connect. */
export interface ConnectionOffer {
    readonly id: string;
    readonly label: string;
    readonly logo: ReactNode;
    readonly onPress: () => void;
}

/** What one kind of connection adds to the hub: its rows, and its tile while there is more to connect. */
export interface ConnectionSource {
    readonly connections: readonly Connection[];
    readonly offers: readonly ConnectionOffer[];
}

/** Hidden here: this build, this device or this account cannot have it. */
export const NO_SOURCE: ConnectionSource = { connections: [], offers: [] };

/** A day inside a sentence: "today", "yesterday", else its date. */
export function dayInWords(at: number, now: number, t: TranslateFn, language: Language): string {
    const day = new Date(at);
    const today = new Date(now);
    if (day.toDateString() === today.toDateString()) {
        return t("transaction.sentence.when.today");
    }
    today.setDate(today.getDate() - 1);
    return day.toDateString() === today.toDateString()
        ? t("transaction.sentence.when.yesterday")
        : formatSentenceDate(day, language);
}

export interface MomentInWordsOptions {
    language: Language;
    now: number;
    t: TranslateFn;
    use24Hour: boolean;
}

/** `dayInWords` with the time. */
export function momentInWords(at: number, { language, now, t, use24Hour }: MomentInWordsOptions): string {
    // Kept whole, so a narrow row never breaks inside "a. m.".
    const time = formatTime(new Date(at), use24Hour, language).replaceAll(" ", "\u00A0");
    return `${dayInWords(at, now, t, language)}, ${time}`;
}
