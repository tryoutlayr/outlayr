import ArrowDown01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDown01Icon";
import FilterHorizontalIcon from "@hugeicons-pro/core-stroke-rounded/FilterHorizontalIcon";
import Search01Icon from "@hugeicons-pro/core-stroke-rounded/Search01Icon";
import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import type { ReactNode } from "react";
import { View } from "react-native";

import { useTranslation } from "@/i18n/context";

import { Box, DrawnPage, Filled, Glyph, GMAIL, Ink, Marked } from "./drawn-parts";

const WHITE = "#ffffff";
const PILL = 999;

export function DrawnQuickSettings() {
    const t = useTranslation();
    return (
        <DrawnPage label={t("settings.bankEmails.gmail.find.picture")} service="gmail">
            <Ink bold>{t("settings.bankEmails.draw.quick")}</Ink>
            <Marked
                color={GMAIL.tint}
                style={{ alignItems: "center", borderRadius: PILL, marginHorizontal: 0, paddingVertical: 8 }}
            >
                <Ink bold color={GMAIL.tintInk}>
                    {t("settings.bankEmails.draw.seeAll")}
                </Ink>
            </Marked>
            <View style={{ backgroundColor: GMAIL.line, height: 1 }} />
            <Ink>{`${t("settings.bankEmails.draw.density")} · ${t("settings.bankEmails.draw.default")}`}</Ink>
        </DrawnPage>
    );
}

function Choice({ children, on = false }: { children: string; on?: boolean }) {
    return (
        <View style={{ alignItems: "center", flexDirection: "row", gap: 9 }}>
            <View
                style={{
                    alignItems: "center",
                    borderColor: on ? GMAIL.blue : GMAIL.muted,
                    borderRadius: 7,
                    borderWidth: 1.2,
                    height: 14,
                    justifyContent: "center",
                    width: 14,
                }}
            >
                {on ? <View style={{ backgroundColor: GMAIL.blue, borderRadius: 4, height: 7, width: 7 }} /> : null}
            </View>
            <Ink lines={2}>{children}</Ink>
        </View>
    );
}

function ForwardingTab({ children, label }: { children: ReactNode; label: string }) {
    const t = useTranslation();
    return (
        <DrawnPage label={label} service="gmail">
            <View style={{ alignSelf: "flex-start", borderBottomWidth: 3, borderColor: GMAIL.blue, paddingBottom: 6 }}>
                <Ink bold color={GMAIL.blue}>
                    {t("settings.bankEmails.draw.forwardingTab")}
                </Ink>
            </View>
            {children}
        </DrawnPage>
    );
}

export function DrawnAddAddress() {
    const t = useTranslation();
    return (
        <ForwardingTab label={t("settings.bankEmails.gmail.add.picture")}>
            <Choice on>{t("settings.bankEmails.draw.disable")}</Choice>
            <Choice>{t("settings.bankEmails.draw.copyTo")}</Choice>
            <View style={{ alignItems: "flex-start" }}>
                <Filled color={GMAIL.blue} radius={PILL}>
                    <Ink color={WHITE} lines={2}>
                        {t("settings.bankEmails.draw.addAddress")}
                    </Ink>
                </Filled>
            </View>
        </ForwardingTab>
    );
}

export function DrawnVerify({ address, code }: { address: string; code: string }) {
    const t = useTranslation();
    return (
        <ForwardingTab label={t("settings.bankEmails.gmail.code.picture")}>
            <Ink bold lines={2}>
                {address}
            </Ink>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                <Box>
                    <Ink>{code}</Ink>
                </Box>
                <Filled color={GMAIL.blue} radius={PILL}>
                    <Ink color={WHITE}>{t("settings.bankEmails.draw.verify")}</Ink>
                </Filled>
            </View>
        </ForwardingTab>
    );
}

function SearchBar({ children }: { children: string }) {
    return (
        <View
            style={{
                alignItems: "center",
                backgroundColor: GMAIL.tint,
                borderRadius: PILL,
                flexDirection: "row",
                gap: 9,
                minHeight: 32,
                paddingHorizontal: 12,
            }}
        >
            <Glyph icon={Search01Icon} size={16} />
            <Ink color={GMAIL.muted} style={{ flex: 1 }}>
                {children}
            </Ink>
            <Glyph icon={FilterHorizontalIcon} size={16} />
        </View>
    );
}

