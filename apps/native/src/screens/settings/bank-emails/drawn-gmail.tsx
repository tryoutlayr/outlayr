import ArrowDown01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import FilterHorizontalIcon from "@hugeicons-pro/core-stroke-rounded/FilterHorizontalIcon";
import GridViewIcon from "@hugeicons-pro/core-stroke-rounded/GridViewIcon";
import HelpCircleIcon from "@hugeicons-pro/core-stroke-rounded/HelpCircleIcon";
import Search01Icon from "@hugeicons-pro/core-stroke-rounded/Search01Icon";
import Settings01Icon from "@hugeicons-pro/core-stroke-rounded/Settings01Icon";
import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import type { ReactNode } from "react";
import { View } from "react-native";

import { useTranslation } from "@/i18n/context";

import { Box, DrawnPage, Filled, Glyph, Ink, Radio, Ring, usePage } from "./drawn-parts";

const INBOX_BARS = ["92%", "78%", "86%", "70%"] as const;

export function DrawnQuickSettings() {
    const t = useTranslation();
    const page = usePage();
    return (
        <DrawnPage label={t("settings.bankEmails.gmail.find.picture")}>
            <View
                style={{
                    alignItems: "center",
                    backgroundColor: page.bar,
                    flexDirection: "row",
                    gap: 22,
                    height: 40,
                    justifyContent: "flex-end",
                    paddingHorizontal: 14,
                }}
            >
                <Glyph icon={HelpCircleIcon} />
                <View style={{ backgroundColor: page.track, borderRadius: 15, padding: 6 }}>
                    <Glyph color={page.ink} icon={Settings01Icon} />
                </View>
                <Glyph icon={GridViewIcon} />
            </View>
            <View style={{ flexDirection: "row" }}>
                <View style={{ flex: 38 }}>
                    <View style={{ alignItems: "center", flexDirection: "row", gap: 8, height: 32, paddingLeft: 10 }}>
                        <Ink color={page.muted} style={{ flex: 1 }}>
                            1–50
                        </Ink>
                        <Glyph icon={ArrowLeft01Icon} size={16} />
                        <Glyph icon={ArrowRight01Icon} size={16} />
                    </View>
                    {INBOX_BARS.map((width) => (
                        <View
                            key={width}
                            style={{ borderColor: page.line, borderTopWidth: 1, justifyContent: "center", padding: 12 }}
                        >
                            <View style={{ backgroundColor: page.track, height: 5, width }} />
                        </View>
                    ))}
                </View>
                <View style={{ borderColor: page.line, borderLeftWidth: 1, flex: 62, gap: 8, padding: 12 }}>
                    <View style={{ alignItems: "center", flexDirection: "row" }}>
                        <Ink bold size={14} style={{ flex: 1 }}>
                            {t("settings.bankEmails.draw.quick")}
                        </Ink>
                        <Glyph icon={Cancel01Icon} size={14} />
                    </View>
                    <Ring radius={20}>
                        <View
                            style={{
                                alignItems: "center",
                                borderColor: page.line,
                                borderRadius: 16,
                                borderWidth: 1,
                                paddingHorizontal: 8,
                                paddingVertical: 6,
                            }}
                        >
                            <Ink bold color={page.blue}>
                                {t("settings.bankEmails.draw.seeAll")}
                            </Ink>
                        </View>
                    </Ring>
                    <View style={{ backgroundColor: page.line, height: 1 }} />
                    <Ink color={page.muted} size={11}>
                        {t("settings.bankEmails.draw.density")}
                    </Ink>
                    <Choice on>{t("settings.bankEmails.draw.default")}</Choice>
                    <Choice>{t("settings.bankEmails.draw.comfortable")}</Choice>
                </View>
            </View>
        </DrawnPage>
    );
}

function Choice({ children, on = false }: { children: string; on?: boolean }) {
    return (
        <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
            <Radio on={on} />
            <Ink>{children}</Ink>
        </View>
    );
}

