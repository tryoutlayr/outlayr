import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";

import { AccountTile } from "@/components/account-tile";
import { AmountEntrySheet } from "@/components/amount-entry-sheet";
import { InlineFailure } from "@/components/form/inline-failure";
import { SettingsSection } from "@/components/list/list-row";
import { RowShell } from "@/components/list/row-shell";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useAccounts, useBankAccounts } from "@/data/accounts";
import type { Account } from "@/data/accounts-core";
import { useGlobalCurrency } from "@/data/app-meta";
import { goesWithPendingDelete } from "@/data/card-fees-core";
import type { ReviewRow } from "@/data/review-queue";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import { useNow } from "@/data/use-now";
import { accountsFor, answerOf, askedCurrency, sidesOf } from "@/domain/bank-email-questions";
import type { BankEmailQuestion, QuestionPick } from "@/domain/bank-email-questions";
import { isUnnamed } from "@/domain/bank-email-review";
import type { BankEmailReviewItem, BankEmailSource } from "@/domain/bank-email-review";
import { parseAmountText } from "@/domain/calculator";
import { formatAmount, maskedAmount, minorUnitsFor } from "@/domain/money";
import { syncedWhen } from "@/domain/review-queue";
import { useBankEmailSources } from "@/hooks/use-bank-emails";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useWhen } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import { answerBankEmailQuestionCommand } from "@/state/bank-email-commands";
import { markReviewedCommand } from "@/state/review-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

import { inPersonal } from "./gate";
import { entryTitle } from "./mail-list";
import { BankNameMark, LoadingStep, Note, StepScreen } from "./parts";
import { ReviewToolbar } from "./review-toolbar";
import { useBankEmailReview } from "./use-review-items";

interface StepperProps {
    /** "2 of 4". */
    count: string;
    onDone: () => void;
    onSkip: () => void;
}

export const BankEmailReviewer = inPersonal(() => {
    const db = useDatabase();
    const t = useTranslation();
    const router = useRouter();
    const focused = useIsFocused();
    const { start } = useLocalSearchParams<{ start?: string }>();
    const { pendingId, requestDelete } = useDeferredDelete("row");
    const sources = useBankEmailSources();
    const items = useBankEmailReview(db);
    const [handled, setHandled] = useState<readonly string[]>([]);
    // The index is where to land when the item in view leaves from under us, saved in its editor for example.
    const [place, setPlace] = useState({ index: 0, key: start ?? "" });
    const [shown, setShown] = useState(false);

    const open = items.filter(
        (item) => !handled.includes(item.key) && (item.row === null || !goesWithPendingDelete(item.row, pendingId))
    );
    const found = open.findIndex((item) => item.key === place.key);
    const index = found === -1 ? Math.min(place.index, open.length - 1) : found;
    const item = open[index];

    useWhen(item !== undefined, () => {
        setShown(true);
    });
    useWhen(focused && shown && open.length === 0, () => {
        router.back();
    });

    if (item === undefined) {
        return <LoadingStep />;
    }
    const goTo = (next: BankEmailReviewItem<ReviewRow> | undefined, nextIndex: number) => {
        if (next === undefined) {
            router.back();
        } else {
            setPlace({ index: nextIndex, key: next.key });
        }
    };
    const done = () => {
        // The last one goes back to any that were skipped before it.
        goTo(open[index + 1] ?? open[index - 1], Math.min(index, open.length - 2));
        setHandled([...handled, item.key]);
    };
    const stepper: StepperProps = {
        count: t("settings.bankEmails.review.position", {
            count: handled.length + open.length,
            index: handled.length + index + 1,
        }),
        onDone: done,
        onSkip: () => goTo(open[index + 1], index + 1),
    };
    const { row } = item;
    return (
        <>
            {row === null ? null : (
                <ReviewToolbar
                    onDelete={() => {
                        requestDelete(row.id);
                        done();
                    }}
                    onEdit={() => router.push(`/transactions/${row.id}`)}
                />
            )}
            {item.kind === "entry" ? (
                <EntryStep key={item.key} row={item.row} source={item.source} stepper={stepper} />
            ) : (
                <QuestionStep
                    key={item.key}
                    question={item.question}
                    row={item.row}
                    source={sources.find((source) => source.id === item.question.id) ?? null}
                    stepper={stepper}
                />
            )}
        </>
    );
});

function useMoney() {
    const { language } = useLanguage();
    const hidden = useSetting("hideAmounts");
    return (amount: number, code: string) =>
        hidden ? maskedAmount(code) : formatAmount(Math.abs(amount), code, true, language);
}

