import type { Href } from "expo-router";
import { useState } from "react";
import type { RefObject } from "react";
import { View } from "react-native";

import { OriAnswer } from "@/components/ori/ori-answer";
import type { OriChoice, OriReply, OriTurn, OriWholeReply } from "@/components/ori/ori-chat-props";
import { OriExamples } from "@/components/ori/ori-examples";
import { OriGuide } from "@/components/ori/ori-guide";
import { OriNotice } from "@/components/ori/ori-notice";
import { useNow } from "@/data/use-now";
import type { GuideAnswer, GuideContext } from "@/domain/ori-guide";
import type { PhotoSource } from "@/hooks/use-voice-entry";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import type { Guide, OpenScreen } from "@/lib/cloud-ai";
import { useLatest } from "@/lib/lifecycle";

import { useOriGuide } from "./use-ori-guide";
import type { OriChatReply, OriChatTurn } from "./use-ori-turns";

type Answered = Extract<OriWholeReply, { kind: "answered" }>;
type Missed = Extract<OriChatReply, { kind: "missed" }>;

interface ReplyTools {
    attach: (source: PhotoSource) => void;
    examples: readonly string[];
    /** Puts words in the text field, to finish or fix. */
    fixText: (text: string) => void;
    /** Null for a screen this build does not have. */
    hrefOf: (open: OpenScreen) => Href | null;
    manual: () => void;
    nowMs: number;
    open: (href: Href) => void;
    /** Hands the photo of an installment order to the screen that sets up its plan. */
    plan: (turn: OriChatTurn) => void;
    readGuide: (guide: Guide) => GuideAnswer | null;
    speak: () => void;
    t: TranslateFn;
    tryExample: (text: string) => void;
}

/** How to do what they asked about. She offers to do it herself, and otherwise takes them there. */
function guideReply(answer: GuideAnswer, { attach, fixText, open, t, tryExample }: ReplyTools): Answered {
    if (answer.kind === "closest") {
        return {
            actions: [{ label: t("guide.none.action"), onPress: () => open(answer.href) }],
            body: <OriNotice body={t("guide.none.body")} title={t("guide.none.title")} />,
            kind: "answered",
        };
    }
    const { guide } = answer;
    const { open: place, tell } = guide;
    const actions: OriChoice[] = [];
    if (tell === "photo") {
        actions.push({ label: t("receipt.action.camera"), onPress: () => attach("camera") });
    } else if (tell !== null) {
        actions.push({
            label: t(tell.creates ? "guide.action.create" : "guide.action.do"),
            onPress: () => fixText(`${t(tell.start)} `),
        });
    }
    if (place !== null) {
        actions.push({
            label: t("guide.action.open", { place: t(place.place) }),
            onPress: () => open(place.href),
        });
    }
    return { actions, body: <OriGuide guide={guide} onExample={tryExample} />, kind: "answered" };
}

const say = (title: string, body?: string, actions?: OriChoice[]): Answered => ({
    actions,
    body: <OriNotice body={body} title={title} />,
    kind: "answered",
});

/** What she says when a request ends without a change, and the way on from there. */
function missedReply({ guide, handoff, miss, open }: Missed, turn: OriChatTurn, tools: ReplyTools): Answered {
    const { attach, examples, fixText, hrefOf, manual, plan, readGuide, speak, t, tryExample } = tools;
    const another = { label: t("voice.action.anotherPhoto"), onPress: () => attach("library") };
    const show = (title: string, body?: string): Answered => ({
        body: (
            <OriNotice body={body} title={title}>
                <View className="pt-4">
                    <OriExamples examples={examples} onPick={tryExample} />
                </View>
            </OriNotice>
        ),
        kind: "answered",
    });
    if (handoff === "installments") {
        return say(t("voice.miss.installments.title"), t("voice.miss.installments.body"), [
            { label: t("voice.action.plan"), onPress: () => plan(turn) },
        ]);
    }
    if (miss === "noPurchase") {
        return say(t("voice.miss.noPurchase.title"), t("voice.miss.noPurchase.body"), [another]);
    }
    if (miss === "unreadable") {
        return say(t("voice.miss.unreadable.title"), t("voice.miss.unreadable.body"), [
            another,
            { label: t("voice.action.manual"), onPress: manual },
        ]);
    }
    const steps = guide === null ? null : readGuide(guide);
    if (steps !== null) {
        return guideReply(steps, tools);
    }
    if (miss === "offTopic") {
        return show(t("voice.miss.offTopic"));
    }
    if (miss === "amount") {
        return say(t("voice.miss.amount.title"), t("voice.miss.amount.body"), [
            { label: t("voice.action.speakAgain"), onPress: speak },
            { label: t("voice.action.fixText"), onPress: () => fixText(turn.text) },
        ]);
    }
    const href = open === null ? null : hrefOf(open);
    if (href !== null) {
        return say(t("voice.open.title"), undefined, [
            { label: t("voice.open.again"), onPress: () => tools.open(href) },
        ]);
    }
    return show(t("voice.miss.unsupported.title"), t("voice.miss.unsupported.body"));
}

