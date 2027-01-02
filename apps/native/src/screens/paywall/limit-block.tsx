import Mic01Icon from "@hugeicons-pro/core-stroke-rounded/Mic01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import type { ViewStyle } from "react-native";

import { AccountTile } from "@/components/account-tile";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useOverviewOf } from "@/data/accounts";
import type { Account } from "@/data/accounts-core";
import { useMeta } from "@/data/app-meta";
import { useNow } from "@/data/use-now";
import { formatSignedAmount } from "@/domain/account-display";
import { formatSentenceDate } from "@/domain/dates";
import { maskedAmount } from "@/domain/money";
import type { LimitOffer } from "@/domain/paywall-limit";
import type { PaywallTrigger } from "@/domain/paywall-trigger";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import { currencyName } from "@/i18n/currency-name";

import { PAYWALL } from "./paywall-palette";
import { useLimitBack } from "./use-limit-back";

const ACCOUNT_HEADING = {
    another: "pro.limit.accounts.another",
    fifth: "pro.limit.accounts.fifth",
    person: "pro.limit.accounts.person",
} as const satisfies Record<"another" | "fifth" | "person", TranslationKey>;

const CURRENCY_HEADING = {
    another: "pro.limit.currencies.another",
    third: "pro.limit.currencies.third",
} as const satisfies Record<"another" | "third", TranslationKey>;

const ROW: ViewStyle = {
    alignItems: "center",
    borderBottomColor: PAYWALL.line,
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: 12,
    minHeight: 46,
    paddingVertical: 10,
};

export function limitHeadingKey(limit: LimitOffer): TranslationKey {
    if (limit.kind === "accounts") {
        return ACCOUNT_HEADING[limit.heading];
    }
    if (limit.kind === "currencies") {
        return CURRENCY_HEADING[limit.heading];
    }
    return "pro.limit.captures.title";
}

export function limitLineKey(limit: LimitOffer): TranslationKey {
    if (limit.kind === "accounts") {
        return "pro.limit.accounts.line";
    }
    if (limit.kind === "currencies") {
        return "pro.limit.currencies.line";
    }
    return "pro.limit.captures.line";
}

function AccountLimitRow({ account }: { account: Account }) {
    const largeText = useAccessibilityTextSize();
    return (
        <View accessible accessibilityLabel={`${account.name}, ${account.currency}`} style={ROW}>
            <AccountTile account={account} light size={26} />
            <Text
                className="text-[15px] leading-[20px]"
                numberOfLines={largeText ? undefined : 1}
                style={{ color: PAYWALL.ink, flex: 1 }}
            >
                {account.name}
            </Text>
            <Text className="text-[13px] leading-[18px]" style={{ color: PAYWALL.muted }}>
                {account.currency}
            </Text>
        </View>
    );
}

function MoreRow({ count }: { count: number }) {
    const t = useTranslation();
    const text = t("pro.limit.more", { count });
    return (
        <View accessible accessibilityLabel={text} style={ROW}>
            <Text className="text-[14px] leading-[19px]" style={{ color: PAYWALL.muted }}>
                {text}
            </Text>
        </View>
    );
}

function CurrencyLimitRow({ accounts, code }: { accounts: readonly Account[]; code: string }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const db = useDatabase();
    const hidden = useMeta(db, "hideAmounts");
    const { overview } = useOverviewOf(db, accounts, code, useNow());
    const name = currencyName(code, language);
    const firstName = accounts[0]?.name ?? "";
    const extra = accounts.length - 1;
    const names = extra > 0 ? `${firstName} ${t("pro.limit.more", { count: extra })}` : firstName;
    let amount: string | null = null;
    if (overview !== null && overview.exact) {
        amount = hidden ? maskedAmount(code) : formatSignedAmount(overview.total, code, true, language);
    }
    const label = amount === null ? `${name}, ${names}` : `${name}, ${names}, ${amount}`;
    return (
        <View accessible accessibilityLabel={label} style={{ ...ROW, alignItems: "flex-start" }}>
            <View style={{ flex: 1, gap: 2 }}>
                <Text className="font-sans-bold text-[15px] leading-[20px]" style={{ color: PAYWALL.ink }}>
                    {name}
                </Text>
                <Text className="text-[14px] leading-[19px]" style={{ color: PAYWALL.muted }}>
                    {names}
                </Text>
            </View>
            {amount === null ? null : (
                <Text
                    className="text-[15px] leading-[20px] tabular-nums"
                    style={{ color: PAYWALL.ink, flexShrink: 1, textAlign: "right" }}
                >
                    {amount}
                </Text>
            )}
        </View>
    );
}