function Heading({
    amount,
    bank,
    count,
    detail,
    title,
}: Record<"amount" | "bank" | "count" | "detail" | "title", string>) {
    return (
        <View className="gap-3 pt-4">
            <View className="flex-row items-center gap-3">
                <BankNameMark name={bank} size={28} />
                <View className="min-w-0 flex-1 gap-0.5">
                    <Text className="text-foreground text-body font-sans-bold" numberOfLines={1}>
                        {title}
                    </Text>
                    <Text className="text-muted text-footnote" numberOfLines={1}>
                        {detail}
                    </Text>
                </View>
                <Text className="text-foreground font-mono text-[13px]">{count}</Text>
            </View>
            <Text
                adjustsFontSizeToFit
                className="font-sans-bold text-foreground text-[28px] tracking-tight tabular-nums"
                numberOfLines={1}
            >
                {amount}
            </Text>
        </View>
    );
}

function Fact({
    detail,
    mono = false,
    onPress,
    prompt = false,
    title,
    value,
}: {
    detail?: string;
    mono?: boolean;
    onPress?: () => void;
    /** The value names something to add, not something known. */
    prompt?: boolean;
    title: string;
    value: string;
}) {
    const colors = useColors();
    const row = (
        <RowShell detail={detail} title={title}>
            <Text
                className={cn(
                    "max-w-[65%] shrink text-right",
                    mono ? "text-muted font-mono text-[14px]" : "text-body",
                    prompt ? "text-tint font-sans-semibold" : !mono && "text-foreground"
                )}
                numberOfLines={2}
                selectable={mono}
            >
                {value}
            </Text>
            {prompt && onPress !== undefined ? (
                <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
            ) : null}
        </RowShell>
    );
    return onPress === undefined ? (
        row
    ) : (
        <Pressable accessibilityRole="button" className="active:opacity-60" onPress={onPress}>
            {row}
        </Pressable>
    );
}

function Pick({
    leading,
    onPress,
    selected,
    title,
}: {
    leading?: ReactNode;
    onPress: () => void;
    selected: boolean;
    title: string;
}) {
    const colors = useColors();
    return (
        <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            className="active:opacity-60"
            onPress={onPress}
        >
            <RowShell leading={leading} title={title}>
                <HugeiconsIcon
                    color={selected ? colors.tint : colors.subtle}
                    icon={selected ? Tick02Icon : ArrowRight01Icon}
                    size={selected ? 20 : 16}
                    strokeWidth={2.2}
                />
            </RowShell>
        </Pressable>
    );
}

/** Stands without a source row, which only a connected phone has. */
function EmailOrigin({ bank, trust }: { bank: string; trust: BankEmailSource["trust"] | null }) {
    const t = useTranslation();
    const byHand = trust === "unverified";
    return (
        <SettingsSection title={t(byHand ? "settings.bankEmails.byHand" : "settings.bankEmails.review.fromEmail")}>
            <RowShell
                detail={byHand ? t("settings.bankEmails.review.senderUnverified") : undefined}
                leading={<BankNameMark name={bank} />}
                title={bank}
            />
        </SettingsSection>
    );
}

function useWhenText() {
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const now = useNow();
    return (at: number) => syncedWhen(at, now, use24Hour, language);
}

function EntryStep({ row, source, stepper }: { row: ReviewRow; source: BankEmailSource; stepper: StepperProps }) {
    const db = useDatabase();
    const t = useTranslation();
    const router = useRouter();
    const haptics = useHaptics();
    const money = useMoney();
    const whenText = useWhenText();
    const currency = useGlobalCurrency(db);
    const accounts = useAccounts(db);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    const confirm = useAtomAction(
        markReviewedCommand,
        {
            onFailure: () => {
                haptics("error");
                setFailed(true);
            },
            onSettled: () => setBusy(false),
            onSuccess: () => {
                haptics("success");
                stepper.onDone();
            },
        },
        SILENT
    );
    const edit = () => router.push(`/transactions/${row.id}`);
    return (
        <StepScreen
            action={{
                disabled: busy,
                label: t("settings.bankEmails.review.confirm"),
                onPress: () => {
                    setBusy(true);
                    setFailed(false);
                    confirm({ db, ids: [row.id] });
                },
            }}
            link={{ label: t("settings.bankEmails.review.skip"), onPress: stepper.onSkip }}
        >
            <Heading
                amount={`${row.income ? "+" : "−"}${money(row.amount, row.currency ?? currency)}`}
                bank={source.bank}
                count={stepper.count}
                detail={whenText(row.date.getTime())}
                title={entryTitle(t, row, source.card)}
            />
            <SettingsSection title={t(row.income ? "common.income" : "common.expense")}>
                {source.card && !row.income ? (
                    <Fact
                        detail={isUnnamed(row) ? t("transaction.field.notesPlaceholder") : undefined}
                        onPress={edit}
                        prompt={isUnnamed(row)}
                        title={t("settings.bankEmails.review.shop")}
                        value={isUnnamed(row) ? t("settings.bankEmails.review.addShop") : row.note}
                    />
                ) : null}
                <Fact
                    onPress={edit}
                    title={t("transaction.field.account")}
                    value={accounts.find((account) => account.id === row.accountId)?.name ?? t("log.review.unfiled")}
                />
                <Fact
                    onPress={edit}
                    title={t("transaction.field.category")}
                    value={row.categoryName ?? t("budgets.plan.uncategorized")}
                />
                <Fact
                    title={t("settings.bankEmails.review.payment")}
                    value={t(source.card ? "settings.bankEmails.review.card" : "settings.bankEmails.review.transfer")}
                />
                {source.reference === null ? null : (
                    <Fact mono title={t("settings.bankEmails.review.reference")} value={source.reference} />
                )}
            </SettingsSection>
            <EmailOrigin bank={source.bank} trust={source.trust} />
            <InlineFailure message={failed ? t("log.review.confirmFailed") : null} />
        </StepScreen>
    );
}

