import ArrowDataTransferHorizontalIcon from "@hugeicons-pro/core-stroke-rounded/ArrowDataTransferHorizontalIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { RowAmount } from "@/components/amount-text";
import { CompactRowsContext } from "@/components/compact-rows";
import { Text } from "@/components/text";
import { useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useAccounts } from "@/data/accounts";
import { useGlobalCurrency } from "@/data/app-meta";
import { useEmailTransfers, useEntriesById } from "@/data/email-entries";
import type { EmailTransfer } from "@/data/email-entries";
import type { ReviewRow } from "@/data/review-queue";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { isQuiet, senderName } from "@/domain/bank-email";
import type { QuietMessage } from "@/domain/bank-email";
import { sidesOf } from "@/domain/bank-email-questions";
import type { BankEmailQuestion } from "@/domain/bank-email-questions";
import { isUnnamed } from "@/domain/bank-email-review";
import type { BankEmailSource } from "@/domain/bank-email-review";
import { syncedWhen } from "@/domain/review-queue";
import { useBankEmailQuestions, useBankEmailSources, useBankMail } from "@/hooks/use-bank-emails";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { BankNameMark, EnvelopeMark } from "./parts";

const SHOWN = 8;

export type MailItem =
    | { at: number; key: string; kind: "entry"; row: ReviewRow; source: BankEmailSource }
    | { at: number; key: string; kind: "message"; message: QuietMessage }
    /** `row` is null when the money is held out of the ledger, or its entry has not synced yet. */
    | { at: number; key: string; kind: "question"; question: BankEmailQuestion; row: ReviewRow | null }
    | { at: number; emails: number; key: string; kind: "transfer"; source: BankEmailSource; transfer: EmailTransfer };

/** Where the review stepper opens for this item, or null when nothing about it waits for the user. */
export function reviewStart(item: MailItem): string | null {
    if (item.kind === "question") {
        return item.question.id;
    }
    return item.kind === "entry" && item.row.unreviewed ? item.row.id : null;
}

const ids = (values: readonly (string | null)[]) => [...new Set(values.filter((value) => value !== null))];

/** What each email became, newest first. An email whose entry has not synced here yet is left out until it does. */
export function useMailItems(db: Database): readonly MailItem[] {
    const { recent } = useBankMail();
    const sources = useBankEmailSources();
    const questions = useBankEmailQuestions();
    const rows = useEntriesById(db, ids(sources.map((source) => source.entryId)));
    const transfers = useEmailTransfers(db, ids(sources.map((source) => source.transferId)));

    const items: MailItem[] = [];
    const told = new Set<string>();
    for (const source of sources) {
        const { entryId, transferId } = source;
        const transfer = transferId === null ? undefined : transfers.get(transferId);
        const row = entryId === null ? undefined : rows.get(entryId);
        const question = questions.find((asked) => asked.id === source.id);
        if (transfer !== undefined) {
            if (!told.has(transfer.id)) {
                told.add(transfer.id);
                const emails = sources.filter((other) => other.transferId === transfer.id).length;
                items.push({ at: source.date, emails, key: transfer.id, kind: "transfer", source, transfer });
            }
        } else if (question !== undefined) {
            items.push({ at: source.date, key: source.id, kind: "question", question, row: row ?? null });
        } else if (row !== undefined) {
            items.push({ at: source.date, key: source.id, kind: "entry", row, source });
        }
    }
    for (const message of recent) {
        if (isQuiet(message)) {
            items.push({ at: message.receivedAt, key: message.id, kind: "message", message });
        }
    }
    return items.sort((left, right) => right.at - left.at);
}

/** What a purchase or a payment is called when its email named nobody. */
export function entryTitle(t: TranslateFn, row: ReviewRow, card: boolean): string {
    if (!isUnnamed(row)) {
        return row.note;
    }
    if (card) {
        return t("settings.bankEmails.cardPurchase");
    }
    return t(row.income ? "settings.bankEmails.moneyReceived" : "settings.bankEmails.bankTransfer");
}

function MailRow({
    amount,
    detail,
    leading,
    onPress,
    title,
}: {
    amount?: ReactNode;
    detail: string;
    leading: ReactNode;
    onPress?: () => void;
    title: string;
}) {
    return (
        <Pressable
            accessibilityRole={onPress === undefined ? undefined : "button"}
            className="border-border flex-row items-center gap-3 border-b py-3 active:opacity-60"
            disabled={onPress === undefined}
            onPress={onPress}
        >
            {leading}
            <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-foreground text-body" numberOfLines={1}>
                    {title}
                </Text>
                <Text className="text-muted text-footnote" numberOfLines={1}>
                    {detail}
                </Text>
            </View>
            {amount}
        </Pressable>
    );
}

