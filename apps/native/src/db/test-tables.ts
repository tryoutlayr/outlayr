import BetterSqlite3 from "better-sqlite3";

// These fixtures intentionally use partial schemas, without the migrated store's constraints or outbox triggers.
const tables = {
    accounts: `CREATE TABLE accounts (
        id text PRIMARY KEY NOT NULL, name text NOT NULL, currency text NOT NULL,
        initialBalance real NOT NULL DEFAULT 0, initialBalanceUsd real,
        initialBalanceDate integer NOT NULL, kind text NOT NULL DEFAULT 'asset', checkedAt integer,
        archivedAt integer, creditLimit real, paymentDay integer, statementDay integer,
        interestRate real, maturityDate integer, loanAutopay integer NOT NULL DEFAULT 0,
        loanFirstDue integer, loanFromAccountId text, loanLender text, loanPayment real,
        loanPrincipal real, loanTermMonths integer, icon text, emoji text, customColor text,
        imageColor text, imageUri text, imageKey text, sortOrder integer NOT NULL DEFAULT 0,
        dateCreated integer NOT NULL, updatedAt integer NOT NULL, deletedAt integer);`,
    appMeta: `CREATE TABLE appMeta (
        key text PRIMARY KEY NOT NULL, value text);`,
    budgets: `CREATE TABLE budgets (
        id text PRIMARY KEY NOT NULL, name text, amount real NOT NULL, type integer NOT NULL,
        startDate integer, dateCreated integer, green integer NOT NULL DEFAULT 0,
        rollover integer NOT NULL DEFAULT 0, currency text, amountUsd real, categoryId text,
        updatedAt integer NOT NULL, deletedAt integer);`,
    categories: `CREATE TABLE categories (
        id text PRIMARY KEY NOT NULL, name text, color text DEFAULT '#FFFFFF', icon text, emoji text,
        income integer NOT NULL DEFAULT 0, sortOrder integer NOT NULL DEFAULT 0, dateCreated integer,
        parentId text, preset text, customName integer NOT NULL DEFAULT 0, updatedAt integer NOT NULL,
        deletedAt integer);`,
    checkedAccounts: `CREATE TABLE accounts (
        id text PRIMARY KEY NOT NULL, checkedAt integer, updatedAt integer NOT NULL);`,
    datedMeta: `CREATE TABLE appMeta (
        key text PRIMARY KEY NOT NULL, value text, updatedAt integer);`,
    eraseSplits: `CREATE TABLE transactionSplits (
        id text PRIMARY KEY NOT NULL, transactionId text NOT NULL, categoryId text,
        amount real NOT NULL, sortOrder integer DEFAULT 0 NOT NULL, updatedAt integer NOT NULL,
        deletedAt integer);`,
    exchangeRates: `CREATE TABLE exchangeRates (
        quote text NOT NULL, rateType text NOT NULL, date text NOT NULL, rate real NOT NULL,
        source text NOT NULL, fetchedAt integer NOT NULL, PRIMARY KEY (quote, rateType, date));`,
    installmentAllocations: `CREATE TABLE installmentAllocations (
        id text PRIMARY KEY NOT NULL, planId text NOT NULL, transferId text NOT NULL,
        amount real NOT NULL, dateCreated integer NOT NULL, updatedAt integer NOT NULL,
        deletedAt integer, restoredAt integer);`,
    installmentPlans: `CREATE TABLE installmentPlans (
        id text PRIMARY KEY NOT NULL, accountId text NOT NULL, transactionId text NOT NULL,
        dateCreated integer NOT NULL, updatedAt integer NOT NULL, deletedAt integer,
        restoredAt integer);`,
    installments: `CREATE TABLE installments (
        id text PRIMARY KEY NOT NULL, planId text NOT NULL, sequence integer NOT NULL,
        dueDate integer NOT NULL, amount real NOT NULL, updatedAt integer NOT NULL, deletedAt integer,
        restoredAt integer);`,
    mainBudget: `CREATE TABLE mainBudget (
        id text PRIMARY KEY NOT NULL, name text, amount real NOT NULL, type integer NOT NULL,
        startDate integer, dateCreated integer, green integer NOT NULL DEFAULT 0,
        rollover integer NOT NULL DEFAULT 0, currency text, amountUsd real, updatedAt integer NOT NULL,
        deletedAt integer);`,
    outbox: `CREATE TABLE outbox (
        enqueuedAt integer NOT NULL, localId text NOT NULL, seq integer PRIMARY KEY AUTOINCREMENT,
        tableName text NOT NULL);`,
    oriOutcomes: `CREATE TABLE oriOutcomes (
        userId text NOT NULL, threadId text NOT NULL, changeId text NOT NULL, outcome text NOT NULL,
        recordedAt integer NOT NULL, rowIds text NOT NULL,
        PRIMARY KEY (userId, threadId, changeId));`,
    outsideMoves: `CREATE TABLE outsideMoves (
        id text PRIMARY KEY NOT NULL, accountId text NOT NULL, date integer NOT NULL,
        amount real NOT NULL, amountUsd real, note text DEFAULT '' NOT NULL, updatedAt integer NOT NULL,
        deletedAt integer, restoredAt integer);`,
    outsidePayments: `CREATE TABLE outsidePayments (
        id text PRIMARY KEY NOT NULL, planId text NOT NULL, date integer NOT NULL,
        amount real NOT NULL, amountUsd real, updatedAt integer NOT NULL, deletedAt integer,
        restoredAt integer);`,
    profiles: `CREATE TABLE profiles (
        id text PRIMARY KEY NOT NULL, imageKey text, imageUri text, updatedAt integer NOT NULL,
        deletedAt integer);`,
    splitTransfers: `CREATE TABLE transfers (
        deletedAt integer, fromAmount real NOT NULL, splitForId text);`,
    transactionAttachments: `CREATE TABLE transactionAttachments (
        id text PRIMARY KEY NOT NULL, transactionId text NOT NULL, imageKey text, imageUri text,
        name text, sortOrder integer NOT NULL DEFAULT 0, updatedAt integer NOT NULL,
        deletedAt integer);`,
    transactionPhotos: `CREATE TABLE transactionPhotos (
        id text PRIMARY KEY NOT NULL, transactionId text NOT NULL, imageKey text, imageUri text,
        imageColor text, sortOrder integer NOT NULL DEFAULT 0, updatedAt integer NOT NULL,
        deletedAt integer);`,
    transactionSplits: `CREATE TABLE transactionSplits (
        amount real NOT NULL, categoryId text, deletedAt integer, id text PRIMARY KEY NOT NULL,
        sortOrder integer NOT NULL DEFAULT 0, transactionId text NOT NULL,
        updatedAt integer NOT NULL);`,
    transactions: `CREATE TABLE transactions (
        createdBy text, id text PRIMARY KEY NOT NULL, amount real NOT NULL, income integer NOT NULL,
        currency text, note text NOT NULL DEFAULT '', details text, date integer NOT NULL,
        day integer NOT NULL, month integer NOT NULL, icon text, emoji text, customColor text,
        imageColor text, imageUri text, imageKey text, onceRecurring integer NOT NULL DEFAULT 0,
        recurringType integer NOT NULL DEFAULT 0, recurringCoefficient integer NOT NULL DEFAULT 1,
        recurringEndDate integer, occurrencePeriod text, recurringAnchorDay integer,
        reminderLeadDays integer, categoryId text, accountId text, amountUsd real, exchangeRate real,
        exchangeRateType text, transferId text, feeForId text, feeRate real, paidVia text, receipt text,
        installmentId text, restoredAt integer, uncleared integer NOT NULL DEFAULT 0,
        unreviewed integer NOT NULL DEFAULT 0, updatedAt integer NOT NULL, deletedAt integer);`,
    transferTransactions: `CREATE TABLE transactions (
        createdBy text, id text PRIMARY KEY NOT NULL, amount real NOT NULL, income integer NOT NULL,
        currency text, note text NOT NULL DEFAULT '', details text, icon text, emoji text,
        customColor text, imageColor text, imageUri text, imageKey text,
        onceRecurring integer NOT NULL DEFAULT 0, recurringType integer NOT NULL DEFAULT 0,
        recurringCoefficient integer NOT NULL DEFAULT 1, recurringEndDate integer,
        occurrencePeriod text, recurringAnchorDay integer, reminderLeadDays integer,
        date integer NOT NULL, day integer NOT NULL, month integer NOT NULL, categoryId text,
        accountId text, amountUsd real, exchangeRate real, exchangeRateType text, transferId text,
        feeForId text, feeRate real, paidVia text, receipt text, installmentId text, restoredAt integer,
        uncleared integer NOT NULL DEFAULT 0, unreviewed integer NOT NULL DEFAULT 0,
        updatedAt integer NOT NULL, deletedAt integer);`,
    transfers: `CREATE TABLE transfers (
        createdBy text, id text PRIMARY KEY NOT NULL, fromAccountId text NOT NULL,
        toAccountId text NOT NULL, fromAmount real NOT NULL, fromCurrency text NOT NULL,
        fromAmountUsd real, toAmount real NOT NULL, toCurrency text NOT NULL, toAmountUsd real,
        exchangeRate real, exchangeRateType text, installmentPlanId text, splitForId text,
        restoredAt integer, date integer NOT NULL, day integer NOT NULL, month integer NOT NULL,
        note text DEFAULT '' NOT NULL, dateCreated integer NOT NULL, updatedAt integer NOT NULL,
        deletedAt integer);`,
    uniqueCategoryBudgets: `CREATE TABLE budgets (
        id text PRIMARY KEY NOT NULL, name text, amount real NOT NULL, type integer NOT NULL,
        startDate integer, dateCreated integer, green integer NOT NULL DEFAULT 0,
        rollover integer NOT NULL DEFAULT 0, currency text, amountUsd real, categoryId text UNIQUE,
        updatedAt integer NOT NULL, deletedAt integer);`,
};

export function sqliteWithTables(...names: (keyof typeof tables)[]): BetterSqlite3.Database {
    const sqlite = new BetterSqlite3(":memory:");
    sqlite.exec(names.map((name) => tables[name]).join("\n"));
    return sqlite;
}
