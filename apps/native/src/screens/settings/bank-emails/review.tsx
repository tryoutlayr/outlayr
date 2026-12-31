import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Pressable } from "react-native";
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";

import { AccountTile } from "@/components/account-tile";
import { AmountEntrySheet } from "@/components/amount-entry-sheet";
import { InlineFailure } from "@/components/form/inline-failure";
import { ChoiceRow, LinkRow } from "@/components/list/list-row";
import { RowShell } from "@/components/list/row-shell";
import { AreaPicture } from "@/components/settings/area-header";
import { CONNECTION_ROW_LOGO } from "@/components/settings/connection-row";
import { SettingsCard } from "@/components/settings/settings-card";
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
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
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
import { entryTitle, kindTitle } from "./mail-list";
import { BankTile, LoadingStep, StepScreen } from "./parts";
import { ReviewInbox } from "./review-inbox";
import { ReviewToolbar } from "./review-toolbar";
import { useBankEmailReview } from "./use-review-items";

/** The bank at the right of the coloured top. */
const ENTRY_LOGO = 40;
/** The corner of an account's tile, which matches a bank's at the same size. */
const PICK_RADIUS = 8;

interface StepperProps {
    /** "2 of 4". */
    count: string;
    onDone: () => void;
    onSkip: () => void;
}

/** A link names the email it opens. Without one, every email that waits is listed first. */
export const BankEmailReviewer = inPersonal(() => {
    const { start } = useLocalSearchParams<{ start?: string }>();
    return start === undefined ? <ReviewInbox /> : <Stepper start={start} />;
});

function Stepper({ start }: { start: string }) {
    const db = useDatabase();
    const t = useTranslation();
    const router = useRouter();
    const focused = useIsFocused();
    const { pendingId, requestDelete } = useDeferredDelete("row");
    const sources = useBankEmailSources();
    const items = useBankEmailReview(db);
    const [handled, setHandled] = useState<readonly string[]>([]);
    // The index is where to land when the item in view leaves from under us, saved in its editor for example.
    const [place, setPlace] = useState({ index: 0, key: start });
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
}

function useMoney() {
    const { language } = useLanguage();
    const hidden = useSetting("hideAmounts");
    return (amount: number, code: string) =>
        hidden ? maskedAmount(code) : formatAmount(Math.abs(amount), code, true, language);
}

interface EntryTopProps {
    bank: string;
    detail: string;
    title: string;
}

/** What the email told of, and when. The figure is on the card below, beside its shop. */
function EntryTop({ bank, detail, title }: EntryTopProps) {
    return <AreaPicture art={<BankTile name={bank} size={ENTRY_LOGO} />} caption={detail} title={title} />;
}

