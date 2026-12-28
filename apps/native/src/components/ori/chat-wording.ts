import type { TranslatableKey } from "@/i18n/catalog";
import type { TranslateFn } from "@/i18n/context";

import type { OriPastChange, OriStage, OriTouch } from "./ori-chat-props";

type Fate = OriPastChange["fate"];

/** What still needs the person comes after what is done, and what is gone comes last. */
const FATES = ["saved", "waiting", "dropped", "undone", "deleted"] as const satisfies readonly Fate[];

const STAGE_KEY = {
    hearing: "chat.stage.hearing",
    readingPhoto: "chat.stage.readingPhoto",
    readingWords: "chat.stage.readingWords",
    received: "chat.stage.received",
    sending: "chat.stage.sending",
} as const satisfies Record<Exclude<OriStage["kind"], "lookingUp" | "preparing">, TranslatableKey>;

/** A reply may turn out to be only words, so it is a change once the first one is being written. */
export function stageLine(stage: OriStage, writes: boolean, t: TranslateFn): string {
    if (stage.kind === "lookingUp") {
        return t("chat.stage.lookingUp", { company: stage.company });
    }
    if (stage.kind === "preparing") {
        return t(writes ? "chat.stage.preparing" : "chat.answering");
    }
    return t(STAGE_KEY[stage.kind]);
}

function touchedLine(touched: readonly OriTouch[], count: number, t: TranslateFn): string {
    const [only] = touched;
    if (only !== undefined && touched.length === 1) {
        if (only.how === "added" && only.what !== "balance" && only.what !== "other") {
            return t(`chat.touched.${only.what}`);
        }
        if (only.how === "changed" && only.what === "balance") {
            return t("chat.touched.balance");
        }
    }
    const all = (how: OriTouch["how"]) => touched.every((touch) => touch.how === how);
    if (touched.length === 0 || all("added")) {
        return t("chat.fate.waiting", { count: touched.length || count });
    }
    return t(all("removed") ? "chat.touched.removed" : "chat.touched.changed", { count: touched.length });
}

export interface FateLine {
    fate: Fate;
    /** With the amount read aloud whole, where the screen hides it. */
    spoken: string;
    text: string;
}

/** One line per thing that became of the changes of a reply. */
export function fateLines(
    { changes, touched }: { changes: readonly OriPastChange[]; touched: readonly OriTouch[] },
    { shown, spoken }: Record<"shown" | "spoken", (amount: number, code: string) => string>,
    t: TranslateFn
): FateLine[] {
    if (changes.every(({ fate }) => fate === "waiting")) {
        const text = touchedLine(touched, changes.length, t);
        return [{ fate: "waiting", spoken: text, text }];
    }
    return FATES.flatMap((fate) => {
        const same = changes.filter((change) => change.fate === fate);
        const [only] = same;
        if (only === undefined) {
            return [];
        }
        const label = t(`chat.fate.${fate}`, { count: same.length });
        if (same.length > 1 || fate === "waiting") {
            return [{ fate, spoken: label, text: label }];
        }
        const { money, name } = only;
        const worded = (format: typeof shown) =>
            [label, name, money === null || money.amount === null ? null : format(money.amount, money.currency)]
                .filter(Boolean)
                .join(" · ");
        return [{ fate, spoken: worded(spoken), text: worded(shown) }];
    });
}
