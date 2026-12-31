import Add01Icon from "@hugeicons-pro/core-stroke-rounded/Add01Icon";
import ArrowDown01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDown01Icon";
import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { View } from "react-native";

import { useTranslation } from "@/i18n/context";

import { Box, DrawnPage, Filled, Glyph, Ink, Marked, OUTLOOK } from "./drawn-parts";

const WHITE = "#ffffff";

export function DrawnRulesPage() {
    const t = useTranslation();
    const path = [t("settings.bankEmails.draw.settings"), t("settings.bankEmails.draw.mail")];
    return (
        <DrawnPage label={t("settings.bankEmails.outlook.name.picture")} service="outlook">
            <Ink bold lines={2}>
                {[...path, t("settings.bankEmails.draw.rules")].join(" › ")}
            </Ink>
            <View style={{ alignItems: "flex-start" }}>
                <Filled color={OUTLOOK.blue} radius={4}>
                    <Glyph color={WHITE} icon={Add01Icon} size={13} />
                    <Ink bold color={WHITE} lines={2}>
                        {t("settings.bankEmails.draw.addRule")}
                    </Ink>
                </Filled>
            </View>
        </DrawnPage>
    );
}

export function DrawnSenderCondition({ sender }: { sender: string }) {
    const t = useTranslation();
    return (
        <DrawnPage label={t("settings.bankEmails.outlook.senders.picture")} service="outlook">
            <Ink bold>{t("settings.bankEmails.draw.condition")}</Ink>
            <Marked
                color={OUTLOOK.tint}
                style={{
                    alignItems: "center",
                    flexDirection: "row",
                    gap: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                }}
            >
                <Ink bold color={OUTLOOK.tintInk} lines={2} style={{ flex: 1 }}>
                    {t("settings.bankEmails.draw.includes")}
                </Ink>
                <Glyph color={OUTLOOK.tintInk} icon={ArrowDown01Icon} size={14} />
            </Marked>
            <Box>
                <Ink>{sender}</Ink>
            </Box>
        </DrawnPage>
    );
}

export function DrawnRedirect() {
    const t = useTranslation();
    return (
        <DrawnPage label={t("settings.bankEmails.outlook.redirect.picture")} service="outlook">
            <Ink bold>{t("settings.bankEmails.draw.action")}</Ink>
            <View style={{ gap: 13, paddingHorizontal: 4, paddingVertical: 3 }}>
                <Ink color={OUTLOOK.muted}>{t("settings.bankEmails.draw.route")}</Ink>
                <Ink>{t("settings.bankEmails.draw.forward")}</Ink>
                <Ink>{t("settings.bankEmails.draw.forwardAttachment")}</Ink>
            </View>
            <Marked
                color={OUTLOOK.tint}
                style={{
                    alignItems: "center",
                    flexDirection: "row",
                    gap: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                }}
            >
                <Ink bold color={OUTLOOK.tintInk} style={{ flex: 1 }}>
                    {t("settings.bankEmails.draw.redirect")}
                </Ink>
                <Glyph color={OUTLOOK.tintInk} icon={Tick02Icon} size={15} />
            </Marked>
        </DrawnPage>
    );
}