function ForwardingTab({ children, label }: { children: ReactNode; label: string }) {
    const t = useTranslation();
    const page = usePage();
    return (
        <DrawnPage label={label}>
            <View
                style={{ borderBottomWidth: 1, borderColor: page.line, gap: 10, paddingHorizontal: 12, paddingTop: 12 }}
            >
                <Ink size={17}>{t("settings.bankEmails.draw.settings")}</Ink>
                <View style={{ flexDirection: "row", gap: 14 }}>
                    <Ink color={page.muted} size={12}>
                        {t("settings.bankEmails.draw.filtersTab")}
                    </Ink>
                    <View style={{ borderBottomWidth: 3, borderColor: page.blue, flexShrink: 0, paddingBottom: 8 }}>
                        <Ink bold color={page.blue} size={12}>
                            {t("settings.bankEmails.draw.forwardingTab")}
                        </Ink>
                    </View>
                </View>
            </View>
            <View style={{ flexDirection: "row", gap: 12, padding: 12, paddingBottom: 16 }}>
                <View style={{ gap: 6, width: 88 }}>
                    <Ink bold lines={2}>
                        {t("settings.bankEmails.draw.forwarding")}
                    </Ink>
                    <Ink color={page.blue} lines={2}>
                        {t("settings.bankEmails.draw.learnMore")}
                    </Ink>
                </View>
                <View style={{ flex: 1, gap: 10 }}>{children}</View>
            </View>
        </DrawnPage>
    );
}

export function DrawnAddAddress() {
    const t = useTranslation();
    const page = usePage();
    return (
        <ForwardingTab label={t("settings.bankEmails.gmail.add.picture")}>
            <Choice on>{t("settings.bankEmails.draw.disable")}</Choice>
            <Choice>{t("settings.bankEmails.draw.copyTo")}</Choice>
            <Ring style={{ alignSelf: "flex-start" }}>
                <View
                    style={{
                        backgroundColor: page.side,
                        borderColor: page.line,
                        borderRadius: 3,
                        borderWidth: 1,
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                    }}
                >
                    <Ink>{t("settings.bankEmails.draw.addAddress")}</Ink>
                </View>
            </Ring>
        </ForwardingTab>
    );
}

export function DrawnVerify({ address, code }: { address: string; code: string }) {
    const t = useTranslation();
    const page = usePage();
    return (
        <ForwardingTab label={t("settings.bankEmails.gmail.code.picture")}>
            <Ink bold lines={2}>
                {address}
            </Ink>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                <Box style={{ flex: 1 }}>
                    <Ink>{code}</Ink>
                </Box>
                <Ring>
                    <View
                        style={{
                            backgroundColor: page.side,
                            borderColor: page.line,
                            borderRadius: 3,
                            borderWidth: 1,
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                        }}
                    >
                        <Ink>{t("settings.bankEmails.draw.verify")}</Ink>
                    </View>
                </Ring>
            </View>
        </ForwardingTab>
    );
}

function SearchBar({ children }: { children: string }) {
    const page = usePage();
    return (
        <View
            style={{
                alignItems: "center",
                backgroundColor: page.bar,
                borderBottomWidth: 1,
                borderColor: page.line,
                flexDirection: "row",
                gap: 10,
                height: 40,
                paddingHorizontal: 13,
            }}
        >
            <Glyph icon={Search01Icon} />
            <Ink color={page.muted} style={{ flex: 1 }}>
                {children}
            </Ink>
            <Glyph icon={FilterHorizontalIcon} />
        </View>
    );
}

function FieldRow({ label, value }: { label: string; value?: string }) {
    const page = usePage();
    const named = value !== undefined;
    return (
        <View style={{ alignItems: "center", flexDirection: "row", gap: 10, padding: 5 }}>
            <Ink bold={named} color={named ? undefined : page.muted} style={{ width: 94 }}>
                {label}
            </Ink>
            <View style={{ borderBottomWidth: 1, borderColor: named ? page.blue : page.line, flex: 1, minHeight: 18 }}>
                {named ? <Ink>{value}</Ink> : null}
            </View>
        </View>
    );
}

