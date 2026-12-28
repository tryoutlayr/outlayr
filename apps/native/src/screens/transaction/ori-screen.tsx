import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import type { Href } from "expo-router";
import { useRef, useState } from "react";
import { Keyboard, View } from "react-native";

import { AiConsentPromptSheet, useRecordAiConsent } from "@/components/ai-consent";
import { LimitToast } from "@/components/limit-toast";
import type { OriChange, OriChatViewProps } from "@/components/ori/ori-chat-props";
import { OriChatView } from "@/components/ori/ori-chat-view";
import type { OriInputHandle } from "@/components/ori/ori-dock";
import { OriSavedSlip } from "@/components/ori/ori-saved-slip";
import { useDatabase } from "@/contexts/local-data-context";
import { getAccountById } from "@/data/accounts-core";
import { UNDO_WINDOW_MS } from "@/data/deferred-delete-registry";
import { useLedgerZone } from "@/data/ledger-zone";
import { photoFileName } from "@/data/photo-store-core";
import { useProfiles } from "@/data/profiles";
import { useAiConsent } from "@/data/settings";
import { useNow } from "@/data/use-now";
import { clearHandedOffWords, handedOffWords, noticeAbout, openHref, oriWaits } from "@/domain/ori-open";
import type { OriParams } from "@/domain/ori-open";
import { onlyQuestion } from "@/domain/ori-plan";
import { paywallHref } from "@/domain/paywall-trigger";
import { savableEntry, savableTransfer, stillCurrent, transferStillCurrent } from "@/domain/voice-entry";
import type { ResolvedVoiceDraft, ResolvedVoiceEntry, ResolvedVoiceTransfer } from "@/domain/voice-entry";
import { useOriChats } from "@/hooks/use-ori-chats";
import { useProEntitled } from "@/hooks/use-pro-locked";
import { isLimitRefusal, useLimitNotice } from "@/hooks/use-usage-limits";
import type { PhotoSource } from "@/hooks/use-voice-entry";
import { useTranslation } from "@/i18n/context";
import type { OpenScreen } from "@/lib/cloud-ai";
import { useJoinedProfiles } from "@/lib/joined-profiles";
import { useLayoutMirror, useMirror, useOnChange, useOnMount } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";
import { handOff } from "@/screens/installments/use-screenshot-import";
import { openOriChat } from "@/screens/ori-chats/open-chat";
import { openAppSettings, voidFlowCommand } from "@/state/entry-commands";
import { entryHref, oriParams } from "@/state/entry-params";
import { useAtomCommand } from "@/state/use-atom-command";

import { useAccountBrands } from "./use-account-brands";
import { useEntryStores } from "./use-entry-stores";
import { useHandoffHaptics } from "./use-handoff-haptics";
import { useOriChat } from "./use-ori-chat";
import type { OriChatHook } from "./use-ori-chat";
import { useOriExamples } from "./use-ori-examples";
import { useOriNews } from "./use-ori-news";
import { useOriReplies } from "./use-ori-replies";
import { useOriSaving } from "./use-ori-saving";
import { useOriSheets } from "./use-ori-sheets";

type UnsavedChat = NonNullable<OriChatViewProps["unsaved"]> & { threadId: string };

const NO_CHOICES = new Map<string, boolean>();
const NO_TURNS: readonly never[] = [];

/** Its own component, so the list of chats is only asked for while the opening can offer one. */
function UnsavedReader({ except, publish }: { except: string; publish: (unsaved: UnsavedChat | null) => void }) {
    const t = useTranslation();
    const found = useOriChats({ everywhere: false }).chats?.find(
        ({ threadId, waiting }) => waiting > 0 && threadId !== except
    );
    const { threadId, title, waiting } = found ?? {};
    useMirror([threadId, title, waiting], () => {
        publish(
            threadId === undefined || waiting === undefined
                ? null
                : { count: waiting, threadId, title: title ?? t("oriChats.untitled") }
        );
        return () => publish(null);
    });
    return null;
}

/** What stands in place of the composer in a chat of another profile, which this ledger cannot save from. */
function useElsewhere(elsewhere: OriChatHook["elsewhere"]) {
    const t = useTranslation();
    const profiles = useProfiles();
    const joined = useJoinedProfiles();
    if (elsewhere === null) {
        return null;
    }
    const { profileId } = elsewhere;
    const name =
        profileId === null
            ? t("profiles.personal")
            : (profiles.find(({ id }) => id === profileId)?.name ??
              joined.find((profile) => profile.profileId === profileId)?.look.name);
    // This phone may not have that profile any more, and then there is nothing to switch to.
    return name === undefined ? t("chat.elsewhereGone") : t("chat.elsewhere", { profile: name });
}

