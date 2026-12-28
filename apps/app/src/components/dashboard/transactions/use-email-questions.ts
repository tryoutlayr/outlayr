import { useWhen } from "@outlayr/shared/lifecycle";
import { useQuery } from "@tanstack/react-query";
import { useMatch } from "@tanstack/react-router";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { reviewIdsOf } from "@/components/dashboard/shell/review-count";
import { emailSourcesQuery, moveQuestionsQuery } from "@/lib/account-state";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { heldQuestions, heldRow } from "@/lib/email-questions";
import type { EmailSource, MoveQuestion } from "@/lib/email-questions";

import type { FoldedRow } from "../home/rows";
import { preloadQuestionPane } from "./question-pane-lazy";
import type { QueueQuestion } from "./review-queue";

const NO_QUESTIONS: readonly MoveQuestion[] = [];
const NO_SOURCES: readonly EmailSource[] = [];

/** Bank emails file into the account's own ledger, never into a shared profile. */
export const usePersonalLedger = () =>
    useMatch({ from: "/_account/_app", select: (match) => (match.loaderData?.profileId ?? null) === null });

export function useEmailSources() {
    const personal = usePersonalLedger();
    const { data } = useQuery(emailSourcesQuery);
    return personal ? (data ?? NO_SOURCES) : NO_SOURCES;
}

/** An email without a name files under its category's name, which says nothing the row does not say already. */
export function useEmailNames() {
    const words = useIntlayer("dashboard-email-review");
    const byEntry = new Map(useEmailSources().map((source) => [source.entryId, source]));
    return ({ id, note }: { id: string; note: string }, category: string | null | undefined) => {
        const written = note.trim();
        const source = byEntry.get(id);
        if (!source || (written !== "" && written !== category)) {
            return written;
        }
        return source.card ? words.card.value : words.transfer.value;
    };
}

const without = <Value>(from: ReadonlySet<Value>, gone: ReadonlySet<Value>) =>
    gone.size === 0 ? from : new Set([...from].filter((each) => !gone.has(each)));

/** What the review tab asks about bank emails, and which entries it has to stop on because of it. */
export function useEmailQuestions(ledger: Ledger) {
    const words = useIntlayer("dashboard-email-review");
    const personal = usePersonalLedger();
    const { data } = useQuery(moveQuestionsQuery);
    // The answer drops the question before the queue has moved on, so the one being answered stays until it has.
    const [answering, setAnswering] = useState<MoveQuestion | null>(null);
    const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
    // The entry becomes part of a transfer on the server, and stays here until the next sync brings that back.
    const [moved, setMoved] = useState<ReadonlySet<string>>(new Set());

    const live = personal ? (data ?? NO_QUESTIONS) : NO_QUESTIONS;
    useWhen(live.length > 0, () => {
        void preloadQuestionPane().catch(() => undefined);
    });
    const open = live.filter(({ id }) => !answered.has(id));
    if (answering !== null && !open.some(({ id }) => id === answering.id)) {
        open.push(answering);
    }
    const held = heldQuestions(open, ledger);
    const heldBanks = new Map<string, string>(held.map(({ bank, id }) => [id, bank]));
    const byRow = new Map<string, MoveQuestion>(
        open.map((question) => [
            heldBanks.has(question.id) || question.entryId === null ? question.id : question.entryId,
            question,
        ])
    );
    const review = without(new Set([...reviewIdsOf(ledger), ...byRow.keys()]), moved);
    const heldRows = held.map((question) =>
        heldRow(question, question.to.currency === "VES" ? words.bolivares.value : words.transfer.value, ledger)
    );
    const isHeld = (id: string) => heldBanks.has(id);
    const finish = (question: MoveQuestion, kind: "move" | "notMove") => {
        setAnswering(null);
        setAnswered((current) => new Set(current).add(question.id));
        const { entryId } = question;
        if (kind === "move" && entryId !== null) {
            setMoved((current) => new Set(current).add(entryId));
        }
    };
    return {
        /** What the review pane asks about the row on screen, if a bank email left something open. */
        askAbout: (
            row: FoldedRow | null,
            leave: (rowId: string, commit: () => void) => void,
            reviewed: (ids: string[]) => void
        ): QueueQuestion | null => {
            const question = row === null ? undefined : byRow.get(row.id);
            return row === null || question === undefined
                ? null
                : {
                      onAnswered: (from, kind) =>
                          leave(row.id, () => {
                              finish(from, kind);
                              if (kind === "notMove" && from.entryId !== null) {
                                  reviewed([from.entryId]);
                              }
                          }),
                      onAnswering: setAnswering,
                      question,
                  };
        },
        byRow,
        entryOnly: (row: FoldedRow | null) => (row !== null && isHeld(row.id) ? null : row),
        heldBank: (id: string) => heldBanks.get(id) ?? null,
        heldCount: heldRows.length,
        isHeld,
        review,
        unasked: (rows: readonly FoldedRow[]) => rows.flatMap(({ id }) => (byRow.has(id) ? [] : [id])),
        // Money that is in no entry yet has no month or category to filter by, so it waits above whatever is listed.
        withHeld: (rows: FoldedRow[], reviewing: boolean) => (reviewing ? [...heldRows, ...rows] : rows),
    };
}
