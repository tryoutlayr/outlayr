import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import Clock01Icon from "@hugeicons-pro/core-stroke-rounded/Clock01Icon";
import SquareLock02Icon from "@hugeicons-pro/core-stroke-rounded/SquareLock02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { LegendList } from "@legendapp/list/react-native";
import type { LegendListRef } from "@legendapp/list/react-native";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { Button } from "panelui-native/components/button";
import { use, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
    AccessibilityInfo,
    Keyboard,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    useWindowDimensions,
    View,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SHORT_SCREEN_HEIGHT } from "@/components/first-run-parts";
import { Text } from "@/components/text";
import { useKeyboardShown } from "@/components/transaction-form/stage/use-keyboard-shown";
import { cn } from "@/components/tw";
import { useNow } from "@/data/use-now";
import { formatRelativeDay } from "@/domain/dates";
import { LARGEST_TITLE_FONT_SCALE, useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import type { VoiceFailure } from "@/hooks/use-voice-entry";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useOnChange } from "@/lib/lifecycle";
import { useColors } from "@/theme/use-colors";

import { fateLines, stageLine } from "./chat-wording";
import { FAILURE_KEY } from "./failure-wording";
import { Arriving, ArrivingRow, ShownRowsContext } from "./ori-arrival";
import { draftArrives, draftCount, draftTitle, OriChangeRow, OriDraftTitle } from "./ori-changes";
import type { OriChange, OriChat, OriChatViewProps, OriDraft, OriTurn } from "./ori-chat-props";
import { OriChatToolbar } from "./ori-chat-toolbar";
import { dockInset, OriDock } from "./ori-dock";
import { FittingExamples } from "./ori-examples";
import { OriListening } from "./ori-listening";
import { OriNewsRow } from "./ori-news-row";
import { OriNotice } from "./ori-notice";
import { OriStage } from "./ori-stage";
import { OriTodayView } from "./ori-today";
import { OriTurnRow } from "./ori-turn";
import { useOriMoney } from "./use-ori-money";

/** What the server takes while it answers. */
const MAX_WAITING = 5;
/** Where a new message lands: under a glimpse of what came before, with the rest of the screen for its answer. */
const LANDING = 0.28;
const DOCK_GAP = 8;
/** Ori and the greeting of a new chat, over the examples. */
const GREETING_HEIGHT = 190;

const noop = () => undefined;

type Item = { id: string } & (
    | { day: Date; kind: "day" }
    | { kind: "news" }
    | { kind: "title" }
    | { change: OriChange; first: boolean; kind: "change" }
    | { kind: "turn"; latest: boolean; turn: OriTurn }
    | { kind: "waiting"; place: number | null; text: string; waitingId: string }
);

function itemsOf({ draft, queue, turns }: OriChat, news: boolean, now: Date, zone: LedgerZone): Item[] {
    const { startOfDay } = zonedCalendar(zone);
    const dayOf = (date: Date) => startOfDay(date).getTime();
    const items: Item[] = news ? [{ id: "news", kind: "news" }] : [];
    const today = dayOf(now);
    const manyDays = turns.some(({ at }) => dayOf(at) !== today);
    let day: number | null = null;
    for (const [index, turn] of turns.entries()) {
        const on = dayOf(turn.at);
        if (manyDays && on !== day) {
            items.push({ day: turn.at, id: `day:${on}`, kind: "day" });
        }
        day = on;
        items.push({ id: turn.id, kind: "turn", latest: index === turns.length - 1, turn });
    }
    if (draft !== null && draft.changes.length > 0) {
        items.push({ id: "title", kind: "title" });
        for (const [index, change] of draft.changes.entries()) {
            items.push({ change, first: index === 0, id: `change:${change.key}`, kind: "change" });
        }
    }
    const full = queue.length >= MAX_WAITING;
    for (const [index, { id, text }] of queue.entries()) {
        items.push({ id: `waiting:${id}`, kind: "waiting", place: full ? index + 1 : null, text, waitingId: id });
    }
    return items;
}

function DayRow({ day, zone }: { day: Date; zone: LedgerZone }) {
    const { language } = useLanguage();
    const now = new Date(useNow());
    return (
        <Text accessibilityRole="header" className="text-callout text-foreground font-sans-bold px-6 pt-4">
            {formatRelativeDay(day, now, language, zone)}
        </Text>
    );
}

