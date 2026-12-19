import type * as Effect from "effect/Effect";

import { linkExpenseToLoan, recordLoanPayment, unlinkLoanPayment } from "@/data/loans-core";
import type { LinkExpenseToLoanInput, RecordLoanPaymentInput, UnlinkLoanPaymentInput } from "@/data/loans-core";
import type { Database } from "@/db/client";
import { appRuntime } from "@/lib/runtime";

import { createRuntimeCommand } from "./atom-command";

const loansCommand = <W, A, E>(label: string, execute: (input: W) => Effect.Effect<A, E>) =>
    createRuntimeCommand(appRuntime, { execute, label: `loans:${label}` });

export const recordLoanPaymentCommand = loansCommand(
    "record-payment",
    ({ db, ...input }: RecordLoanPaymentInput & { db: Database }) => recordLoanPayment(db, input)
);

export const linkExpenseToLoanCommand = loansCommand(
    "link-expense",
    ({ db, ...input }: LinkExpenseToLoanInput & { db: Database }) => linkExpenseToLoan(db, input)
);

export const unlinkLoanPaymentCommand = loansCommand(
    "unlink-payment",
    ({ db, ...input }: UnlinkLoanPaymentInput & { db: Database }) => unlinkLoanPayment(db, input)
);
