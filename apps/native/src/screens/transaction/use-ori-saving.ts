import { serializeReceipt } from "@outlayr/money/receipt";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import { useNavigation, useRouter } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";

import type { SavedNotice } from "@/components/ori/ori-saved-slip";
import { Meta } from "@/data/app-meta-core";
import { UNDO_WINDOW_MS } from "@/data/deferred-delete-registry";
import type { Database } from "@/db/client";
import type { DraftRow, DraftSave } from "@/domain/ori-draft";
import { isSettingWrite } from "@/domain/ori-plan";
import type { KeptPhoto, PlanWrite } from "@/domain/ori-plan";
import { needsNotifications } from "@/domain/ori-setup";
import type { TranslatableKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useLatest } from "@/lib/lifecycle";
import { showDeniedAlert } from "@/lib/notification-denied";
import { notifyUndoable } from "@/lib/notify";
import { useHaptics } from "@/lib/use-haptics";
import { useCommitLatch } from "@/screens/budgets/components/use-commit-latch";
import { discardStoredPhoto, fromCommand, voidAppFlowCommand, voidFlowCommand } from "@/state/entry-commands";
import { logged } from "@/state/entry-save";
import { OriGoalUnvalued } from "@/state/ori-money";
import { dropChanges } from "@/state/ori-outcomes";
import type { OriChat } from "@/state/ori-outcomes";
import { dressNewAccounts, fetchPlanLogos, saveOriPlan, undoOriPlan } from "@/state/ori-plan";
import { allowNotificationsCommand } from "@/state/settings-flow-commands";
import { useAtomCommand } from "@/state/use-atom-command";

import { keptScan } from "./kept-scan";

interface Saved {
    /** Only an expense or income is worth asking for a rating. */
    asksRating: boolean;
    title: string;
    undo: Effect.Effect<unknown, Error>;
}

interface NewestSave {
    saved: Saved | null;
}

/** The store's rating sheet opens over the Log, so only the newest save asks for it, once its Undo is gone. */
const newestSave: NewestSave = { saved: null };

const addsEntry = (write: PlanWrite) => write.do === "add" && write.draft.kind === "entry";

function savedKey(write: PlanWrite): TranslatableKey | null {
    if (write.do !== "add") {
        return null;
    }
    if (write.draft.kind === "transfer") {
        return "voice.saved.transfer";
    }
    return write.draft.income ? "voice.saved.income" : "voice.saved.expense";
}

function savedTitle(writes: readonly PlanWrite[], t: TranslateFn): string {
    const [only] = writes;
    const key = only !== undefined && writes.length === 1 ? savedKey(only) : null;
    if (key !== null) {
        return t(key);
    }
    const deletes = writes.every((write) => write.do === "delete");
    return t(deletes ? "voice.plan.deleted" : "voice.plan.saved", { count: writes.length });
}

