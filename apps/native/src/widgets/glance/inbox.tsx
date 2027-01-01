import { Box, Button, Column, Image, Row, Spacer, Text } from "@expo/ui/jetpack-compose";
import {
    background,
    cornerRadius,
    fillMaxSize,
    height,
    paddingAll,
    size,
    width,
} from "@expo/ui/jetpack-compose/modifiers";
import type { WidgetEnvironment } from "expo-widgets";
import { createWidget } from "expo-widgets";

import type { ReviewCopy, ReviewCountProps, ReviewPresses, ReviewRowProps } from "../review-props";
import type { WidgetEnvelope } from "./envelope";
import { INBOX_PLACEHOLDER } from "./placeholders";

export type InboxSnapshot = WidgetEnvelope<ReviewCopy> & ReviewPresses;

/** The iOS `review.tsx` for Android. A press can only hand props back, so the app files it. */
const InboxWidget = (snapshot: InboxSnapshot, environment: WidgetEnvironment) => {
    "widget";

    const [language = "en", region = ""] = (environment.locale ?? "en").split("-");
    const byTag: Partial<Record<string, ReviewCopy>> = snapshot.locales;
    const props = byTag[`${language}-${region}`] ?? byTag[language] ?? snapshot.locales.en;
    const { palette } = snapshot;
    const widgetWidth = environment.width ?? 340;
    const widgetHeight = environment.height ?? 150;
    const pad = 14;
    const inner = widgetWidth - pad * 2;
    const headerHeight = 26;
    const stacked = widgetHeight >= 260;
    const countHeight = stacked ? 32 : 24;
    const countLines = stacked ? props.counts.length : Math.min(1, props.counts.length);
    const room = widgetHeight - pad * 2 - headerHeight - countLines * countHeight;

    const confirmed = snapshot.pressed?.batch === snapshot.batch ? snapshot.pressed.ids : snapshot.carried;
    // A press is evaluated with no size, and only a button in this layout answers it, so it gets every row. The
    // picker's preview has no size either: it clips what does not fit.
    const limit = environment.height === undefined ? Number.POSITIVE_INFINITY : Math.max(1, Math.floor(room / 36));
    // The last one stays, filled in, so the tap shows and can be undone. With one row it would block the next.
    const gone = limit === 1 ? confirmed : confirmed.slice(0, -1);
    const rows = props.rows.filter((row) => !gone.includes(row.id)).slice(0, limit);
    const rowHeight = Math.min(48, Math.max(Math.min(36, room), Math.floor(room / Math.max(1, rows.length))));
    const left = props.total - confirmed.length;

    const tap = 48;
    const amountWidth = Math.ceil(Math.max(4, ...rows.map((row) => row.amount.length)) * 14 * 0.58);
    const nameWidth = inner - tap - 8 - amountWidth;
    // Glance cuts a long line without an ellipsis.
    const fit = (text: string, available: number, fontSize: number) => {
        const budget = Math.floor(available / (fontSize * 0.56));
        return text.length > budget ? `${text.slice(0, Math.max(1, budget - 1)).trimEnd()}…` : text;
    };

    const hairline = <Box modifiers={[size(inner, 1), background(palette.border)]} />;

    const rowOf = (entry: ReviewRowProps) => {
        const done = confirmed.includes(entry.id);
        return (
            <Column key={entry.id}>
                {hairline}
                <Row verticalAlignment="center" modifiers={[height(rowHeight - 1)]}>
                    <Button {...{ target: entry.url }} modifiers={[size(inner - tap, rowHeight - 1)]}>
                        <Row verticalAlignment="center" modifiers={[fillMaxSize()]}>
                            <Column modifiers={[width(nameWidth)]}>
                                <Text
                                    color={done ? palette.muted : palette.ink}
                                    maxLines={1}
                                    style={{ fontSize: 13, fontWeight: "500" }}
                                >
                                    {fit(entry.note, nameWidth, 13)}
                                </Text>
                                <Text color={palette.muted} maxLines={1} style={{ fontSize: 11 }}>
                                    {fit(entry.source, nameWidth, 11)}
                                </Text>
                            </Column>
                            <Spacer modifiers={[width(8)]} />
                            <Box contentAlignment="centerEnd" modifiers={[width(amountWidth)]}>
                                <Text
                                    color={entry.income ? palette.income : palette.ink}
                                    maxLines={1}
                                    style={{ fontSize: 14, fontWeight: "500" }}
                                >
                                    {entry.amount}
                                </Text>
                            </Box>
                        </Row>
                    </Button>
                    <Button
                        {...{ target: `confirm:${entry.id}` }}
                        modifiers={[size(tap, rowHeight - 1)]}
                        onClick={() => ({
                            pressed: {
                                batch: snapshot.batch,
                                ids: done ? confirmed.filter((id) => id !== entry.id) : [...confirmed, entry.id],
                            },
                        })}
                    >
                        <Box contentAlignment="centerEnd" modifiers={[fillMaxSize()]}>
                            <Box
                                contentAlignment="center"
                                modifiers={[
                                    size(30, 30),
                                    cornerRadius(15),
                                    background(done ? palette.ink : palette.subtle),
                                ]}
                            >
                                <Box
                                    contentAlignment="center"
                                    modifiers={[
                                        size(27, 27),
                                        cornerRadius(14),
                                        background(done ? palette.ink : palette.background),
                                    ]}
                                >
                                    <Image
                                        contentDescription={`${done ? props.confirmed : props.confirm}, ${entry.note}`}
                                        modifiers={[size(16, 16)]}
                                        source={{ uri: "widget_check" }}
                                        tint={done ? palette.background : palette.ink}
                                    />
                                </Box>
                            </Box>
                        </Box>
                    </Button>
                </Row>
            </Column>
        );
    };

    const quiet = (value: string) => (
        <Text color={palette.muted} maxLines={1} style={{ fontSize: 12, fontWeight: "500" }}>
            {value}
        </Text>
    );

    const wideCount = (count: ReviewCountProps) => (
        <Column key={count.url}>
            {hairline}
            <Button {...{ target: count.url }} modifiers={[size(inner, countHeight - 1)]}>
                <Box modifiers={[fillMaxSize()]}>
                    <Box contentAlignment="centerStart" modifiers={[fillMaxSize()]}>
                        {quiet(count.label)}
                    </Box>
                    <Box contentAlignment="centerEnd" modifiers={[fillMaxSize()]}>
                        {quiet(`${count.action}  ›`)}
                    </Box>
                </Box>
            </Button>
        </Column>
    );

    const narrowCounts = (
        <Column>
            {hairline}
            <Row>
                {props.counts.map((count, index) => {
                    const first = props.counts.length > 1 && index === 0;
                    const share = props.counts.length > 1 ? 0.64 : 1;
                    const column = Math.floor(inner * (index === 0 ? share : 1 - share));
                    const label = first ? count.label : `${count.label} · ${count.action}`;
                    return (
                        <Button key={count.url} {...{ target: count.url }} modifiers={[size(column, countHeight - 1)]}>
                            <Box
                                contentAlignment={index === 0 ? "centerStart" : "centerEnd"}
                                modifiers={[fillMaxSize()]}
                            >
                                {quiet(`${fit(label, column - 14, 12)}  ›`)}
                            </Box>
                        </Button>
                    );
                })}
            </Row>
        </Column>
    );

    return (
        <Box modifiers={[fillMaxSize(), cornerRadius(24), background(palette.background), paddingAll(pad)]}>
            <Column>
                <Button {...{ target: props.url }} modifiers={[size(inner, headerHeight)]}>
                    <Box contentAlignment="topStart" modifiers={[fillMaxSize()]}>
                        <Text color={palette.ink} maxLines={1} style={{ fontSize: 14, fontWeight: "bold" }}>
                            {left > 0 ? `${props.title} · ${left}` : props.title}
                        </Text>
                    </Box>
                </Button>
                {rows.length === 0 ? (
                    <Column>
                        {hairline}
                        <Button {...{ target: props.url }} modifiers={[size(inner, Math.max(24, room - 1))]}>
                            <Box contentAlignment="centerStart" modifiers={[fillMaxSize()]}>
                                <Text color={palette.ink} maxLines={1} style={{ fontSize: 18, fontWeight: "500" }}>
                                    {props.empty}
                                </Text>
                            </Box>
                        </Button>
                    </Column>
                ) : (
                    <Column modifiers={[height(room)]}>{rows.map(rowOf)}</Column>
                )}
                {stacked ? props.counts.map(wideCount) : null}
                {!stacked && props.counts.length > 0 ? narrowCounts : null}
            </Column>
        </Box>
    );
};

export default createWidget<InboxSnapshot>("Inbox", InboxWidget, INBOX_PLACEHOLDER);