function WaitingRow({ onRemove, place, text }: { onRemove: () => void; place: number | null; text: string }) {
    const t = useTranslation();
    const colors = useColors();
    const label = place === null ? t("chat.queue.waiting") : t("chat.queue.full", { place });
    return (
        <View className="border-border mx-6 flex-row items-center gap-3 border-t py-2">
            <HugeiconsIcon color={colors.muted} icon={Clock01Icon} size={18} strokeWidth={1.8} />
            <View accessibilityLabel={`${label}, ${text}`} accessible className="min-w-0 flex-1">
                <Text className="text-footnote text-muted font-sans-medium">{label}</Text>
                <Text className="text-body text-foreground">{text}</Text>
            </View>
            <Pressable
                accessibilityLabel={`${t("chat.queue.remove")}, ${text}`}
                accessibilityRole="button"
                className="android:size-12 -mr-3 size-11 items-center justify-center active:opacity-60"
                onPress={onRemove}
            >
                <HugeiconsIcon color={colors.foreground} icon={Cancel01Icon} size={18} strokeWidth={1.8} />
            </Pressable>
        </View>
    );
}

/** What the last reply says to someone who cannot see it. Fields are read on their rows, not as they arrive. */
function useAnnouncement(chat: OriChat): string | null {
    const t = useTranslation();
    const money = useOriMoney();
    const reply = chat.turns.at(-1)?.reply;
    const { draft } = chat;
    if (reply === undefined) {
        return null;
    }
    switch (reply.kind) {
        case "working": {
            return stageLine(reply.stage, draft?.changes.some(({ touched }) => touched) === true, t);
        }
        case "changed": {
            const lines = fateLines(reply, money, t).map(({ spoken }) => spoken);
            return [...lines, draft === null ? null : draftTitle(draft, t)].filter(Boolean).join(". ");
        }
        case "asked": {
            return reply.prompt;
        }
        case "failed": {
            return t(FAILURE_KEY[reply.reason]);
        }
        case "stopped": {
            return t("chat.stopped");
        }
        default: {
            return null;
        }
    }
}

type Way = Pick<OriChatViewProps["on"], "retry" | "seePro" | "settings">;

/** The way on from a failure: what is missing first, and the same message again otherwise. */
function wayOn(reason: VoiceFailure, turnId: string, entitled: boolean, on: Way, t: TranslateFn) {
    if (reason === "denied" || reason === "cameraDenied") {
        return { label: t("voice.action.settings"), onPress: on.settings };
    }
    if (reason === "notEntitled" && !entitled) {
        return { label: t("pro.action.see"), onPress: on.seePro };
    }
    return { label: t("common.retry"), onPress: () => on.retry(turnId) };
}

function saveLabel(draft: OriDraft, t: TranslateFn): string {
    if (draft.saving) {
        return t("chat.saving");
    }
    const count = draftCount(draft);
    const deletes = draft.asks === "delete";
    if (count === 0) {
        return t(deletes ? "common.delete" : "voice.action.save");
    }
    return t(deletes ? "voice.plan.delete" : "voice.plan.save", { count });
}

/** The count was there before this message, so it is not news while the first changes arrive. */
function Unsaved({ draft }: { draft: OriDraft }) {
    const t = useTranslation();
    const colors = useColors();
    return (
        <View className="min-h-16 flex-row items-center justify-center gap-2 px-6 py-2">
            {draftArrives(draft) ? null : (
                <>
                    <HugeiconsIcon color={colors.muted} icon={SquareLock02Icon} size={18} strokeWidth={1.8} />
                    <Text className="text-body text-muted font-sans-medium">
                        {t("chat.unsaved", { count: draftCount(draft) })}
                    </Text>
                </>
            )}
        </View>
    );
}

