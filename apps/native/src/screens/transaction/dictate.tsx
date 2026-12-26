import { MAX_STEPS } from "@outlayr/backend/confect/lib/voiceDraft";
import * as Effect from "effect/Effect";
import { useRouter } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useState } from "react";
import { Alert, View } from "react-native";

import { LimitToast } from "@/components/limit-toast";
import { ModalClose } from "@/components/modal-close";
import { DictateView } from "@/components/ori/dictate-view";
import { FAILURE_KEY } from "@/components/ori/ori-screen-view";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { UNDO_WINDOW_MS } from "@/data/deferred-delete-registry";
import { useNow } from "@/data/use-now";
import { dictatedEntries, dictationWrites, editDictated, mergeDictation, rowDraft } from "@/domain/dictation";
import type { DictatedRow } from "@/domain/dictation";
import { oriFromDictation } from "@/domain/ori-open";
import { paywallHref } from "@/domain/paywall-trigger";
import { savableEntry, stillCurrent, turnResult } from "@/domain/voice-entry";
import type { ResolvedVoiceEntry } from "@/domain/voice-entry";
import { useDiscardGuard } from "@/hooks/use-discard-guard";
import { isLimitRefusal, useLimitNotice } from "@/hooks/use-usage-limits";
import { useTranslation } from "@/i18n/context";
import { useAppForeground } from "@/lib/app-state";
import { useLayoutMirror, useOnChange } from "@/lib/lifecycle";
import { notifyUndoable } from "@/lib/notify";
import { useHaptics } from "@/lib/use-haptics";
import { useCommitLatch } from "@/screens/budgets/components/use-commit-latch";
import { openAppSettings, voidAppFlowCommand, voidFlowCommand } from "@/state/entry-commands";
import { logged } from "@/state/entry-save";
import { saveOriPlan, undoOriPlan } from "@/state/ori-plan";
import { useAtomCommand } from "@/state/use-atom-command";

import { DictateEditor } from "./dictate-editor";
import { useHandoffHaptics } from "./use-handoff-haptics";
import { useVoiceRecorder } from "./use-voice-recorder";
import { VoiceGate } from "./voice";

function useDictatedRows({ recording, context }: ReturnType<typeof useVoiceRecorder>) {
    const { phase, preview, heard, partial } = recording;
    const now = useNow();
    const [list, setList] = useState<{
        rows: readonly DictatedRow[];
        before: readonly DictatedRow[];
        seen: string | null;
        words: string;
        provisional: boolean;
        unsupported: boolean;
    }>({ rows: [], before: [], seen: null, words: "", provisional: false, unsupported: false });
    const words = partial || heard || list.words;
    const final = phase.kind === "review" || phase.kind === "planned";
    const snapshot = final
        ? `final:${recording.threadId}:${phase.order}`
        : preview && `preview:${preview.takeId}:${preview.said}`;
    const missed =
        phase.kind === "answered" || phase.kind === "missed" || (phase.kind === "failed" && phase.reason === "unclear");
    let current = list;
    if (snapshot && snapshot !== list.seen) {
        const result = preview ? turnResult({ ...preview, provisional: false }) : phase;
        if (result?.kind === "review" || result?.kind === "planned") {
            const entries = dictatedEntries(result, final ? phase.context : context, new Date(now));
            const correction = result.changed !== null;
            current = {
                ...list,
                seen: snapshot,
                rows: entries
                    ? mergeDictation(list.rows, entries, { beforeTake: list.before.length, correction, final })
                    : list.rows,
                provisional: entries ? !final : list.provisional,
                unsupported: final && !entries,
                words,
            };
        }
    }
    // An unsupported final turn cannot confirm an expense inferred from its opening words.
    if ((missed || current.unsupported) && current.provisional) {
        const rows = current.rows.flatMap((row, index) =>
            row.edit || row.removed ? row : (current.before[index] ?? [])
        );
        current = { ...current, rows, provisional: false };
    }
    if (current !== list || words !== list.words) {
        setList({ ...current, words });
    }
    const more = () => {
        setList({ ...current, before: current.rows, words: "", provisional: false, unsupported: false });
        recording.listenAgain();
    };
    return {
        more,
        words,
        rows: current.rows.filter((row) => !row.removed),
        provisional: current.provisional,
        unsupported: current.unsupported || missed,
        update: (selected: DictatedRow, edit: ResolvedVoiceEntry | null) =>
            setList((previous) => ({
                ...previous,
                rows: edit
                    ? editDictated(previous.rows, selected, edit)
                    : previous.rows.map((row) => (row === selected ? { ...row, removed: true } : row)),
            })),
    };
}