function paidTitle(incoming: boolean, bolivares: boolean) {
    if (incoming) {
        return "settings.bankEmails.review.someonePaidMe";
    }
    return bolivares ? "settings.bankEmails.review.paidSomeone" : "settings.bankEmails.review.yesPaidSomeone";
}

function questionTitle(incoming: boolean, bolivares: boolean) {
    if (incoming) {
        return "settings.bankEmails.moneyReceived";
    }
    return bolivares ? "settings.bankEmails.review.bolivaresSent" : "settings.bankEmails.bankTransfer";
}

function AccountPicks({
    accounts,
    onPick,
    selected,
}: {
    accounts: readonly Account[];
    onPick: (account: Account) => void;
    selected: string | null;
}) {
    return (
        <>
            {accounts.map((account) => (
                <Pick
                    key={account.id}
                    leading={<AccountTile account={account} radius={5} size={20} />}
                    onPress={() => onPick(account)}
                    selected={account.id === selected}
                    title={account.name}
                />
            ))}
        </>
    );
}

/** Never says what the missing amount might be: only the user's own bank knows it. */
function AskedAmount({
    amount,
    bank,
    code,
    left,
    of,
    onPress,
}: {
    amount: number;
    bank: string;
    code: string;
    left: boolean;
    /** The bank or account the amount belongs to. */
    of: string;
    onPress: () => void;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const typed = formatAmount(amount, code, true, language);
    return (
        <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)}>
            <SettingsSection
                title={t(
                    left ? "settings.bankEmails.review.howMuchLeft" : "settings.bankEmails.review.howMuchReached",
                    {
                        name: of,
                    }
                )}
            >
                <Fact
                    onPress={onPress}
                    prompt={amount === 0}
                    title={code}
                    value={amount === 0 ? t("settings.bankEmails.review.enterAmount") : typed}
                />
                <Note className="pt-2">
                    {amount === 0
                        ? t("settings.bankEmails.review.missing", { bank, currency: code })
                        : t("settings.bankEmails.review.entered", { amount: typed, name: of })}
                </Note>
            </SettingsSection>
        </Animated.View>
    );
}

interface QuestionStepProps {
    question: BankEmailQuestion;
    row: ReviewRow | null;
    source: BankEmailSource | null;
    stepper: StepperProps;
}

