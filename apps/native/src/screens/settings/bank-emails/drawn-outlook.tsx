import Add01Icon from "@hugeicons-pro/core-stroke-rounded/Add01Icon";
import ArrowDown01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDown01Icon";
import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import Settings01Icon from "@hugeicons-pro/core-stroke-rounded/Settings01Icon";
import type { ReactNode } from "react";
import { View } from "react-native";

import { useTranslation } from "@/i18n/context";

import { Box, DrawnPage, Glyph, Ink, Ring, usePage } from "./drawn-parts";

function MenuItem({ children, on = false }: { children: string; on?: boolean }) {
    const page = usePage();
    return (
        <View style={{ backgroundColor: on ? page.picked : undefined, paddingHorizontal: 9, paddingVertical: 7 }}>
            <Ink bold={on} color={on ? page.blue : page.muted}>
                {children}
            </Ink>
        </View>
    );
}

export function DrawnRulesPage() {
    const t = useTranslation();
    const page = usePage();
    return (
        <DrawnPage label={t("settings.bankEmails.outlook.name.picture")}>
            <View
                style={{
                    alignItems: "center",
                    backgroundColor: page.fill,
                    flexDirection: "row",
                    height: 36,
                    justifyContent: "space-between",
                    paddingHorizontal: 14,
                }}
            >
                <Ink bold color="#ffffff">
                    Outlook
                </Ink>
                <Glyph color="#ffffff" icon={Settings01Icon} />
            </View>
            <View style={{ flexDirection: "row" }}>
                <View style={{ backgroundColor: page.side, flex: 23, paddingVertical: 8 }}>
                    <MenuItem>{t("settings.bankEmails.draw.account")}</MenuItem>
                    <MenuItem>{t("settings.bankEmails.draw.general")}</MenuItem>
                    <MenuItem on>{t("settings.bankEmails.draw.mail")}</MenuItem>
                    <MenuItem>{t("settings.bankEmails.draw.calendar")}</MenuItem>
                </View>
                <View style={{ flex: 28, paddingVertical: 8 }}>
                    <MenuItem>{t("settings.bankEmails.draw.attachments")}</MenuItem>
                    <MenuItem on>{t("settings.bankEmails.draw.rules")}</MenuItem>
                    <MenuItem>{t("settings.bankEmails.draw.sweep")}</MenuItem>
                    <MenuItem>{t("settings.bankEmails.draw.junk")}</MenuItem>
                </View>
                <View style={{ borderColor: page.line, borderLeftWidth: 1, flex: 45, gap: 12, padding: 12 }}>
                    <View style={{ alignItems: "center", flexDirection: "row" }}>
                        <Ink bold size={15} style={{ flex: 1 }}>
                            {t("settings.bankEmails.draw.rules")}
                        </Ink>
                        <Glyph icon={Cancel01Icon} size={14} />
                    </View>
                    <Ring style={{ alignSelf: "flex-start" }}>
                        <View
                            style={{
                                alignItems: "center",
                                backgroundColor: page.fill,
                                borderRadius: 3,
                                flexDirection: "row",
                                gap: 5,
                                paddingHorizontal: 9,
                                paddingVertical: 7,
                            }}
                        >
                            <Glyph color="#ffffff" icon={Add01Icon} size={13} />
                            <Ink bold color="#ffffff" lines={2}>
                                {t("settings.bankEmails.draw.addRule")}
                            </Ink>
                        </View>
                    </Ring>
                </View>
            </View>
        </DrawnPage>
    );
}

function Step({ children, index }: { children: ReactNode; index: number }) {
    const page = usePage();
    return (
        <View style={{ flexDirection: "row", gap: 10 }}>
            <View
                style={{
                    alignItems: "center",
                    backgroundColor: page.fill,
                    borderRadius: 9,
                    height: 18,
                    justifyContent: "center",
                    marginTop: 6,
                    width: 18,
                }}
            >
                <Ink color="#ffffff" size={11}>
                    {String(index)}
                </Ink>
            </View>
            <View style={{ flex: 1, gap: 8, justifyContent: "center", minHeight: 30 }}>{children}</View>
        </View>
    );
}

function Dropdown({ children }: { children: string }) {
    const page = usePage();
    return (
        <Box>
            <Ink style={{ flex: 1 }}>{children}</Ink>
            <Glyph color={page.ink} icon={ArrowDown01Icon} size={14} />
        </Box>
    );
}

export function DrawnSenderCondition({ ruleName, sender }: { ruleName: string; sender: string }) {
    const t = useTranslation();
    const page = usePage();
    return (
        <DrawnPage label={t("settings.bankEmails.outlook.senders.picture")}>
            <View style={{ gap: 8, padding: 14 }}>
                <View style={{ alignItems: "center", flexDirection: "row" }}>
                    <Ink bold size={15} style={{ flex: 1 }}>
                        {t("settings.bankEmails.draw.rules")}
                    </Ink>
                    <Glyph icon={Cancel01Icon} size={14} />
                </View>
                <Step index={1}>
                    <Box>
                        <Ink>{ruleName}</Ink>
                    </Box>
                </Step>
                <Step index={2}>
                    <Ink bold>{t("settings.bankEmails.draw.condition")}</Ink>
                    <Ring>
                        <Dropdown>{t("settings.bankEmails.draw.includes")}</Dropdown>
                    </Ring>
                    <Box>
                        <Ink color={page.muted}>{sender}</Ink>
                    </Box>
                </Step>
                <Step index={3}>
                    <Ink bold>{t("settings.bankEmails.draw.action")}</Ink>
                </Step>
            </View>
        </DrawnPage>
    );
}

export function DrawnRedirect({ sender }: { sender: string }) {
    const t = useTranslation();
    const page = usePage();
    return (
        <DrawnPage label={t("settings.bankEmails.outlook.redirect.picture")}>
            <View style={{ gap: 8, padding: 14 }}>
                <Step index={2}>
                    <Dropdown>{t("settings.bankEmails.draw.includes")}</Dropdown>
                    <Box>
                        <Ink color={page.muted}>{sender}</Ink>
                    </Box>
                </Step>
                <Step index={3}>
                    <Ink bold>{t("settings.bankEmails.draw.action")}</Ink>
                    <View>
                        <Dropdown>{t("settings.bankEmails.draw.selectAction")}</Dropdown>
                        <View style={{ borderColor: page.line, borderTopWidth: 0, borderWidth: 1, padding: 6 }}>
                            <View style={{ gap: 7, padding: 6 }}>
                                <Ink bold color={page.blue}>
                                    {t("settings.bankEmails.draw.route")}
                                </Ink>
                                <Ink>{t("settings.bankEmails.draw.forward")}</Ink>
                                <Ink>{t("settings.bankEmails.draw.forwardAttachment")}</Ink>
                            </View>
                            <Ring>
                                <View style={{ backgroundColor: page.picked, padding: 5 }}>
                                    <Ink bold>{t("settings.bankEmails.draw.redirect")}</Ink>
                                </View>
                            </Ring>
                        </View>
                    </View>
                </Step>
            </View>
        </DrawnPage>
    );
}
