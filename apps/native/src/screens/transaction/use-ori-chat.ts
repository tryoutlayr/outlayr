import { useChat } from "@tanstack/ai-react";
import type { UIMessage } from "@tanstack/ai-react";
import * as Base64 from "effect/encoding/Base64";
import * as Predicate from "effect/Predicate";
import { useRef, useState } from "react";

import { useOriSavedChat } from "@/data/ori-saved-chat";
import type { Database } from "@/db/client";
import { newId } from "@/domain/ids";
import { withSaved } from "@/domain/ori-chat";
import { localIsoDate } from "@/domain/voice-entry";
import { useRegionCode } from "@/hooks/use-region-code";
import { trackCapturesWall } from "@/hooks/use-usage-limits";
import type { VoicePhase } from "@/hooks/use-voice-entry";
import { activeProfileId } from "@/lib/active-profile";
import { CONVEX_SITE_URL } from "@/lib/cloud-configuration";
import { aiConsentArgs, useCloudAuthenticated, useCloudSocketDown } from "@/lib/convex";
import { useLatest, useLayoutMirror, useMirror, useOnChange } from "@/lib/lifecycle";
import { oriChatToken } from "@/lib/ori-chat-token";
import { openOriChat } from "@/screens/ori-chats/open-chat";
import { voidFlowCommand } from "@/state/entry-commands";
import { logged } from "@/state/entry-save";
import { createOriLine, failureOf, isGoing, queueIn, saidAgain, saidIn } from "@/state/ori-line";
import type { LineFacts, OriLine } from "@/state/ori-line";
import { outcomesArrived, replyEnded, replyStarted, unsentOutcomes } from "@/state/ori-outcomes";
import { addUnsent } from "@/state/ori-unsent";
import type { OriSaid } from "@/state/ori-unsent";
import { useAtomCommand } from "@/state/use-atom-command";

import { useOriDraft } from "./use-ori-draft";
import { useOriThread, useWaitedOffline } from "./use-ori-thread";
import { useOriTurns } from "./use-ori-turns";
import type { OriChatReply, OriChatTurn } from "./use-ori-turns";
import { useVoiceRecorder } from "./use-voice-recorder";

/** What waits behind the reply that runs. */
const QUEUE_LIMIT = 5;

// One more than the screen lets in: a recording that began while there was room still has to fit when it ends.
const QUEUE = { maxSize: QUEUE_LIMIT + 1, whenBusy: "queue" } as const;

const NONE_WAITING: readonly never[] = [];

const HISTORY = { pageSize: 500 };

const contentOf = ({ photo, text }: OriSaid) =>
    photo === null
        ? text
        : [
              {
                  source: {
                      mimeType: "image/jpeg",
                      type: "data" as const,
                      value: Base64.encode(new Uint8Array(photo.image)),
                  },
                  type: "image" as const,
              },
          ];

function useLineFacts(line: OriLine) {
    // Plain state, as the library keeps its own: read any other way, the two would render apart.
    const [held, setHeld] = useState(() => ({ facts: line.get(), line }));
    useMirror([line], () => {
        const sync = () => setHeld({ facts: line.get(), line });
        sync();
        return line.subscribe(sync);
    });
    return held.line === line ? held.facts : line.get();
}

/** A recording being heard, a photo being made ready, or either of them failed: a turn no chat has yet. */
function localReply(phase: VoicePhase, photo: boolean): OriChatReply | null {
    if (phase.kind === "failed") {
        return { kind: "failed", reason: phase.reason };
    }
    if (phase.kind !== "sending") {
        return null;
    }
    return { kind: "working", stage: phase.text === null && !photo ? { kind: "hearing" } : null };
}

/** The chat as the server lists it, and whether it was deleted, here or on another phone. */
function useSavedChat(
    line: OriLine,
    facts: LineFacts,
    {
        empty,
        thread: { automatic, isNew, looking, mine, threadId, userId },
    }: {
        /** It was read, and has nothing in it. */
        empty: boolean;
        thread: ReturnType<typeof useOriThread>;
    }
) {
    const signedIn = useCloudAuthenticated();
    const asks = signedIn && userId !== null && !looking && !isNew;
    const { asked, chat: server, failed, profileId } = useOriSavedChat(asks ? threadId : null);
    const never = empty && !mine && facts.said.length === 0;
    const gone = facts.gone || (asks && server === null && (facts.kept === userId || never));
    /** The next chat opens by itself. */
    const passing = gone && automatic;
    useMirror([line, server, userId], () => {
        if (server !== undefined && server !== null && userId !== null) {
            line.keep(userId);
        }
        return undefined;
    });
    useMirror([line, gone, passing], () => {
        if (gone) {
            line.vanish();
        }
        if (passing) {
            openOriChat.reset();
        }
        return undefined;
    });
    return {
        asked,
        /** The profile it belongs to, when that is not the one that is open. Its changes are about another ledger. */
        elsewhere: profileId === undefined || profileId === (activeProfileId() ?? null) ? null : { profileId },
        failed,
        gone,
        passing,
        server,
    };
}