function wholeOf(
    reply: Extract<OriChatReply, { kind: "answered" | "changed" | "missed" }>,
    turn: OriChatTurn,
    tools: ReplyTools
): OriWholeReply {
    if (reply.kind === "changed") {
        return reply;
    }
    if (reply.kind === "answered") {
        return {
            body: <OriAnswer nowMs={tools.nowMs} onOpen={tools.open} question={reply.question} />,
            kind: "answered",
        };
    }
    return missedReply(reply, turn, tools);
}

function replyOf(turn: OriChatTurn, tools: ReplyTools): OriReply {
    const { reply } = turn;
    switch (reply.kind) {
        case "working": {
            return { kind: "working", stage: reply.stage ?? { kind: "sending" } };
        }
        case "answered":
        case "changed":
        case "missed": {
            return wholeOf(reply, turn, tools);
        }
        default: {
            return reply;
        }
    }
}

type Actions = Pick<ReplyTools, "attach" | "fixText" | "manual" | "open" | "plan" | "speak" | "tryExample">;

/** What a past turn can still do, always as the screen is now. */
const actionsOf = (latest: RefObject<Actions>): Actions => ({
    attach: (source) => latest.current.attach(source),
    fixText: (text) => latest.current.fixText(text),
    manual: () => latest.current.manual(),
    open: (href) => latest.current.open(href),
    plan: (turn) => latest.current.plan(turn),
    speak: () => latest.current.speak(),
    tryExample: (text) => latest.current.tryExample(text),
});

/** A past turn as it was last said, so its row is not drawn again for every piece of a newer reply. */
const past = new WeakMap<OriChatTurn, { key: string; said: OriTurn }>();

function saidOnce(turn: OriChatTurn, key: string, make: () => OriTurn) {
    const known = past.get(turn);
    if (known?.key === key) {
        return known.said;
    }
    const said = make();
    past.set(turn, { key, said });
    return said;
}

/** The turns as the screen says them. `question` is what the change on screen lacks, asked instead of its line. */
export function useOriReplies(
    turns: readonly OriChatTurn[],
    question: Extract<OriWholeReply, { kind: "asked" }> | null,
    { accounts, ...rest }: Omit<ReplyTools, "nowMs" | "readGuide" | "t"> & { accounts: GuideContext["accounts"] }
): OriTurn[] {
    const t = useTranslation();
    const nowMs = useNow();
    const readGuide = useOriGuide(accounts);
    const { language } = useLanguage();
    const latest = useLatest<Actions>(rest);
    const [actions] = useState(() => actionsOf(latest));
    const last = turns.at(-1);
    const sayWith = (turn: OriChatTurn, tools: ReplyTools): OriTurn => {
        const { at, id, photo, photoGone, text } = turn;
        const asks = question !== null && turn === last && turn.reply.kind === "changed";
        return {
            at,
            id,
            photo,
            reply: asks ? question : replyOf(turn, tools),
            text: text === "" && photoGone ? t("voice.photo.request") : text,
        };
    };
    return turns.map((turn) =>
        turn === last
            ? sayWith(turn, { ...rest, nowMs, readGuide, t })
            : saidOnce(turn, `${language} ${nowMs}`, () => sayWith(turn, { ...rest, ...actions, nowMs, readGuide, t }))
    );
}