function TransferGlyph() {
    return (
        <HugeiconsIcon
            color={useColors().transfer}
            icon={ArrowDataTransferHorizontalIcon}
            size={20}
            strokeWidth={1.9}
        />
    );
}

const openReview = (start: string) =>
    router.push({ params: { start }, pathname: "/settings/integrations/emails/review" });

export function EmailQuestions({
    db,
    onOpen,
    questions,
}: {
    db: Database;
    onOpen?: (start: string) => void;
    questions: readonly BankEmailQuestion[];
}) {
    const rows = useEntriesById(db, ids(questions.map((question) => question.entryId)));
    return (
        <CompactRowsContext value>
            {questions.map((question) => (
                <MailItemRow
                    db={db}
                    item={{
                        at: question.date,
                        key: question.id,
                        kind: "question",
                        question,
                        row: (question.entryId === null ? undefined : rows.get(question.entryId)) ?? null,
                    }}
                    key={question.id}
                    review={onOpen}
                />
            ))}
        </CompactRowsContext>
    );
}

export function MailItemRow({
    db,
    item,
    review = openReview,
}: {
    db: Database;
    item: MailItem;
    review?: (start: string) => void;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const showCents = useSetting("showCents");
    const currency = useGlobalCurrency(db);
    const accounts = useAccounts(db);
    const when = syncedWhen(item.at, useNow(), use24Hour, language);

    if (item.kind === "entry") {
        const { row, source } = item;
        const account = accounts.find((candidate) => candidate.id === row.accountId)?.name ?? source.bank;
        return (
            <MailRow
                amount={
                    <RowAmount
                        amount={row.amount}
                        code={row.currency ?? currency}
                        income={row.income}
                        isFuture={false}
                        showCents={showCents}
                    />
                }
                detail={`${account} · ${when}`}
                leading={<BankNameMark name={source.bank} />}
                onPress={() => (row.unreviewed ? review(row.id) : router.push(`/transactions/${row.id}`))}
                title={entryTitle(t, row, source.card)}
            />
        );
    }
    if (item.kind === "transfer") {
        const { emails, source, transfer } = item;
        return (
            <MailRow
                amount={
                    <RowAmount
                        amount={transfer.toAmount}
                        code={transfer.toCurrency}
                        income={null}
                        isFuture={false}
                        showCents={showCents}
                        transfer
                    />
                }
                detail={`${when} · ${t(emails === 1 ? "settings.bankEmails.oneEmail" : "settings.bankEmails.twoEmails")}`}
                leading={emails === 1 ? <BankNameMark name={source.bank} /> : <TransferGlyph />}
                onPress={() => router.push(`/transactions/transfers/${transfer.id}`)}
                title={t("settings.bankEmails.fromTo", { from: transfer.fromName ?? "", to: transfer.toName ?? "" })}
            />
        );
    }
    if (item.kind === "question") {
        const { question, row } = item;
        const { other, own } = sidesOf(question);
        const held = other.amount === null ? own : other;
        const { amount, currency: code } = row ?? held;
        const unfiled = question.incoming
            ? t("settings.bankEmails.moneyReceived")
            : t("settings.bankEmails.sentFrom", { bank: question.bank });
        return (
            <MailRow
                amount={
                    amount === null ? undefined : (
                        <RowAmount
                            amount={amount}
                            code={code ?? currency}
                            income={row?.income ?? null}
                            isFuture={false}
                            showCents={showCents}
                            transfer={row === null}
                        />
                    )
                }
                detail={`${when} · ${t("settings.bankEmails.needsDetails")}`}
                leading={<BankNameMark name={question.bank} />}
                onPress={() => review(question.id)}
                title={row === null ? unfiled : entryTitle(t, row, false)}
            />
        );
    }
    const { message } = item;
    const { status } = message;
    const opens = {
        blocked: "/settings/integrations/emails/sender",
        unverified: "/settings/integrations/emails/unverified",
        waiting: "/settings/integrations/emails/sender",
    } as const;
    const pathname = status === "waiting" || status === "blocked" || status === "unverified" ? opens[status] : null;
    return (
        <MailRow
            detail={`${when} · ${t(`settings.bankEmails.status.${status}`)}`}
            leading={<EnvelopeMark />}
            onPress={pathname === null ? undefined : () => router.push({ params: { id: message.id }, pathname })}
            title={message.sender === null ? t("settings.bankEmails.unknownSender") : senderName(message.sender)}
        />
    );
}

export function MailList({ db, items }: { db: Database; items: readonly MailItem[] }) {
    return (
        <>
            {items.slice(0, SHOWN).map((item) => (
                <MailItemRow db={db} item={item} key={item.key} />
            ))}
        </>
    );
}