function FieldRow({ label, value }: { label: string; value?: string }) {
    const filled = value !== undefined;
    return (
        <View
            style={{
                borderBottomWidth: 1,
                borderColor: filled ? GMAIL.blue : GMAIL.line,
                flexDirection: "row",
                gap: 10,
                paddingBottom: 6,
                paddingTop: 5,
            }}
        >
            <Ink bold={filled} color={filled ? GMAIL.tintInk : GMAIL.muted}>
                {label}
            </Ink>
            {filled ? (
                <Ink bold color={GMAIL.tintInk} style={{ flex: 1 }}>
                    {value}
                </Ink>
            ) : null}
        </View>
    );
}

export function DrawnSearchOptions({ senders }: { senders: string }) {
    const t = useTranslation();
    return (
        <DrawnPage label={t("settings.bankEmails.gmail.filter.picture")} service="gmail">
            <SearchBar>{t("settings.bankEmails.draw.searchMail")}</SearchBar>
            <View>
                <Marked color={GMAIL.tint}>
                    <FieldRow label={t("settings.bankEmails.draw.from")} value={senders} />
                </Marked>
                <FieldRow label={t("settings.bankEmails.draw.to")} />
                <FieldRow label={t("settings.bankEmails.draw.subject")} />
                <FieldRow label={t("settings.bankEmails.draw.words")} />
            </View>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 16, justifyContent: "flex-end" }}>
                <Ink bold color={GMAIL.tintInk}>
                    {t("settings.bankEmails.draw.createFilter")}
                </Ink>
                <Filled color={GMAIL.blue} radius={PILL}>
                    <Ink color={WHITE}>{t("settings.bankEmails.draw.search")}</Ink>
                </Filled>
            </View>
        </DrawnPage>
    );
}

function Check({ children, on = false }: { children: string; on?: boolean }) {
    return (
        <View style={{ alignItems: "center", flexDirection: "row", gap: 9 }}>
            <View
                style={{
                    alignItems: "center",
                    backgroundColor: on ? GMAIL.blue : undefined,
                    borderColor: on ? GMAIL.blue : GMAIL.muted,
                    borderRadius: 2,
                    borderWidth: 1.2,
                    height: 14,
                    justifyContent: "center",
                    width: 14,
                }}
            >
                {on ? <Glyph color={WHITE} icon={Tick02Icon} size={11} /> : null}
            </View>
            <Ink bold={on} color={on ? GMAIL.tintInk : undefined}>
                {children}
            </Ink>
        </View>
    );
}

export function DrawnForwardTo({ address, senders }: { address: string; senders: string }) {
    const t = useTranslation();
    return (
        <DrawnPage label={t("settings.bankEmails.gmail.forward.picture")} service="gmail">
            <SearchBar>{`from:(${senders})`}</SearchBar>
            <Check>{t("settings.bankEmails.draw.star")}</Check>
            <Check>{t("settings.bankEmails.draw.label")}</Check>
            <Marked color={GMAIL.tint} style={{ gap: 4, paddingVertical: 7 }}>
                <Check on>{t("settings.bankEmails.draw.forwardTo")}</Check>
                <View style={{ alignItems: "center", flexDirection: "row", gap: 4, paddingLeft: 23 }}>
                    <Ink bold color={GMAIL.tintInk}>
                        {address}
                    </Ink>
                    <Glyph color={GMAIL.tintInk} icon={ArrowDown01Icon} size={14} />
                </View>
            </Marked>
            <Check>{t("settings.bankEmails.draw.delete")}</Check>
            <Check>{t("settings.bankEmails.draw.notSpam")}</Check>
            <View style={{ alignItems: "flex-end" }}>
                <Filled color={GMAIL.blue} radius={PILL}>
                    <Ink color={WHITE}>{t("settings.bankEmails.draw.createFilter")}</Ink>
                </Filled>
            </View>
        </DrawnPage>
    );
}