function QuestionStep({ question, row, source, stepper }: QuestionStepProps) {
    const db = useDatabase();
    const t = useTranslation();
    const haptics = useHaptics();
    const money = useMoney();
    const whenText = useWhenText();
    const accounts = useBankAccounts(db);
    const { incoming } = question;
    const sides = sidesOf(question);
    const accountOf = (id: string | null) => accounts.find((account) => account.id === id) ?? null;

    const [ownId, setOwnId] = useState(sides.own.accountId);
    const [picked, setPicked] = useState<QuestionPick | null>(null);
    const [typing, setTyping] = useState("");
    // Kept with its currency, so an amount never counts for an account in another one.
    const [confirmed, setConfirmed] = useState({ code: "", text: "" });
    const [failure, setFailure] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const amountSheet = useRef<BottomSheetModal>(null);

    // The money already reached this account, so only the user saying otherwise unpicks it.
    const landed = question.arrived ? accountOf(sides.other.accountId) : null;
    const pick = picked ?? (landed === null ? null : ({ kind: "move", other: landed } satisfies QuestionPick));
    const own = accountOf(ownId);
    const ownMissing = sides.own.amount === null;
    const asked = askedCurrency(question, { own, pick }) ?? (ownMissing ? (own?.currency ?? null) : null);
    const amountText = confirmed.code === asked ? confirmed.text : "";
    const draft = { amount: parseAmountText(amountText), own, pick };
    const answer = answerOf(question, draft);
    const otherId = pick?.kind === "move" ? pick.other.id : null;
    const known = ownMissing ? sides.other : sides.own;
    const bolivares = ownMissing && !incoming && sides.other.currency === "VES";

    const markReviewed = useAtomAction(markReviewedCommand, {}, SILENT);
    const fail = (message: string) => {
        haptics("error");
        setFailure(message);
    };
    const send = useAtomAction(
        answerBankEmailQuestionCommand,
        {
            onFailure: () => fail(t("settings.bankEmails.failed")),
            onSettled: () => setBusy(false),
            onSuccess: ({ kind }) => {
                if (kind !== "done") {
                    fail(t(`settings.bankEmails.review.refused.${kind}`));
                    return;
                }
                if (row !== null && pick?.kind === "notMove") {
                    markReviewed({ db, ids: [row.id] });
                }
                haptics("success");
                stepper.onDone();
            },
        },
        SILENT
    );
    const submit = () => {
        if (answer !== null) {
            setBusy(true);
            setFailure(null);
            send({ answer, id: question.id });
        }
    };
    const choose = (next: QuestionPick) => {
        setFailure(null);
        setPicked(next);
    };
    const chooseOwn = (account: Account) => {
        setFailure(null);
        setOwnId(account.id);
    };

    const paidRow = (
        <Pick
            onPress={() => choose({ kind: "notMove" })}
            selected={pick?.kind === "notMove"}
            title={t(paidTitle(incoming, bolivares))}
        />
    );
    const others = accountsFor(accounts, sides.other.currency, ownId);
    const otherRows = (
        <AccountPicks accounts={others} onPick={(other) => choose({ kind: "move", other })} selected={otherId} />
    );
    const when = whenText(question.date);
    return (
        <>
            <StepScreen
                action={{
                    busy: busy ? t("settings.bankEmails.review.saving") : null,
                    disabled: answer === null || busy,
                    label: t("settings.bankEmails.review.confirm"),
                    onPress: submit,
                }}
                link={{ label: t("settings.bankEmails.review.skip"), onPress: stepper.onSkip }}
            >
                <Heading
                    amount={known.amount === null || known.currency === null ? "" : money(known.amount, known.currency)}
                    bank={question.bank}
                    count={stepper.count}
                    detail={own === null ? when : `${own.name} · ${when}`}
                    title={row === null ? t(questionTitle(incoming, bolivares)) : entryTitle(t, row, false)}
                />
                {sides.own.accountId === null ? (
                    <SettingsSection title={t("settings.bankEmails.review.which", { bank: question.bank })}>
                        <AccountPicks
                            accounts={accountsFor(accounts, sides.own.currency, otherId)}
                            onPick={chooseOwn}
                            selected={ownId}
                        />
                    </SettingsSection>
                ) : null}
                {bolivares ? (
                    <SettingsSection title={t("settings.bankEmails.review.whoReceived")}>
                        {otherRows}
                        {paidRow}
                    </SettingsSection>
                ) : (
                    <>
                        <SettingsSection
                            title={t(
                                incoming
                                    ? "settings.bankEmails.review.wasIncome"
                                    : "settings.bankEmails.review.wasExpense"
                            )}
                        >
                            {paidRow}
                        </SettingsSection>
                        {others.length === 0 ? null : (
                            <SettingsSection
                                title={t(
                                    incoming
                                        ? "settings.bankEmails.review.movedIn"
                                        : "settings.bankEmails.review.movedOut"
                                )}
                            >
                                {otherRows}
                            </SettingsSection>
                        )}
                    </>
                )}
                {asked === null ? null : (
                    <AskedAmount
                        amount={draft.amount}
                        bank={question.bank}
                        code={asked}
                        // What the bank sent out left it, and so did what another account sent to the bank.
                        left={ownMissing !== incoming}
                        of={ownMissing ? question.bank : (accountOf(otherId)?.name ?? "")}
                        onPress={() => {
                            setTyping(amountText);
                            amountSheet.current?.present();
                        }}
                    />
                )}
                <Animated.View layout={LinearTransition.duration(160)}>
                    <EmailOrigin bank={question.bank} trust={source?.trust ?? null} />
                    <InlineFailure message={failure} />
                </Animated.View>
            </StepScreen>
            {asked === null ? null : (
                <AmountEntrySheet
                    code={asked}
                    minorUnits={minorUnitsFor(asked)}
                    onChange={setTyping}
                    onClose={() => amountSheet.current?.dismiss()}
                    onDone={() => {
                        setConfirmed({ code: asked, text: typing });
                        amountSheet.current?.dismiss();
                    }}
                    ref={amountSheet}
                    value={typing}
                />
            )}
        </>
    );
}