function CaptureLimitRow({ count, reset }: { count: number; reset: Date | null }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const title = t("pro.limit.captures.shared");
    const detail =
        reset === null
            ? t("pro.limit.captures.pool")
            : t("pro.limit.captures.resets", { count, date: formatSentenceDate(reset, language) });
    return (
        <View accessible accessibilityLabel={`${title}. ${detail}`} style={{ ...ROW, alignItems: "flex-start" }}>
            <View style={{ marginTop: 1 }}>
                <HugeiconsIcon color={PAYWALL.ink} icon={Mic01Icon} size={20} strokeWidth={1.9} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
                <Text className="font-sans-bold text-[15px] leading-[20px]" style={{ color: PAYWALL.ink }}>
                    {title}
                </Text>
                <Text className="text-[14px] leading-[19px]" style={{ color: PAYWALL.ink }}>
                    {detail}
                </Text>
            </View>
        </View>
    );
}

export function LimitBlock({
    lead,
    limit,
    trigger,
}: {
    lead: string | null;
    limit: LimitOffer;
    trigger: typeof PaywallTrigger.Type;
}) {
    const t = useTranslation();
    const back = useLimitBack(limit.kind, trigger);
    let label: string;
    let usage: string;
    let free: string;
    let rows: ReactNode;
    if (limit.kind === "accounts") {
        label = t("pro.also.accounts");
        usage = limit.over
            ? t("pro.limit.over", { limit: limit.limit })
            : t("pro.limit.usage", { limit: limit.limit, used: limit.used });
        if (limit.over) {
            free = t("pro.limit.over.free");
        } else if (limit.mixed) {
            free = t("pro.limit.accounts.freeMixed");
        } else {
            free = t("pro.limit.accounts.free", { count: limit.used });
        }
        rows = (
            <>
                {limit.rows.map((account) => (
                    <AccountLimitRow account={account} key={account.id} />
                ))}
                {limit.more > 0 ? <MoreRow count={limit.more} /> : null}
            </>
        );
    } else if (limit.kind === "currencies") {
        label = t("pro.limit.currencies.label");
        usage = limit.over
            ? t("pro.limit.over", { limit: limit.limit })
            : t("pro.limit.usage", { limit: limit.limit, used: limit.used });
        free = limit.over ? t("pro.limit.over.free") : t("pro.limit.currencies.free", { count: limit.used });
        rows = (
            <>
                {limit.rows.map((row) => (
                    <CurrencyLimitRow accounts={row.accounts} code={row.code} key={row.code} />
                ))}
                {limit.more > 0 ? <MoreRow count={limit.more} /> : null}
            </>
        );
    } else {
        label = t("pro.limit.captures.label");
        usage = t("pro.limit.usage", { limit: limit.limit, used: limit.limit });
        free = t("pro.limit.captures.free");
        rows = <CaptureLimitRow count={limit.limit} reset={limit.reset} />;
    }
    return (
        <View style={{ gap: 16 }}>
            {lead === null ? null : (
                <Text className="text-[17px] leading-[23px]" style={{ color: PAYWALL.ink }}>
                    {lead}
                </Text>
            )}
            <View>
                <View
                    accessible
                    accessibilityLabel={`${label}, ${usage}`}
                    style={{
                        ...ROW,
                        alignItems: "flex-start",
                        flexWrap: "wrap",
                        minHeight: 0,
                        paddingTop: 0,
                        rowGap: 0,
                    }}
                >
                    <Text
                        className="font-sans-bold text-[15px] leading-[20px]"
                        style={{ color: PAYWALL.ink, flexGrow: 1, flexShrink: 1 }}
                    >
                        {label}
                    </Text>
                    <Text
                        className="font-sans-bold text-[15px] leading-[20px]"
                        style={{ color: PAYWALL.ink, flexShrink: 1, textAlign: "right" }}
                    >
                        {usage}
                    </Text>
                </View>
                {rows}
            </View>
            <View style={{ gap: 4 }}>
                <Text className="text-[15px] leading-[21px]" style={{ color: PAYWALL.ink }}>
                    {free}
                </Text>
                <Pressable
                    accessibilityRole="button"
                    onPress={back.onPress}
                    style={{ alignSelf: "flex-start", justifyContent: "center", minHeight: 44 }}
                    testID="paywall-limit-back"
                >
                    <Text className="font-sans-bold text-[15px] leading-[21px]" style={{ color: PAYWALL.red }}>
                        {t(back.label)}
                    </Text>
                </Pressable>
            </View>
        </View>
    );
}