function Foot({
    chat: { draft, turns },
    entitled,
    on,
}: {
    chat: OriChat;
    entitled: boolean;
    on: OriChatViewProps["on"];
}) {
    const t = useTranslation();
    const stacked = useAccessibilityTextSize();
    const typing = useKeyboardShown();
    const last = turns.at(-1);
    if (typing || last === undefined) {
        return null;
    }
    const { id, reply } = last;
    const way = reply.kind === "failed" ? wayOn(reply.reason, id, entitled, on, t) : null;
    const held = draft !== null && !draft.settled;
    const buttons = !held && (draft !== null || way !== null);
    return (
        // The buttons take the place the count held, so the end of a reply moves nothing.
        <Arriving value={buttons ? (way?.label ?? "save") : "held"}>
            {held ? <Unsaved draft={draft} /> : null}
            {buttons ? (
                <View className={cn("min-h-16 gap-3 px-6 py-2", !stacked && "flex-row flex-wrap")}>
                    {way === null ? null : (
                        <View className={cn(!stacked && "grow")}>
                            <Button
                                className="rounded-full"
                                fullWidth={stacked}
                                onPress={way.onPress}
                                size="lg"
                                variant={draft === null ? "primary" : "secondary"}
                            >
                                {way.label}
                            </Button>
                        </View>
                    )}
                    {draft === null ? null : (
                        // Beside the other button it takes the room; on a line of its own, each fills it.
                        <View className={cn(!stacked && "grow-[100]")}>
                            <Button
                                className="rounded-full"
                                disabled={draft.saving || draftCount(draft) === 0}
                                fullWidth={stacked}
                                onPress={on.save}
                                size="lg"
                                variant="primary"
                            >
                                {saveLabel(draft, t)}
                            </Button>
                        </View>
                    )}
                </View>
            ) : null}
        </Arriving>
    );
}

function Conversation({
    chat,
    elsewhere,
    entitled,
    headerHeight,
    on,
    reopened,
    today,
    zone,
}: Pick<OriChatViewProps, "elsewhere" | "entitled" | "on" | "today" | "zone"> & {
    chat: OriChat;
    headerHeight: number;
    reopened: boolean;
}) {
    const reducedMotion = useReducedMotion();
    const largeText = useAccessibilityTextSize();
    const now = new Date(useNow());
    const list = useRef<LegendListRef>(null);
    const [height, setHeight] = useState(0);
    const [ready, setReady] = useState(false);
    const news = elsewhere === null && reopened && today?.result?.kind === "matters" ? today.result : null;
    const items = itemsOf(chat, news !== null, now, zone);
    const [shown] = useState(() => new Set(reopened ? items.map(({ id }) => id) : []));
    const { draft } = chat;
    const writes = draft?.changes.some(({ touched }) => touched) === true;
    const settled = draft?.settled === true;
    const latest = items.findLastIndex(({ kind }) => kind === "turn");
    const landing = headerHeight + Math.round(height * LANDING);
    // Without a `viewPosition` the list puts its last row at the bottom, and an answer would open past its start.
    const place = { index: latest, viewOffset: landing, viewPosition: 0 };

    useOnChange([chat.turns.at(-1)?.id], () => {
        void list.current?.scrollToIndex({ ...place, animated: !reducedMotion });
        return undefined;
    });

    const rowOf = (item: Item): ReactNode => {
        switch (item.kind) {
            case "news": {
                return news === null ? null : <OriNewsRow onOpen={on.open} result={news} zone={zone} />;
            }
            case "day": {
                return <DayRow day={item.day} zone={zone} />;
            }
            case "turn": {
                // In a chat of another profile nothing can be answered, so its last message is a past one too.
                const isLatest = item.latest && elsewhere === null;
                return (
                    <OriTurnRow
                        latest={isLatest}
                        // Only the latest one uses these, and they change with every piece of its reply.
                        onStop={isLatest ? on.stop : noop}
                        turn={item.turn}
                        writes={isLatest && writes}
                        zone={zone}
                    />
                );
            }
            case "title": {
                return draft === null ? null : <OriDraftTitle draft={draft} />;
            }
            case "change": {
                return <OriChangeRow change={item.change} first={item.first} on={on} settled={settled} />;
            }
            default: {
                return (
                    <WaitingRow onRemove={() => on.removeQueued(item.waitingId)} place={item.place} text={item.text} />
                );
            }
        }
    };

    const foot = elsewhere === null ? <Foot chat={chat} entitled={entitled} on={on} /> : null;
    return (
        <>
            <View className="flex-1" onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}>
                {height === 0 ? null : (
                    <ShownRowsContext value={shown}>
                        <LegendList
                            ListFooterComponent={largeText ? <View className="pt-4">{foot}</View> : null}
                            anchoredEndSpace={{ anchorIndex: latest, anchorOffset: landing }}
                            contentContainerStyle={{ paddingBottom: 16, paddingTop: headerHeight }}
                            data={items}
                            getItemType={({ kind }: Item) => kind}
                            // The list stays hidden until this scroll ends, and a new chat has nowhere to scroll.
                            initialScrollIndex={reopened ? place : undefined}
                            keyExtractor={({ id }: Item) => id}
                            keyboardDismissMode="on-drag"
                            keyboardShouldPersistTaps="handled"
                            // On iOS the first scroll runs before the rows are measured and stops short of the message.
                            onReady={() => {
                                void list.current?.scrollToIndex({ ...place, animated: false });
                                setReady(true);
                            }}
                            ref={list}
                            renderItem={({ item }: { item: Item }) => (
                                <ArrivingRow id={item.id}>{rowOf(item)}</ArrivingRow>
                            )}
                            scrollIndicatorInsets={{ top: headerHeight }}
                            showsVerticalScrollIndicator={false}
                            // After the photo picker, UIKit draws the header too tall until the list changes its size.
                            style={{ marginBottom: ready ? 0 : 1 }}
                        />
                    </ShownRowsContext>
                )}
            </View>
            {largeText ? null : foot}
        </>
    );
}

