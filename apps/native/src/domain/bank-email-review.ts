import type { EmailSource } from "@outlayr/backend/confect/emailFiling.spec";

import type { BankEmailQuestion } from "./bank-email-questions";

export type BankEmailSource = typeof EmailSource.Type;

export type BankEmailReviewItem<Row> =
    | { key: string; kind: "entry"; row: Row; source: BankEmailSource }
    /** `row` is null when the email never said what left, or the entry has not synced yet. */
    | { key: string; kind: "question"; question: BankEmailQuestion; row: Row | null };

interface ReviewRow {
    readonly id: string;
}

const itemDate = <Row extends { date: Date }>(item: BankEmailReviewItem<Row>) =>
    item.kind === "question" ? item.question.date : item.row.date.getTime();

/** What the email review walks through, newest first. A question stands in for its own entry. */
export function bankEmailReview<Row extends ReviewRow & { date: Date }>(
    questions: readonly BankEmailQuestion[],
    unreviewed: readonly Row[],
    sources: readonly BankEmailSource[],
    entries: ReadonlyMap<string, Row>
): BankEmailReviewItem<Row>[] {
    const asked = new Set(questions.map((question) => question.entryId));
    const byEntry = new Map(sources.map((source) => [source.entryId, source]));
    const items: BankEmailReviewItem<Row>[] = questions.map((question) => ({
        key: question.id,
        kind: "question",
        question,
        row: (question.entryId === null ? undefined : entries.get(question.entryId)) ?? null,
    }));
    for (const row of unreviewed) {
        const source = byEntry.get(row.id);
        if (source !== undefined && !asked.has(row.id)) {
            items.push({ key: row.id, kind: "entry", row, source });
        }
    }
    return items.sort((left, right) => itemDate(right) - itemDate(left));
}

/** The server names an entry after its category when the email named nobody. */
export const isUnnamed = (row: { categoryName: string | null; note: string }) =>
    row.note === "" || row.note === row.categoryName;

/** Without the entry, money that arrived with nothing said about the other side is the bank's own credit alert. */
export const isIncoming = (question: BankEmailQuestion, row: { income: boolean } | null) =>
    row === null ? question.arrived && question.from.amount === null : row.income;