function Fact({
    detail,
    onPress,
    prompt = false,
    selectable = false,
    title,
    value,
}: {
    detail?: string;
    onPress?: () => void;
    /** The value names something to add, not something known. */
    prompt?: boolean;
    selectable?: boolean;
    title: string;
    value: string;
}) {
    const colors = useColors();
    const largeText = useAccessibilityTextSize();
    const words = (
        <Text
            className={cn(
                "text-caption",
                !largeText && "max-w-[65%] shrink text-right",
                prompt ? "text-tint font-sans-semibold" : "text-muted"
            )}
            numberOfLines={largeText ? undefined : 2}
            selectable={selectable}
        >
            {value}
        </Text>
    );
    const row = (
        <RowShell below={largeText ? words : undefined} detail={detail} title={title}>
            {largeText ? null : words}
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

/** Stands without a source row, which only a connected phone has. */
function EmailOrigin({ bank, trust }: { bank: string; trust: BankEmailSource["trust"] | null }) {
    const t = useTranslation();
    const byHand = trust === "unverified";
    return (
        <SettingsCard title={t("settings.bankEmails.review.fromEmail")}>
            <LinkRow
                detail={byHand ? t("settings.bankEmails.byHand") : undefined}
                title={bank}
                value={byHand ? t("settings.bankEmails.review.senderUnverified") : undefined}
            />
        </SettingsCard>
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
            header={
                <EntryTop
                    bank={source.bank}
                    detail={whenText(row.date.getTime())}
                    title={kindTitle(t, row, source.card)}
                />
            }
            link={{ label: t("settings.bankEmails.review.skip"), onPress: stepper.onSkip }}
            title={stepper.count}
        >
            <SettingsCard>
                <LinkRow
                    detail={source.bank}
                    leading={<BankTile name={source.bank} />}
                    title={entryTitle(t, row, source.card)}
                    value={`${row.income ? "+" : "−"}${money(row.amount, row.currency ?? currency)}`}
                    valueTone="strong"
                />
            </SettingsCard>
            <SettingsCard title={t(row.income ? "common.income" : "common.expense")}>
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
                    <Fact selectable title={t("settings.bankEmails.review.reference")} value={source.reference} />
                )}
            </SettingsCard>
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
                <ChoiceRow
                    key={account.id}
                    label={account.name}
                    leading={<AccountTile account={account} radius={PICK_RADIUS} size={CONNECTION_ROW_LOGO} />}
                    onPress={() => onPick(account)}
                    selected={account.id === selected}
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
            <SettingsCard
                footer={
                    amount === 0
                        ? t("settings.bankEmails.review.missing", { bank, currency: code })
                        : t("settings.bankEmails.review.entered", { amount: typed, name: of })
                }
                title={t(
                    left ? "settings.bankEmails.review.howMuchLeft" : "settings.bankEmails.review.howMuchReached",
                    { name: of }
                )}
            >
                <Fact
                    onPress={onPress}
                    prompt={amount === 0}
                    title={code}
                    value={amount === 0 ? t("settings.bankEmails.review.enterAmount") : typed}
                />
            </SettingsCard>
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
        <ChoiceRow
            label={t(paidTitle(incoming, bolivares))}
            onPress={() => choose({ kind: "notMove" })}
            selected={pick?.kind === "notMove"}
        />
    );
    const others = accountsFor(accounts, sides.other.currency, ownId);
    const otherRows = (
        <AccountPicks accounts={others} onPick={(other) => choose({ kind: "move", other })} selected={otherId} />
    );
    const when = whenText(question.date);
    const named = row === null || isUnnamed(row) ? question.bank : row.note;
    return (
        <>
            <StepScreen
                action={{
                    busy: busy ? t("settings.bankEmails.review.saving") : null,
                    disabled: answer === null || busy,
                    label: t("settings.bankEmails.review.confirm"),
                    onPress: submit,
                }}
                header={
                    <EntryTop
                        bank={question.bank}
                        detail={own === null ? when : `${own.name} · ${when}`}
                        title={t(questionTitle(incoming, bolivares))}
                    />
                }
                link={{ label: t("settings.bankEmails.review.skip"), onPress: stepper.onSkip }}
                title={stepper.count}
            >
                <SettingsCard>
                    <LinkRow
                        detail={named === question.bank ? undefined : question.bank}
                        leading={<BankTile name={question.bank} />}
                        title={named}
                        value={
                            known.amount === null || known.currency === null
                                ? undefined
                                : money(known.amount, known.currency)
                        }
                        valueTone="strong"
                    />
                </SettingsCard>
                {sides.own.accountId === null ? (
                    <SettingsCard title={t("settings.bankEmails.review.which", { bank: question.bank })}>
                        <AccountPicks
                            accounts={accountsFor(accounts, sides.own.currency, otherId)}
                            onPick={chooseOwn}
                            selected={ownId}
                        />
                    </SettingsCard>
                ) : null}
                {bolivares ? (
                    <SettingsCard title={t("settings.bankEmails.review.whoReceived")}>
                        {otherRows}
                        {paidRow}
                    </SettingsCard>
                ) : (
                    <>
                        <SettingsCard
                            title={t(
                                incoming
                                    ? "settings.bankEmails.review.wasIncome"
                                    : "settings.bankEmails.review.wasExpense"
                            )}
                        >
                            {paidRow}
                        </SettingsCard>
                        {others.length === 0 ? null : (
                            <SettingsCard
                                title={t(
                                    incoming
                                        ? "settings.bankEmails.review.movedIn"
                                        : "settings.bankEmails.review.movedOut"
                                )}
                            >
                                {otherRows}
                            </SettingsCard>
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