export function DrawnSearchOptions({ senders }: { senders: string }) {
    const t = useTranslation();
    return (
        <DrawnPage label={t("settings.bankEmails.gmail.filter.picture")}>
            <SearchBar>{t("settings.bankEmails.draw.searchMail")}</SearchBar>
            <View style={{ padding: 10 }}>
                <Ring style={{ marginBottom: 4 }}>
                    <FieldRow label={t("settings.bankEmails.draw.from")} value={senders} />
                </Ring>
                <View style={{ gap: 2, paddingHorizontal: 4 }}>
                    <FieldRow label={t("settings.bankEmails.draw.to")} />
                    <FieldRow label={t("settings.bankEmails.draw.subject")} />
                    <FieldRow label={t("settings.bankEmails.draw.words")} />
                </View>
                <View
                    style={{
                        alignItems: "center",
                        flexDirection: "row",
                        gap: 18,
                        justifyContent: "flex-end",
                        paddingTop: 10,
                    }}
                >
                    <Ink bold>{t("settings.bankEmails.draw.createFilter")}</Ink>
                    <Filled radius={22}>{t("settings.bankEmails.draw.search")}</Filled>
                </View>
            </View>
        </DrawnPage>
    );
}

function CheckRow({ children, on = false }: { children: ReactNode; on?: boolean }) {
    const page = usePage();
    return (
        <View style={{ alignItems: "center", flexDirection: "row", gap: 8, padding: 5 }}>
            <View
                style={{
                    alignItems: "center",
                    borderColor: on ? page.ink : page.muted,
                    borderRadius: 2,
                    borderWidth: 1.2,
                    height: 13,
                    justifyContent: "center",
                    width: 13,
                }}
            >
                {on ? <Glyph color={page.ink} icon={Tick02Icon} size={11} /> : null}
            </View>
            {children}
        </View>
    );
}

export function DrawnForwardTo({ address, senders }: { address: string; senders: string }) {
    const t = useTranslation();
    const page = usePage();
    return (
        <DrawnPage label={t("settings.bankEmails.gmail.forward.picture")}>
            <SearchBar>{`from:(${senders})`}</SearchBar>
            <View style={{ padding: 10 }}>
                <View style={{ paddingHorizontal: 4 }}>
                    <CheckRow>
                        <Ink color={page.muted}>{t("settings.bankEmails.draw.star")}</Ink>
                    </CheckRow>
                    <CheckRow>
                        <Ink color={page.muted}>{t("settings.bankEmails.draw.label")}</Ink>
                    </CheckRow>
                </View>
                <Ring>
                    <CheckRow on>
                        <Ink bold>{t("settings.bankEmails.draw.forwardTo")}</Ink>
                        <View
                            style={{
                                alignItems: "center",
                                borderBottomWidth: 1,
                                borderColor: page.line,
                                flex: 1,
                                flexDirection: "row",
                                gap: 4,
                            }}
                        >
                            <Ink bold style={{ flex: 1 }}>
                                {address}
                            </Ink>
                            <Glyph color={page.ink} icon={ArrowDown01Icon} size={14} />
                        </View>
                    </CheckRow>
                </Ring>
                <View style={{ paddingHorizontal: 4 }}>
                    <CheckRow>
                        <Ink color={page.muted}>{t("settings.bankEmails.draw.delete")}</Ink>
                    </CheckRow>
                    <CheckRow>
                        <Ink color={page.muted}>{t("settings.bankEmails.draw.notSpam")}</Ink>
                    </CheckRow>
                </View>
                <View style={{ alignItems: "flex-end", paddingTop: 6 }}>
                    <Filled radius={22}>{t("settings.bankEmails.draw.createFilter")}</Filled>
                </View>
            </View>
        </DrawnPage>
    );
}