/** One save at a time, its Undo, and what is said about it: on this screen when it stays, on the Log when it closes. */
export function useOriSaving(
    db: Database,
    {
        chat,
        locked,
        pictureOf,
        reread,
        rows,
        stays,
    }: {
        chat: OriChat;
        locked: boolean;
        pictureOf: (turnId: string) => ArrayBuffer | null;
        reread: () => void;
        rows: readonly DraftRow[];
        /** Something else is still going on here. */
        stays: boolean;
    }
) {
    const router = useRouter();
    const navigation = useNavigation();
    const t = useTranslation();
    const haptics = useHaptics();
    const runFlow = useAtomCommand(voidFlowCommand);
    const runAppFlow = useAtomCommand(voidAppFlowCommand);
    const latch = useCommitLatch();
    const [saving, setSaving] = useState(false);
    const [slip, setSlip] = useState<{ key: number; notice: SavedNotice } | null>(null);
    const latestStays = useLatest(stays);

    const hold = () => {
        if (!latch.hold()) {
            return false;
        }
        setSaving(true);
        return true;
    };
    const release = () => {
        latch.release();
        setSaving(false);
    };
    const say = (notice: SavedNotice) => setSlip((last) => ({ key: (last?.key ?? 0) + 1, notice }));

    const undo = (saved: Saved) => {
        if (newestSave.saved === saved) {
            newestSave.saved = null;
        }
        void runFlow(logged("Failed to undo what Ori saved")(saved.undo));
    };
    const askForRating = (saved: Saved) => {
        if (saved.asksRating && newestSave.saved === saved) {
            void runFlow(logged("Failed to flag a review ask")(Meta.set(db, "reviewPending", true)));
        }
    };

    const finish = (saved: Saved) => {
        haptics("success");
        newestSave.saved = saved;
        void runFlow(logged("Failed to postpone the review ask")(Meta.set(db, "reviewPending", false)));
        const notice = {
            onClosed: () => askForRating(saved),
            onUndo: () => undo(saved),
            title: saved.title,
        };
        if (latestStays.current) {
            release();
            say(notice);
            return;
        }
        if (navigation.isFocused()) {
            router.back();
        }
        notifyUndoable({
            actionLabel: t("common.undo"),
            duration: UNDO_WINDOW_MS,
            kind: "cleared",
            onActionPress: notice.onUndo,
            onClosed: notice.onClosed,
            title: notice.title,
        });
    };

    /** The photo stays with the one entry it was sent for. One that listed several belongs to none of them. */
    const keep = (changeId: string): KeptPhoto | undefined => {
        const change = rows.find((row) => row.change.id === changeId)?.change;
        const image = change === undefined ? null : pictureOf(change.turn);
        if (
            change === undefined ||
            image === null ||
            rows.filter((row) => row.change.turn === change.turn).length > 1
        ) {
            return undefined;
        }
        return {
            imageUri: keptScan(image),
            receipt: change.receipt === null ? null : serializeReceipt(change.receipt),
        };
    };

    const save = ({ dropped, writes }: DraftSave, onFailed?: () => void) => {
        if (writes.length === 0 || !hold()) {
            return;
        }
        const plan = writes.map(({ changeId, write }): PlanWrite => {
            const kept = write.do === "add" && write.draft.kind === "entry" ? keep(changeId) : undefined;
            return write.do === "add" && kept !== undefined ? { ...write, kept } : write;
        });
        const forget = (unless: (changeId: string) => boolean) => {
            for (const [index, write] of plan.entries()) {
                const uri = write.do === "add" ? write.kept?.imageUri : undefined;
                if (uri && !unless(writes[index]?.changeId ?? "")) {
                    discardStoredPhoto(uri);
                }
            }
        };
        const source = {
            changes: writes.map(({ absorbed, changeId, position }) => [
                ...absorbed.map((id) => ({ changeId: id, position: 0 })),
                { changeId, position },
            ]),
            chat,
        };
        const asksSystem = plan.some((write) => isSettingWrite(write) && needsNotifications(write));
        const allowed = asksSystem
            ? fromCommand(allowNotificationsCommand, { onDenied: showDeniedAlert })
            : Effect.succeed(true);
        const saved = fetchPlanLogos(plan).pipe(
            Effect.flatMap((logos) =>
                Effect.tap(saveOriPlan(db, plan, locked, logos, source), (done) =>
                    dressNewAccounts(db, plan, { logos, saved: done })
                )
            ),
            Effect.tap(() => logged("Failed to drop what was left out")(dropChanges(db, chat, dropped))),
            Effect.map((done) => {
                forget((changeId) => !done.already.includes(changeId));
                finish({
                    asksRating: plan.some(addsEntry),
                    title: savedTitle(plan, t),
                    undo: undoOriPlan(db, done),
                });
                return null;
            })
        );
        const fail = (cause: Cause.Cause<unknown>) => {
            forget(() => false);
            release();
            if (onFailed !== undefined) {
                onFailed();
                return null;
            }
            reread();
            const error = Cause.squash(cause);
            Alert.alert(
                t("voice.plan.failed.title"),
                error instanceof OriGoalUnvalued
                    ? t("goals.unvalued.body", { account: error.account })
                    : t("voice.plan.failed.body")
            );
            return null;
        };
        void runAppFlow(
            allowed.pipe(
                // Nothing is saved without it: the row said they would get the reminders.
                Effect.flatMap((granted) =>
                    granted
                        ? saved
                        : Effect.sync(() => {
                              forget(() => false);
                              release();
                          })
                ),
                Effect.catchCause((cause) =>
                    Effect.logError("Failed to save what Ori proposed", cause).pipe(Effect.map(() => fail(cause)))
                )
            )
        );
    };

    return { hold, keep, release, save, saving, say, slip, takeSlip: () => setSlip(null) };
}
