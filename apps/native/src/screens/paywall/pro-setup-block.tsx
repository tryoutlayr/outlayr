import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import BankIcon from "@hugeicons-pro/core-stroke-rounded/BankIcon";
import FlashIcon from "@hugeicons-pro/core-stroke-rounded/FlashIcon";
import RefreshIcon from "@hugeicons-pro/core-stroke-rounded/RefreshIcon";
import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import UserMultipleIcon from "@hugeicons-pro/core-stroke-rounded/UserMultipleIcon";
import Wallet01Icon from "@hugeicons-pro/core-stroke-rounded/Wallet01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Pressable, View } from "react-native";

import { Text } from "@/components/text";
import { useNow } from "@/data/use-now";
import type { ProSetupRow, ProSetupStep } from "@/domain/pro-setup";
import { inSetupWindow } from "@/domain/pro-setup";
import { useTranslation } from "@/i18n/context";

import { PAYWALL } from "./paywall-palette";
import type { PaywallFlow } from "./use-paywall-flow";
import { PRO_SETUP_TITLE, setupValueOf, useProSetupStepPress, useProSetupSteps } from "./use-pro-setup-steps";

const MONO_LABEL = "font-mono text-[10.5px] tracking-[1.3px] uppercase";

const STEP_ICON = {
    accounts: Wallet01Icon,
    autolog: FlashIcon,
    bank: BankIcon,
    profiles: UserMultipleIcon,
    sync: RefreshIcon,
} as const satisfies Record<ProSetupStep, typeof BankIcon>;

const ROW = {
    alignItems: "center",
    borderBottomWidth: 1,
    borderColor: PAYWALL.line,
    flexDirection: "row",
    gap: 12,
    paddingVertical: 12,
} as const;

function SetupRow({ onPress, row }: { onPress: (() => void) | null; row: ProSetupRow }) {
    const t = useTranslation();
    const title = t(PRO_SETUP_TITLE[row.step]);
    const value = setupValueOf(row, t);
    const body = (
        <>
            <HugeiconsIcon
                color={row.done ? PAYWALL.muted : PAYWALL.ink}
                icon={STEP_ICON[row.step]}
                size={20}
                strokeWidth={1.8}
            />
            <Text className="text-[15px] leading-[20px]" style={{ color: PAYWALL.ink, flex: 1 }}>
                {title}
            </Text>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 4 }}>
                <Text className={MONO_LABEL} style={{ color: row.done ? PAYWALL.good : PAYWALL.muted }}>
                    {value}
                </Text>
                {row.done ? (
                    <HugeiconsIcon color={PAYWALL.good} icon={Tick02Icon} size={13} strokeWidth={2.6} />
                ) : (
                    <HugeiconsIcon color={PAYWALL.muted} icon={ArrowRight01Icon} size={13} strokeWidth={2.4} />
                )}
            </View>
        </>
    );
    if (onPress === null) {
        return (
            <View accessible accessibilityLabel={`${title}. ${value}`} style={ROW}>
                {body}
            </View>
        );
    }
    return (
        <Pressable accessibilityLabel={`${title}. ${value}`} accessibilityRole="button" onPress={onPress} style={ROW}>
            {body}
        </Pressable>
    );
}

/** Month one only: the open steps between the charge table and what Pro includes. */
export function ProSetupBlock({ flow }: { flow: PaywallFlow }) {
    const t = useTranslation();
    const now = useNow();
    const steps = useProSetupSteps(flow.banking);
    const press = useProSetupStepPress("status");
    const done = steps.filter((row) => row.done).length;
    if (!flow.isMirrored || !inSetupWindow(flow.since, now) || done === steps.length) {
        return null;
    }
    return (
        <View style={{ marginTop: 26 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text className={MONO_LABEL} style={{ color: PAYWALL.ink }}>
                    {t("onboarding.autoLog.setUp")}
                </Text>
                <Text className={MONO_LABEL} style={{ color: PAYWALL.faint }}>
                    {t("pro.setup.count", { done, total: steps.length })}
                </Text>
            </View>
            <View style={{ backgroundColor: PAYWALL.ink, height: 1, marginTop: 8 }} />
            <View>
                {steps.map((row) => (
                    <SetupRow key={row.step} onPress={row.done ? null : () => press(row.step)} row={row} />
                ))}
            </View>
        </View>
    );
}