function DictateSession() {
    const router = useRouter();
    const db = useDatabase();
    const t = useTranslation();
    const recorder = useVoiceRecorder(db, { dictate: true });
    const { accounts, categories, context, live, locked, recording } = recorder;
    const { phase, finish, level, retry } = recording;
    const { rows, words, unsupported, provisional, more, update } = useDictatedRows(recorder);
    const [editing, setEditing] = useState<number | null>(null);
    const [saving, setSaving] = useState(false);
    const guard = useDiscardGuard();
    const foreground = useAppForeground();
    const haptics = useHaptics();
    const run = useAtomCommand(voidFlowCommand);
    const runApp = useAtomCommand(voidAppFlowCommand);
    const latch = useCommitLatch();
    const refusal = phase.kind === "failed" && isLimitRefusal(phase.reason) ? phase.reason : null;
    const limit = useLimitNotice("voiceEntry", refusal);
    useHandoffHaptics(phase.kind);

    useLayoutMirror([rows.length, words.length > 0], () => {
        guard.setDirty(rows.length > 0 || words.length > 0);
    });
    useOnChange([foreground, phase.kind], () => {
        if (!foreground && phase.kind === "listening") {
            finish();
        }
        return undefined;
    });
    const accountName = (id: string) => accounts.find((account) => account.id === id)?.name ?? null;
    const category = (id: string) => categories.find((item) => item.id === id) ?? null;
    const save = () => {
        const invalid = rows.findIndex((row) => !stillCurrent(rowDraft(row), live) || !savableEntry(rowDraft(row)));
        if (invalid !== -1) {
            setEditing(invalid);
            return;
        }
        const writes = dictationWrites(rows);
        if (!writes || !latch.hold()) {
            return;
        }
        setSaving(true);
        void runApp(
            saveOriPlan(db, writes, locked).pipe(
                Effect.tap((done) =>
                    Effect.sync(() => {
                        haptics("success");
                        guard.leave();
                        notifyUndoable({
                            actionLabel: t("common.undo"),
                            duration: UNDO_WINDOW_MS,
                            kind: "cleared",
                            onActionPress: () => {
                                void run(logged("Failed to undo dictation")(undoOriPlan(db, done)));
                            },
                            title: t("voice.plan.saved", { count: writes.length }),
                        });
                    })
                ),
                Effect.catchCause(() =>
                    Effect.sync(() => {
                        latch.release();
                        setSaving(false);
                        haptics("error");
                        Alert.alert(t("voice.plan.failed.title"), t("voice.plan.failed.body"));
                    })
                )
            )
        );
    };
    const selected = editing === null ? null : rows[editing];
    if (selected) {
        const done = () => setEditing(null);
        return (
            <View className="bg-background flex-1">
                <ModalClose accessibilityLabel={t("common.done")} edge="leading" onPress={done} />
                <DictateEditor
                    draft={rowDraft(selected)}
                    accountName={accountName}
                    categoryName={(id) => category(id)?.name ?? null}
                    zone={context.zone}
                    onDone={done}
                    onEdit={(edit) => update(selected, edit)}
                    onRemove={() => {
                        update(selected, null);
                        done();
                    }}
                />
            </View>
        );
    }
    const busy = phase.kind === "sending" || phase.kind === "thinking";
    const edit = (index: number) => {
        if (saving || busy) {
            return;
        }
        finish();
        setEditing(index);
    };
    const failure = phase.kind === "failed" ? phase.reason : null;
    const again = () => {
        if (failure === "denied") {
            void run(openAppSettings);
        } else if (failure === "notEntitled") {
            router.push(paywallHref("captures"));
        } else {
            retry();
        }
    };
    const retryLabel = failure === "denied" ? t("voice.action.settings") : t("common.retry");
    let message = null;
    if (unsupported) {
        message = (
            <>
                <Text className="text-foreground text-body">{t("voice.dictate.scope")}</Text>
                <Button variant="secondary" onPress={() => router.push(oriFromDictation(words))}>
                    {t("voice.dictate.open")}
                </Button>
            </>
        );
    } else if (failure) {
        message = (
            <>
                <Text className="text-foreground text-body">{t(FAILURE_KEY[failure])}</Text>
                <Button variant="secondary" onPress={again}>
                    {failure === "notEntitled" ? t("pro.action.see") : retryLabel}
                </Button>
            </>
        );
    } else if (rows.length >= MAX_STEPS) {
        message = <Text className="text-foreground text-body">{t("voice.dictate.limit")}</Text>;
    }
    const status = busy ? t("voice.state.thinking") : undefined;
    return (
        <View className="bg-background flex-1">
            <DictateView
                rows={rows}
                words={words}
                accountName={accountName}
                category={category}
                zone={context.zone}
                level={level}
                listening={phase.kind === "listening"}
                busy={phase.kind === "starting" ? t("voice.state.starting") : status}
                message={message}
                saving={saving}
                retryPending={(provisional || rows.length === 0) && failure !== null && !unsupported}
                onClose={() => router.back()}
                onEdit={edit}
                onFinish={finish}
                onSave={save}
                onMore={more}
            />
            <LimitToast feature="voiceEntry" {...limit} />
        </View>
    );
}

export function DictateScreen() {
    return (
        <VoiceGate>
            <DictateSession />
        </VoiceGate>
    );
}