/** What another chat still holds. */
function ResumeRow({ onResume, unsaved }: { onResume: () => void; unsaved: OriChatViewProps["unsaved"] }) {
    const t = useTranslation();
    if (unsaved === null) {
        return null;
    }
    const { count, title } = unsaved;
    const detail = t("chat.resumeDetail", { count });
    return (
        <Pressable
            accessibilityLabel={[title, detail, t("chat.resume")].join(", ")}
            accessibilityRole="button"
            className="border-border mx-6 min-h-[60px] flex-row items-center gap-3 border-t py-2.5 active:opacity-60"
            onPress={onResume}
        >
            <View className="min-w-0 flex-1">
                <Text className="text-body text-foreground font-sans-semibold" numberOfLines={1}>
                    {title}
                </Text>
                <Text className="text-footnote text-muted">{detail}</Text>
            </View>
            <Text className="text-body text-tint font-sans-semibold">{t("chat.resume")}</Text>
        </Pressable>
    );
}

function Opening({
    examples,
    headerHeight,
    input: { level, partial, text, voice },
    on,
    today,
    unsaved,
    zone,
}: Pick<OriChatViewProps, "examples" | "input" | "on" | "today" | "unsaved" | "zone"> & { headerHeight: number }) {
    const t = useTranslation();
    const { fontScale, height: screen } = useWindowDimensions();
    const typing = useKeyboardShown();
    const largeText = useAccessibilityTextSize();
    const [height, setHeight] = useState(0);
    const phases = { listening: "listening", off: "idle", starting: "starting" } as const;
    const phase = phases[voice];
    const result = today?.result ?? null;
    const news = voice === "off" && text === "" && result?.kind !== "nothing" ? result : null;
    // Held in place, it would cover the news' own buttons.
    const crowded = news?.kind === "matters" && screen < SHORT_SCREEN_HEIGHT;
    const footScrolls = crowded || (news !== null && largeText);
    const foot =
        voice === "off" && !typing ? (
            <>
                <ResumeRow onResume={on.resume} unsaved={unsaved} />
                <View className="px-6 py-2">
                    <Button className="rounded-full" fullWidth onPress={on.manual} size="lg" variant="secondary">
                        {t("voice.action.manual")}
                    </Button>
                </View>
            </>
        ) : null;
    return (
        <OriStage level={level} state={voice === "listening" ? "listening" : "idle"}>
            <View className="flex-1" style={{ paddingTop: headerHeight }}>
                <View className="flex-1" onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}>
                    {voice === "off" && today !== undefined && result?.kind !== "nothing" ? (
                        <OriTodayView
                            {...today}
                            examples={examples}
                            foot={footScrolls ? foot : undefined}
                            onExample={on.tryExample}
                            onOpen={on.open}
                            result={news}
                            underBar
                            zone={zone}
                        />
                    ) : (
                        <Pressable accessible={false} className="flex-1" onPress={Keyboard.dismiss}>
                            <OriListening partial={partial} phase={phase} />
                            {partial.trim() === "" ? (
                                <View className="px-6">
                                    <FittingExamples
                                        examples={examples}
                                        onPick={on.tryExample}
                                        room={height - GREETING_HEIGHT * Math.min(fontScale, LARGEST_TITLE_FONT_SCALE)}
                                    />
                                </View>
                            ) : null}
                        </Pressable>
                    )}
                </View>
                {footScrolls ? null : foot}
            </View>
        </OriStage>
    );
}

