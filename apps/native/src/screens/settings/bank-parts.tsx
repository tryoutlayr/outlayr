import BankIcon from "@hugeicons-pro/core-stroke-rounded/BankIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { resolveInstitutionDomain } from "@outlayr/money/institution-map";
import { merchantKey } from "@outlayr/money/merchant-key";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import { useIsFocused, useNavigation } from "expo-router";
import { useRef, useState } from "react";
import type { ComponentProps } from "react";
import { Platform, Pressable, View } from "react-native";

import { CategoryIconTile } from "@/components/category-icon-tile";
import { PickerRow } from "@/components/list/list-row";
import { SettingsAction } from "@/components/settings/settings-action";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useBankAccounts } from "@/data/accounts";
import type { Database } from "@/db/client";
import { formatSentenceDate } from "@/domain/dates";
import { repairFailure } from "@/domain/linked-banks";
import type { BankInstitution, LinkedBankAccount } from "@/domain/linked-banks";
import { useMerchantMark } from "@/hooks/use-merchant-mark";
import { useOpenPaywall } from "@/hooks/use-pro-gate";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { useWhen } from "@/lib/lifecycle";
import { notifyFailure } from "@/lib/notify";
import { useHaptics } from "@/lib/use-haptics";
import { usePageRouter } from "@/navigation/page-router";
import { SILENT } from "@/state/atom-command";
import { linkBankCommand, setFilesIntoCommand } from "@/state/banking-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

const NO_ACCOUNT = "";
const ANDROID = Platform.OS === "android";

interface BankButtonProps {
    disabled?: boolean;
    label: string;
    onPress: () => void;
}

/** Why an account stopped, or null while it works. */
export function bankStatusLine(t: TranslateFn, account: LinkedBankAccount, language: Language): string | null {
    if (account.status === "disconnected") {
        return t("settings.banks.ended");
    }
    if (account.status !== "relink") {
        return null;
    }
    return account.pulledAt === null
        ? t("settings.banks.expired")
        : `${t("settings.banks.expired")}, ${t("settings.banks.pausedSince", {
              date: formatSentenceDate(new Date(account.pulledAt), language),
          })}`;
}

export function BankGlyph({ size = 28 }: { size?: number }) {
    const colors = useColors();
    return (
        <View className="items-center justify-center" style={{ height: size, width: size }}>
            <HugeiconsIcon color={colors.muted} icon={BankIcon} size={Math.round(size * 0.7)} />
        </View>
    );
}

export function BankMark({ institution, size = 28 }: { institution: string; size?: number }) {
    const domain = resolveInstitutionDomain(merchantKey(institution));
    const colors = useColors();
    const uri = useMerchantMark(null, domain);
    if (uri === null) {
        return <BankGlyph size={size} />;
    }
    return (
        <CategoryIconTile
            color={colors.muted}
            icon={null}
            imageUri={uri}
            radius={Math.round(size / 4)}
            size={size}
            type="solid"
        />
    );
}

export function kindLabel(t: TranslateFn, kind: LinkedBankAccount["kind"]): string {
    return t(`settings.banks.kind.${kind}`);
}

/** The one full button of a bank's page or sheet. */
export function BankButton({ disabled = false, label, onPress }: BankButtonProps) {
    return <SettingsAction busy={false} busyLabel="" disabled={disabled} label={label} onPress={onPress} />;
}

/** A row of a `SettingsCard` that does something instead of opening something. */
export function CardAction({ label, onPress }: { label: string; onPress: () => void }) {
    return (
        <Pressable
            accessibilityRole="button"
            className={cn(
                "min-h-12 justify-center border-t py-2 active:opacity-60",
                ANDROID ? "border-m3-outline-variant" : "border-separator"
            )}
            onPress={onPress}
        >
            <Text className={cn("text-subtitle font-sans-semibold", ANDROID ? "text-m3-primary" : "text-tint")}>
                {label}
            </Text>
        </Pressable>
    );
}

/** Which ledger account the server files this bank's entries into. */
export function BankFilesIntoRow({
    account,
    db,
    detail,
    icon,
    leading,
    title,
}: Pick<ComponentProps<typeof PickerRow>, "detail" | "icon" | "leading"> & {
    account: LinkedBankAccount;
    db: Database;
    title?: string;
}) {
    const t = useTranslation();
    const haptics = useHaptics();
    const accounts = useBankAccounts(db);
    const setFilesInto = useAtomAction(
        setFilesIntoCommand,
        {
            onFailure: (cause) => {
                haptics("error");
                console.warn("[outlayr] bank filing failed", Cause.squash(cause));
            },
            onSuccess: (saved) => {
                if (!saved) {
                    haptics("error");
                }
            },
        },
        SILENT
    );
    const current = accounts.find((candidate) => candidate.id === account.filesInto);
    const options = [
        ...accounts.map((candidate) => ({ label: candidate.name, value: candidate.id })),
        { label: t("settings.banks.detail.filesIntoNone"), value: NO_ACCOUNT },
    ];

    return (
        <PickerRow
            attention={!current}
            detail={detail}
            icon={icon}
            leading={leading}
            onChange={(next) => setFilesInto({ accountId: next || null, id: account.id })}
            options={options}
            title={title ?? t("settings.banks.detail.filesInto")}
            value={current?.id ?? NO_ACCOUNT}
        />
    );
}