/** Ori's chat: TanStack's `useChat` over the one that is open, with recording, photos, and what waits to be saved. */
export function useOriChat(
    db: Database,
    {
        allowed,
        waits = false,
    }: {
        /** They agreed to send what they say to the AI. Without it a saved chat can only be read. */
        allowed: boolean;
        waits?: boolean;
    }
) {
    const thread = useOriThread();
    const { isNew, looking, threadId } = thread;
    const userId = thread.userId ?? "";
    const runFlow = useAtomCommand(voidFlowCommand);
    const regionCode = useRegionCode();
    const [openedAt] = useState(() => new Date());

    // Filled below: delivering needs the chat, and the chat needs what the recorder reads.
    const deliverRef = useRef<((said: OriSaid, writtenIn?: string) => void) | null>(null);
    const recorder = useVoiceRecorder(db, {
        // While the last chat loads this id is not its own, and what is said then goes to the one that opens.
        chat: {
            deliver: (said) => deliverRef.current?.(said, looking ? undefined : threadId),
            id: threadId,
        },
        waits: waits || !allowed,
    });
    const { context, currency, recording, request } = recorder;
    const { zone } = context;

    // Someone can make an account of their guest one while the chat is open, and it stays the same chat.
    const owner = useLatest(userId);
    const makeLine = () =>
        createOriLine(threadId, {
            isNew: () => isNew,
            recorded: (outcomes) => {
                void runFlow(
                    logged("Failed to forget what the server recorded of Ori's changes")(
                        outcomesArrived(db, { threadId, userId: owner.current }, outcomes)
                    )
                );
            },
            report: () => ({
                outcomes: unsentOutcomes(db, { threadId, userId: owner.current }),
                today: localIsoDate(new Date(), zone),
            }),
            token: (fresh) => oriChatToken(owner.current || null, fresh),
            url: `${CONVEX_SITE_URL}/ori/chat`,
        });
    const [heldLine, setLine] = useState(makeLine);
    let line = heldLine;
    if (line.threadId !== threadId) {
        line = makeLine();
        setLine(line);
    }
    const facts = useLineFacts(line);
    useMirror([line], () => {
        line.open(owner.current, Date.now());
        return () => line.leave(owner.current, Date.now());
    });

    const chat = useChat({
        connection: line.connection,
        forwardedProps: { ...request, ...aiConsentArgs(), profileId: activeProfileId() ?? null },
        history: HISTORY,
        onError: (error) => {
            line.fail(error, chatRef.current.messages.findLast(({ role }) => role === "user")?.id);
            void runFlow(trackCapturesWall(failureOf(error), db));
        },
        persistence: true,
        queue: QUEUE,
        threadId,
    });
    const chatRef = useLatest(chat);

    const messages: readonly UIMessage[] = facts.saved === null ? chat.messages : withSaved(chat.messages, facts.saved);
    const last = messages.findLast(({ role }) => role === "user")?.id;
    const busy = chat.status === "submitted" || chat.status === "streaming";
    const idle = !busy && !chat.isHydrating;
    const closed =
        last === undefined ||
        last === facts.waiting ||
        [facts.failures, facts.hidden, facts.stopped].some((ids) => ids.has(last));
    const working = !closed && (busy || isGoing(facts, last));

    const pump = (free: boolean) => {
        for (const said of allowed ? line.letGo(free) : []) {
            const { id, take } = said;
            const body = { ...take, ...(said.photo !== null && { regionCode }) };
            void chatRef.current.sendMessage({ content: contentOf(said), id }, { body });
        }
    };
    useMirror([line, chat.isHydrating], () => {
        if (!chat.isHydrating) {
            line.loaded(chat.messages);
        }
        return undefined;
    });
    useMirror([line, facts, idle, allowed], () => {
        pump(idle);
        return undefined;
    });
    useMirror([line, facts.saved, idle], () => {
        if (facts.saved !== null && idle) {
            chat.setMessages(withSaved(chat.messages, facts.saved));
            line.shown();
        }
        return undefined;
    });

    const loaded = !chat.isHydrating && !busy;
    /** The last message once more, from where the library has it. */
    const sendAgain = (again: OriSaid) => {
        const at = chat.messages.findIndex(({ id }) => id === again.id);
        chat.setMessages(at === -1 ? chat.messages : chat.messages.slice(0, at));
        line.tryAgain(again);
        pump(idle);
    };
    useMirror([line, facts.back, idle], () => {
        if (facts.back !== null && idle) {
            const again = saidIn(facts, facts.back);
            if (again !== undefined && again.id === last) {
                sendAgain(again);
            } else {
                void line.refresh();
            }
        }
        return undefined;
    });
    const { asked, elsewhere, failed, gone, passing, server } = useSavedChat(line, facts, {
        empty: loaded && messages.length === 0,
        thread,
    });
    /** Another phone wrote in it. */
    const behind = idle && !gone && asked !== null && !messages.some(({ id }) => id === asked);
    useMirror([line, behind, asked], () => {
        if (behind) {
            void line.refresh();
        }
        return undefined;
    });
    useMirror([line, gone, busy], () => {
        if (gone && busy) {
            chat.stop();
        }
        return undefined;
    });
    // What was saved of a reply can only be reported once the server stored it. Leaving the chat does not end it.
    useMirror([line, working], () => {
        if (working) {
            replyStarted(threadId);
        }
        return undefined;
    });
    useOnChange([line, working], ([nextLine, nextWorking], [previousLine]) => {
        if (nextLine === previousLine && !nextWorking) {
            void runFlow(replyEnded(db, threadId));
        }
        return undefined;
    });

    const { known, turns, waiting } = useOriTurns(db, {
        chat: { threadId, userId },
        currency,
        facts,
        messages,
        mine: thread.mine,
        openedAt,
        server,
        working,
    });
    const unread = !(known || gone || looking);
    const unreachable = useWaitedOffline(unread);
    const { phase, saying, sight } = recording;
    const unheard = localReply(phase, sight !== null);
    const local: OriChatTurn[] =
        unheard === null
            ? []
            : [
                  {
                      at: openedAt,
                      id: saying,
                      photo: sight?.photo ?? null,
                      photoGone: false,
                      reply: unheard,
                      text: phase.kind === "failed" ? (phase.transcript ?? "") : (recording.heard ?? ""),
                  },
              ];

    const draft = useOriDraft(db, {
        context,
        photos: new Set(turns.flatMap(({ id, photo, photoGone }) => (photo !== null || photoGone ? [id] : []))),
        waiting: elsewhere === null ? waiting : NONE_WAITING,
        working,
    });

    const queue = queueIn(facts, chat.messages);
    const shownQueue = queue.filter(({ id }) => id !== facts.straight || id === facts.waiting || facts.on === "person");

    const down = useCloudSocketDown();
    useOnChange([down], ([isDown]) => {
        if (!isDown) {
            line.reload();
        }
        return undefined;
    });

    const deliver = (said: OriSaid, writtenIn = threadId) => {
        if (writtenIn !== threadId) {
            addUnsent({ threadId: writtenIn, userId }, said, Date.now());
            return;
        }
        if (gone) {
            return;
        }
        line.say(said, idle);
        thread.named();
        pump(idle);
    };
    useLayoutMirror([deliver], () => {
        deliverRef.current = deliver;
        return undefined;
    });

    const full = queue.length >= QUEUE_LIMIT;

    /** False when there is no room, and the text stays where it was typed. */
    const send = (text: string) => {
        const words = text.trim();
        if (words === "" || full || looking || gone) {
            return false;
        }
        if (recording.phase.kind === "sending") {
            // The recorder is busy with a photo or a recording, which typing must not replace.
            deliver({ id: newId(), photo: null, take: null, text: words });
        } else {
            recording.sendText(words);
        }
        return true;
    };

    const state = () => {
        if (thread.offline || thread.failed || failed || unreachable || (facts.offline && chat.isHydrating)) {
            return { kind: "unavailable", why: "offline" } as const;
        }
        if (gone) {
            return passing ? ({ kind: "loading" } as const) : ({ kind: "unavailable", why: "gone" } as const);
        }
        if (looking || unread || (chat.isHydrating && !isNew)) {
            return { kind: "loading" } as const;
        }
        return {
            chat: {
                draft: draft.draft,
                id: threadId,
                queue: shownQueue.map(({ id, photo, text }) => ({ id, photo: photo?.shown ?? null, text })),
                turns: [...turns, ...local],
            },
            kind: "open",
        } as const;
    };

    return {
        draft,
        elsewhere,
        /** Room for one more message. Recording and photos wait for it too. */
        full,
        /** The picture an entry read from it keeps. */
        pictureOf: (turnId: string) => saidIn(facts, turnId)?.photo?.image ?? null,
        recorder,
        reload: () => line.reload(),
        removeQueued: (id: string) => {
            const held = chat.queue.find(({ content }) => Predicate.hasProperty(content, "id") && content.id === id);
            if (held !== undefined) {
                chat.cancelQueued(held.id);
            }
            line.remove(id);
        },
        /** Only for a reply that failed or was stopped. */
        retry: (turnId: string) => {
            if (turnId === saying) {
                recording.retry();
                return;
            }
            const turn = turns.find(({ id }) => id === turnId);
            if (turn === undefined || (turn.reply.kind !== "failed" && turn.reply.kind !== "stopped")) {
                return;
            }
            if (turn.photoGone) {
                recording.attach("library");
                return;
            }
            const again = saidAgain(facts, turn, last);
            if (again.id === last) {
                sendAgain(again);
            } else {
                deliver(again);
            }
        },
        send,
        state: state(),
        /** What the last turn shows as working: a recording or a photo on its way here, or the reply that runs. */
        stop: () => {
            if (recording.phase.kind === "sending") {
                recording.drop();
            } else if (working && last !== undefined) {
                line.stop(last);
                chat.stop();
            }
        },
        threadId,
        userId,
    };
}

export type OriChatHook = ReturnType<typeof useOriChat>;
