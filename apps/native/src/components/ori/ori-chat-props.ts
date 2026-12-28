import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import type { Href } from "expo-router";
import type { ReactNode, RefObject } from "react";
import type { SharedValue } from "react-native-reanimated";

import type { Brand } from "@/domain/ori-brand";
import type { TransactionIdentity } from "@/domain/transaction-identity";
import type { PhotoSource, VoiceFailure } from "@/hooks/use-voice-entry";

import type { OriInputHandle } from "./ori-dock";
import type { TodayProps } from "./ori-today";

export interface OriPhoto {
    height: number;
    uri: string;
    width: number;
}

/** Only what the server or the phone reported. A stage that takes long stays until the next one is reported. */
export type OriStage =
    /** `sending` until the server has the message, and `received` from then on. */
    | { kind: "hearing" | "preparing" | "readingPhoto" | "readingWords" | "received" | "sending" }
    | { company: string; kind: "lookingUp" };

/** What one reply did to the changes, for its line under the words. */
export interface OriTouch {
    how: "added" | "changed" | "removed";
    what: "account" | "balance" | "expense" | "income" | "other" | "transfer";
}

/**
 * What became of a proposed change. A saved one shows the name and amount its ledger row has today, which may not be
 * the ones proposed. The rest show the proposal, `deleted` included: it was saved, and its row is gone since.
 */
export interface OriPastChange {
    fate: "deleted" | "dropped" | "saved" | "undone" | "waiting";
    key: string;
    money: OriMoney | null;
    name: string;
}

export interface OriChoice {
    label: string;
    onPress: () => void;
}

export type OriWholeReply =
    | { changes: readonly OriPastChange[]; kind: "changed"; touched: readonly OriTouch[] }
    // Built where the hook meets the screen: `OriAnswer` from a `VoiceQuestion`, `OriGuide` from the `guide` of a
    // `GuideAnswer`, or `OriNotice` from a title and a body.
    | { actions?: readonly OriChoice[]; body: ReactNode; kind: "answered" }
    | { choices: readonly OriChoice[]; kind: "asked"; prompt: string };

export type OriReply =
    | OriWholeReply
    | { kind: "working"; stage: OriStage }
    /**
     * It arrived whole, but the server could not store it, so it is missing when the chat opens again. Its changes can
     * be saved like any others. There is no Retry: the same words would propose them twice.
     */
    | { kind: "unkept"; reply: OriWholeReply }
    | { kind: "failed"; reason: VoiceFailure }
    | { kind: "stopped" };

export interface OriTurn {
    at: Date;
    id: string;
    photo: OriPhoto | null;
    reply: OriReply;
    /** Empty for a photo sent without words, and while speech is still being heard. */
    text: string;
}

/** A currency can arrive before its amount. */
export interface OriMoney {
    amount: number | null;
    currency: string;
}

/**
 * `AccountBrandState` of `@/domain/ori-plan`, by the same names. The row itself adds the website of one without a
 * picture, so it never looks like a plain account.
 */
export type OriCompany =
    | { brand: Brand; kind: "found"; uri: string }
    | { brand: Brand; kind: "noPicture"; trying: boolean }
    | { company: string; kind: "lookingUp" }
    | { kind: "none" }
    /** Where an entry was made. Its category holds the place, as in the Log, until a logo comes, if one does. */
    | { identity: TransactionIdentity; kind: "store"; uri: string | null };

export interface OriChange {
    /** Set only when the reply moved it from one amount to another. */
    before: OriMoney | null;
    /** Null when there is nothing to choose, as with a single change. */
    checked: boolean | null;
    /** Null for a change that never has a logo, like a category. */
    company: OriCompany | null;
    /** Worded with `plan-wording`, and grows as fields arrive. Only the kind once `fields` says the rest. */
    detail: string;
    /** What a tap on the name and on the amount opens, on a single change that is final. */
    edit: { money: () => void; name: (() => void) | null } | null;
    // The rows to edit a single change; null while it arrives and in a list of several. Built where the hook meets the
    // screen: `OriEntryFields` or `OriTransferFields` from a resolved voice draft and its `SuggestedVoiceFields`.
    fields: ReactNode;
    /** The company it may be, when Ori is not sure enough to use it. */
    guess: string | null;
    /** Money that comes in or is held, which is drawn in the income color. */
    gain: boolean;
    /** The same from the first field to the save, corrections included, so its row never remounts. */
    key: string;
    money: OriMoney | null;
    /** Null until it arrives. */
    name: string | null;
    /** Why it cannot be saved. `fixable` when a tap on the row settles it, like a missing category. */
    problem: { fixable: boolean; text: string } | null;
    /** This reply wrote to it. */
    touched: boolean;
}

export interface OriDraft {
    asks: "delete" | "save";
    changes: readonly OriChange[];
    saving: boolean;
    /**
     * The reply ended, so no field can move any more and Save shows. The phone looks companies and logos up on its own
     * and never holds this back. Neither does a failed or stopped correction, which leaves the changes as they were.
     */
    settled: boolean;
}

export interface OriChat {
    /** Null once everything was saved or dropped. */
    draft: OriDraft | null;
    /** The open chat, `new` included: another id is another list, scrolled to its own end. */
    id: string;
    /** Sent while Ori works, oldest first. */
    queue: readonly { id: string; text: string }[];
    /** Oldest first. Only the last one can be working. Empty is a new chat, which opens on `today`. */
    turns: readonly OriTurn[];
}

export type OriChatState =
    | { chat: OriChat; kind: "open" }
    /** Nothing is drawn, so the opening of a new chat never flashes before an earlier one. */
    | { kind: "loading" }
    /** `gone` was deleted, here or on another phone. */
    | { kind: "unavailable"; why: "gone" | "offline" };

export interface OriChatViewProps {
    chat: OriChatState;
    entitled: boolean;
    examples: readonly string[];
    input: {
        level: SharedValue<number>;
        /** What is heard so far. */
        partial: string;
        ref: RefObject<OriInputHandle | null>;
        text: string;
        voice: "listening" | "off" | "starting";
    };
    on: {
        attach: (source: PhotoSource) => void;
        cancelVoice: () => void;
        changeText: (text: string) => void;
        chooseCompany: (key: string) => void;
        /** The close button on iOS. A swipe down and Android's own X leave without it, so clean up on unmount. */
        close: () => void;
        finishVoice: () => void;
        focusInput: () => void;
        guess: (key: string, right: boolean) => void;
        manual: () => void;
        newChat: () => void;
        open: (href: Href) => void;
        pressChange: (key: string) => void;
        reload: () => void;
        removeQueued: (id: string) => void;
        resume: () => void;
        retry: (turnId: string) => void;
        save: () => void;
        seePro: () => void;
        send: () => void;
        settings: () => void;
        startVoice: () => void;
        stop: () => void;
        tryExample: (text: string) => void;
    };
    overlay?: ReactNode;
    /** The other chat that still holds unsaved changes, offered on a new chat. */
    unsaved: { count: number; title: string } | null;
    /** The opening of a new chat, and one compact row on a reopened one. Undefined shows neither. */
    today?: TodayProps;
    zone: LedgerZone;
}