const LinkFailure = Schema.Literals(["canceled", "expired", "failed", "retired", "unrepaired"]);
export type LinkFailure = typeof LinkFailure.Type;
export const isLinkFailure = Schema.is(LinkFailure);

interface FailedLink {
    retry: (() => void) | null;
}

/** The failure sheet is a route of its own, so the link it offers to try again waits for it here. */
export const failedLink: FailedLink = { retry: null };

interface LinkAttempt {
    added: readonly LinkedBankAccount["id"][];
}

const NOTHING_ADDED: LinkAttempt = { added: [] };

interface BankLinkOptions {
    accounts: readonly LinkedBankAccount[];
    failedRoute: "/onboarding/bank-link-failed" | "/settings/integrations/banks/failed";
    /** Takes the new accounts instead of the result sheet. */
    onAdded?: (added: readonly LinkedBankAccount["id"][], institution: BankInstitution) => void;
    /** A sign in again worked, and there is nothing more to show. */
    onFinished?: () => void;
    /** The result sheet takes the place of the link sheet rather than covering it. */
    replaces?: boolean;
}

/**
 * Runs the bank's sign-in sheet, then opens the accounts the link added so each can be given a wallet account.
 * A sign-in again adds none, so it ends without a sheet. `failed` is a link that broke off with no outcome.
 */
export function useBankLink({ accounts, failedRoute, onAdded, onFinished, replaces = false }: BankLinkOptions) {
    const t = useTranslation();
    const router = usePageRouter();
    const navigation = useNavigation();
    const { language } = useLanguage();
    const haptics = useHaptics();
    const openPaywall = useOpenPaywall();
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(NOTHING_ADDED);
    const focused = useIsFocused();
    // State lands a render late, and a second tap can beat it.
    const running = useRef(false);
    // The command's handlers close over the render that started it.
    const linking = useRef<BankInstitution | null>(null);
    const repairing = useRef<LinkedBankAccount["id"] | null>(null);
    const fresh = accounts.filter((account) => attempt.added.includes(account.id));

    // The new accounts reach the overview query on its own clock, before or after the action returns. Under another
    // screen the result waits, or it would replace that one.
    useWhen(focused && (onAdded ? attempt.added.length : fresh.length) > 0, () => {
        const result = {
            params: { ids: attempt.added.join(",") },
            pathname: "/settings/integrations/banks/linked",
        } as const;
        setAttempt(NOTHING_ADDED);
        if (onAdded && linking.current) {
            onAdded(attempt.added, linking.current);
        } else if (replaces) {
            router.replace(result);
        } else {
            router.push(result);
        }
        return undefined;
    });

    const run = useAtomAction(
        linkBankCommand,
        {
            onFailure: (cause) => {
                console.warn("[outlayr] bank link failed", Cause.pretty(cause));
                haptics("error");
                // A toast would come up behind the sheet.
                if (navigation.isFocused()) {
                    setFailed(true);
                } else {
                    notifyFailure({ title: t("settings.banks.linkFailed") });
                }
            },
            onSettled: () => {
                running.current = false;
                setBusy(false);
            },
            onSuccess: (outcome) => {
                if (outcome.kind === "linked") {
                    const repairIssue = repairFailure(outcome, repairing.current);
                    if (repairIssue !== null) {
                        haptics("error");
                        showFailure(repairIssue);
                        return;
                    }
                    haptics("success");
                    // A sign-in again adds no accounts, so no result sheet would ever close the link screen.
                    if (outcome.added.length === 0) {
                        if (navigation.isFocused()) {
                            onFinished?.();
                        }
                        return;
                    }
                    setAttempt({ added: outcome.added });
                } else if (outcome.kind === "plan") {
                    openPaywall("banks");
                } else if (outcome.kind !== "unavailable") {
                    showFailure(outcome.kind);
                }
            },
        },
        SILENT
    );

    const start = (institution: BankInstitution, repair: LinkedBankAccount["id"] | null) => {
        if (running.current) {
            return;
        }
        running.current = true;
        linking.current = institution;
        repairing.current = repair;
        setFailed(false);
        setBusy(true);
        run({ institution: institution.id, language, repair });
    };

    const showFailure = (failure: LinkFailure) => {
        // The link can outlive the screen that asked for it.
        if (!navigation.isFocused()) {
            return;
        }
        failedLink.retry = () => {
            if (linking.current !== null) {
                start(linking.current, repairing.current);
            }
        };
        router.push({ params: { reason: failure }, pathname: failedRoute });
    };

    const link = (institution: BankInstitution, repair: LinkedBankAccount["id"] | null) => {
        if (busy || attempt.added.length > 0) {
            return;
        }
        start(institution, repair);
    };

    return { busy, failed, link };
}