export function OriVoiceScreen() {
    const params = useLocalSearchParams<OriParams>();
    const [origin, restart] = useState(params);
    return <OriSession key={origin.notice} origin={origin} params={params} restart={restart} />;
}

function OriSession({
    origin,
    params,
    restart,
}: {
    origin: OriParams;
    params: OriParams;
    restart: (params: OriParams) => void;
}) {
    const router = useRouter();
    const navigation = useNavigation();
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const nowMs = useNow();
    const t = useTranslation();
    const haptics = useHaptics();
    const runFlow = useAtomCommand(voidFlowCommand);
    const entitled = useProEntitled();
    const examples = useOriExamples(db);

    // A notification is about something else than the last chat. Before `useOriChat`, which would open that one.
    useOnMount(() => {
        if (origin.from === "notice") {
            openOriChat.startNew();
        }
        return undefined;
    });
    const allowed = useAiConsent(db) === "allowed";
    const recordAiConsent = useRecordAiConsent();
    const [asking, setAsking] = useState(false);
    /** Reading a saved chat needs no consent. Whatever would send something asks for it instead. */
    const consents = () => {
        if (!allowed) {
            Keyboard.dismiss();
            setAsking(true);
        }
        return allowed;
    };
    const chat = useOriChat(db, { allowed, waits: oriWaits(origin) });
    const { draft, recorder, state, threadId, userId } = chat;
    const { accounts, categories, live, recording } = recorder;
    const { attach, cancel, finish, hush, level, listenAgain, partial, phase, picking, saying } = recording;

    const [text, setText] = useState(() => handedOffWords(origin.token));
    useLayoutMirror([origin.token], ([token]) => {
        clearHandedOffWords(token);
    });
    const inputRef = useRef<OriInputHandle | null>(null);

    const open = state.kind === "open" ? state.chat : null;
    const last = open?.turns.at(-1);
    const listening = phase.kind === "starting" || phase.kind === "listening";
    const busy =
        last?.reply.kind === "working" ||
        (open !== null && open.queue.length > 0) ||
        listening ||
        phase.kind === "sending" ||
        text.trim() !== "";
    const waits = busy || draft.draft !== null;

    const saver = useOriSaving(db, {
        chat: { threadId, userId },
        locked: draft.locked,
        pictureOf: chat.pictureOf,
        reread: draft.reread,
        rows: draft.rows,
        stays: busy,
    });
    const { saving, slip } = saver;
    const news = useOriNews(noticeAbout(origin), saver);
    const brands = useAccountBrands(db, {
        reread: draft.reread,
        rows: draft.rows.map(({ row }) => row),
        saving,
        steps: draft.steps,
    });
    const stores = useEntryStores(db, draft.draft?.changes ?? []);

    const failure = last?.reply.kind === "failed" ? last.reply.reason : null;
    const limit = useLimitNotice("voiceEntry", failure !== null && isLimitRefusal(failure) ? failure : null);

    // Leaving this screen discards what is still going on here, so it stays underneath.
    const leaveFor = (href: Href) => (waits ? router.push(href) : router.dismissTo(href));
    const manual = () => {
        if (waits) {
            router.push("/transactions/create");
        } else {
            router.replace("/transactions/create");
        }
    };

    /** Hands a change to its form, which reports it saved. Until then it still waits in this chat. */
    const finishIn = (href: Href) => {
        if (!navigation.isFocused()) {
            return;
        }
        if (busy) {
            router.push(href);
        } else {
            router.replace(href);
        }
    };
    const openForm = (entry: ResolvedVoiceEntry, changeId: string) => {
        const accountLive =
            entry.accountId === null ||
            live.accountIds.has(entry.accountId) ||
            getAccountById(db, entry.accountId)?.archivedAt === null;
        const kept = saver.keep(changeId);
        finishIn(
            entryHref({
                accountId: accountLive ? (entry.accountId ?? undefined) : undefined,
                accountUnresolved: entry.accountUnresolved || !accountLive,
                amount: entry.amount,
                attachment: kept?.imageUri ? photoFileName(kept.imageUri) : undefined,
                categoryId: entry.categoryId ?? undefined,
                currency: entry.currency,
                date: entry.date,
                details: entry.details ?? undefined,
                income: entry.income,
                newCategory:
                    entry.pendingCategory === null
                        ? undefined
                        : { name: entry.pendingCategory.name, parentName: entry.pendingCategory.parentName },
                note: entry.merchant,
                ori: { changeId, threadId },
                receipt: kept?.receipt ?? undefined,
                recurrence: entry.recurrence ?? undefined,
            })
        );
    };
    const legSeed = (account: { id: string } | null, unresolved: boolean) => {
        const current = account !== null && live.accountIds.has(account.id);
        return { id: current ? account.id : undefined, unresolved: unresolved || (account !== null && !current) };
    };
    const openTransferForm = (transfer: ResolvedVoiceTransfer, changeId: string) => {
        const from = legSeed(transfer.fromAccount, transfer.fromUnresolved);
        const to = legSeed(transfer.toAccount, transfer.toUnresolved);
        finishIn({
            params: {
                amount: String(transfer.amount),
                currency: transfer.currency,
                date: String(transfer.date.getTime()),
                fromAccountId: from.id,
                fromUnresolved: from.unresolved ? "1" : undefined,
                note: transfer.details ?? undefined,
                toAccountId: to.id,
                toUnresolved: to.unresolved ? "1" : undefined,
                ...oriParams({ changeId, threadId }),
            },
            pathname: "/transactions/transfers/create",
        });
    };

    /** One that cannot be saved as it is, or whose save failed, is finished in its form. */
    const saveSingle = (next: ResolvedVoiceDraft) => {
        const { single } = draft;
        if (single === null) {
            return;
        }
        const { carries, changeId } = single;
        const toForm = () => (next.kind === "entry" ? openForm(next, changeId) : openTransferForm(next, changeId));
        saver.save({ changes: [carries], dropped: [], writes: [{ do: "add", draft: next }] }, toForm);
    };
    const sheets = useOriSheets(db, { chat, saveEntry: saveSingle, saving });

    const save = () => {
        if (saving) {
            return;
        }
        const { rows, single } = draft;
        if (single === null) {
            // The button is the answer: it takes the brand and saves.
            const asked = onlyQuestion({ choices: NO_CHOICES, rows: rows.map(({ row }) => row) });
            saver.save(draft.save(asked === null ? undefined : { brand: asked.brand, key: asked.row.key }));
            return;
        }
        const { changeId, draft: next } = single;
        if (next.kind === "transfer") {
            if (transferStillCurrent(next, live) && savableTransfer(next) !== null) {
                saveSingle(next);
            } else {
                openTransferForm(next, changeId);
            }
            return;
        }
        if (stillCurrent(next, live) && savableEntry(next) !== null) {
            saveSingle(next);
        } else if (next.spokenAccount !== null && next.accountId === null) {
            sheets.openAccounts();
        } else {
            openForm(next, changeId);
        }
    };

    const send = (words: string) => {
        if (!consents()) {
            return;
        }
        if (chat.send(words)) {
            setText("");
        } else {
            setText(words);
        }
    };
    const fixText = (words: string) => {
        setText(words);
        inputRef.current?.focus();
    };
    // The mic never records someone typing, whichever of the two started first.
    const speak = () => {
        inputRef.current?.blur();
        if (consents()) {
            listenAgain();
        }
    };
    const attachFrom = (source: PhotoSource) => {
        Keyboard.dismiss();
        if (consents()) {
            attach(source);
        }
    };

    const hrefOf = (screen: OpenScreen) => openHref(screen, { accounts, categories, now: new Date(nowMs), zone });
    const askedFor = last?.reply.kind === "missed" && last.reply.open !== null ? hrefOf(last.reply.open) : null;
    useHandoffHaptics(phase.kind);
    useOnChange([last?.id, last?.reply.kind], ([id, kind], [previousId, previousKind]) => {
        // Only the end of a reply that was seen running. An older chat opens in silence, and asks for no screen.
        if (id !== previousId || previousKind !== "working" || kind === "working" || kind === "stopped") {
            return undefined;
        }
        // The recorder says its own failures.
        if (id !== saying || kind !== "failed") {
            haptics(kind === "failed" ? "error" : "light");
        }
        if (askedFor !== null && navigation.isFocused()) {
            leaveFor(askedFor);
        }
        return undefined;
    });

    // navigate can reuse this route. Only a new tap can replace a settled session, never a later save or reply.
    useOnChange([params.notice], () => {
        if (params.from === "notice" && !waits && !picking && !saving && slip === null) {
            Keyboard.dismiss();
            restart(params);
        }
        return undefined;
    });

    const [unsaved, setUnsaved] = useState<UnsavedChat | null>(null);
    const elsewhere = useElsewhere(chat.elsewhere);

    const changes = (draft.draft?.changes ?? []).map(({ changeId: _, entry, write, ...change }): OriChange => {
        const maybe = write?.do === "addAccount" ? write.maybe : null;
        const shown = {
            ...change,
            // One that is still a question wears nothing until it is answered.
            company:
                maybe === null
                    ? (brands.get(change.key) ?? stores.get(change.key) ?? null)
                    : ({ kind: "none" } as const),
            edit: null,
            fields: null,
            guess: maybe?.name ?? null,
        };
        if (sheets.single === null) {
            return shown;
        }
        const { edit, fields, kind } = sheets.single;
        // Save opens the form for whatever it still lacks, so nothing holds it back.
        return { ...shown, detail: kind, edit, fields, problem: null };
    });

    const turns = useOriReplies(open?.turns ?? NO_TURNS, sheets.question, {
        accounts,
        attach: attachFrom,
        examples,
        fixText,
        hrefOf,
        manual,
        open: leaveFor,
        plan: ({ id, photo }) =>
            leaveFor({
                // The server names no change for it, and the message has the same id on every device.
                params: { photo: photo ? handOff([photo], id) : undefined, ...oriParams({ changeId: id, threadId }) },
                pathname: "/installments/scan",
            }),
        speak,
        tryExample: send,
    });

    const view: OriChatViewProps["chat"] =
        state.kind === "open"
            ? {
                  chat: {
                      draft: draft.draft === null ? null : { ...draft.draft, changes, saving },
                      id: state.chat.id,
                      queue: state.chat.queue.map(({ id, text: words }) => ({
                          id,
                          text: words || t("voice.photo.request"),
                      })),
                      turns,
                  },
                  kind: "open",
              }
            : state;

    return (
        <View className="bg-background flex-1">
            {news.reader}
            {open !== null && open.turns.length === 0 ? <UnsavedReader except={threadId} publish={setUnsaved} /> : null}
            <OriChatView
                chat={view}
                elsewhere={elsewhere}
                entitled={entitled}
                examples={examples}
                input={{
                    asks: !allowed,
                    level,
                    partial,
                    ref: inputRef,
                    text,
                    voice: phase.kind === "starting" || phase.kind === "listening" ? phase.kind : "off",
                }}
                on={{
                    attach: attachFrom,
                    cancelVoice: hush,
                    changeText: (next) => {
                        setText(next);
                        hush();
                    },
                    chooseCompany: sheets.chooseCompany,
                    close: () => {
                        cancel();
                        router.back();
                    },
                    finishVoice: finish,
                    focusInput: () => {
                        if (consents()) {
                            hush();
                        }
                    },
                    guess: (key, right) => {
                        const write = draft.rows.find(({ row }) => row.key === key)?.row.write;
                        if (!saving && write?.do === "addAccount") {
                            draft.brandRow(key, right ? write.maybe : null);
                        }
                    },
                    manual,
                    newChat: () => {
                        hush();
                        openOriChat.startNew();
                    },
                    open: leaveFor,
                    pressChange: (key) => {
                        const problem = draft.rows.find(({ row }) => row.key === key)?.row.problem;
                        if (saving) {
                            return;
                        }
                        if (problem?.kind === "needsCategory") {
                            sheets.openCategory(problem.draft);
                        } else {
                            draft.toggle(key);
                        }
                    },
                    reload: chat.reload,
                    removeQueued: chat.removeQueued,
                    resume: () => {
                        if (unsaved !== null) {
                            openOriChat.show(unsaved.threadId);
                        }
                    },
                    retry: (id) => {
                        if (!consents()) {
                            return;
                        }
                        // There is no photo to send again.
                        if (id === saying && (failure === "noCamera" || failure === "unreadable")) {
                            attachFrom("library");
                        } else {
                            chat.retry(id);
                        }
                    },
                    save,
                    seePro: () => router.push(paywallHref("captures")),
                    send: () => send(text),
                    settings: () => {
                        void runFlow(openAppSettings);
                    },
                    startVoice: speak,
                    stop: chat.stop,
                    tryExample: send,
                }}
                overlay={
                    <>
                        <LimitToast feature="voiceEntry" {...limit} />
                        {slip === null ? null : (
                            <OriSavedSlip
                                durationMs={UNDO_WINDOW_MS}
                                key={slip.key}
                                notice={slip.notice}
                                onHide={saver.takeSlip}
                            />
                        )}
                    </>
                }
                today={news.today}
                unsaved={unsaved}
                zone={zone}
            />
            {sheets.sheets}
            <AiConsentPromptSheet
                ask="voice"
                onAnswer={(yes) => {
                    setAsking(false);
                    if (yes) {
                        recordAiConsent(db, true);
                    }
                }}
                open={asking}
            />
        </View>
    );
}