function Unavailable({
    headerHeight,
    on,
    why,
}: {
    headerHeight: number;
    on: Pick<OriChatViewProps["on"], "manual" | "newChat" | "reload">;
    why: "gone" | "offline";
}) {
    const t = useTranslation();
    const gone = why === "gone";
    return (
        <View className="flex-1 justify-between px-6" style={{ paddingTop: headerHeight }}>
            <OriNotice
                body={gone ? undefined : t("voice.failed.offline")}
                title={t(gone ? "chat.gone" : "chat.offline")}
            />
            <View className="gap-3 py-2">
                {/* A deleted chat cannot come back, so trying again would only fail again. */}
                <Button
                    className="rounded-full"
                    fullWidth
                    onPress={gone ? on.newChat : on.reload}
                    size="lg"
                    variant="primary"
                >
                    {t(gone ? "chat.new" : "common.retry")}
                </Button>
                {gone ? null : (
                    <Button className="rounded-full" fullWidth onPress={on.manual} size="lg" variant="secondary">
                        {t("voice.action.manual")}
                    </Button>
                )}
            </View>
        </View>
    );
}

function OpenChat({
    chat,
    input,
    ...rest
}: Omit<OriChatViewProps, "chat" | "overlay"> & { chat: OriChat; headerHeight: number }) {
    // A chat that began on the opening has already said what matters today.
    const [reopened] = useState(chat.turns.length > 0);
    return chat.turns.length === 0 ? (
        <Opening {...rest} input={input} />
    ) : (
        <Conversation {...rest} chat={chat} reopened={reopened} />
    );
}

/** Reads the chat aloud as it changes. Its own component, so opening another chat is not a change. */
function Announcer({ chat }: { chat: OriChat }) {
    useOnChange([useAnnouncement(chat)], ([next]) => {
        if (next !== null) {
            AccessibilityInfo.announceForAccessibility(next);
        }
        return undefined;
    });
    return null;
}

export function OriChatView({ chat: state, elsewhere, input, on, overlay, ...rest }: OriChatViewProps) {
    // The iOS modal card starts below the window, which the keyboard is measured against, and the dock already
    // keeps clear of the home indicator that the keyboard covers.
    const insets = useSafeAreaInsets();
    // Android's bar is opaque and above the content.
    const headerHeight = Platform.OS === "ios" ? (use(HeaderHeightContext) ?? 0) : 0;
    const chat = state.kind === "open" ? state.chat : null;
    const saving = chat?.draft?.saving === true;
    const full = chat !== null && chat.queue.length >= MAX_WAITING;

    return (
        <View className="bg-background flex-1">
            <OriChatToolbar disabled={saving} onClose={on.close} onNewChat={on.newChat} />
            {chat === null ? null : <Announcer chat={chat} key={chat.id} />}
            <KeyboardAvoidingView
                behavior="padding"
                className="flex-1"
                keyboardVerticalOffset={(Platform.OS === "ios" ? insets.top : 0) - dockInset(insets.bottom) + DOCK_GAP}
            >
                <View className="flex-1" key={chat?.id ?? state.kind}>
                    {state.kind === "unavailable" ? (
                        <Unavailable headerHeight={headerHeight} on={on} why={state.why} />
                    ) : null}
                    {chat === null ? null : (
                        <OpenChat
                            {...rest}
                            chat={chat}
                            elsewhere={elsewhere}
                            headerHeight={headerHeight}
                            input={input}
                            on={on}
                        />
                    )}
                </View>
                {elsewhere === null ? (
                    <OriDock
                        asks={input.asks}
                        disabled={saving || state.kind === "unavailable"}
                        full={full}
                        inputRef={input.ref}
                        level={input.level}
                        listening={input.voice === "listening"}
                        onAttach={on.attach}
                        onCancel={on.cancelVoice}
                        onChangeText={on.changeText}
                        onFinish={on.finishVoice}
                        onFocus={on.focusInput}
                        onSend={() => {
                            // The changes arrive where the keyboard was.
                            Keyboard.dismiss();
                            on.send();
                        }}
                        onStart={on.startVoice}
                        partial={input.partial}
                        starting={input.voice === "starting"}
                        text={input.text}
                    />
                ) : (
                    <Text
                        className="text-footnote text-muted px-6 pt-5 text-center"
                        style={{ paddingBottom: Math.max(insets.bottom, 20) }}
                    >
                        {elsewhere}
                    </Text>
                )}
            </KeyboardAvoidingView>
            {overlay}
        </View>
    );
}
