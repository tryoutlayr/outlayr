import { filedOn } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import { namedZone } from "@outlayr/money/zoned-calendar";
import { drizzle } from "drizzle-orm/expo-sqlite";
import { migrate } from "drizzle-orm/expo-sqlite/migrator";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { useLocalSearchParams } from "expo-router";
import { deleteDatabaseSync, openDatabaseSync } from "expo-sqlite";
import { useState } from "react";
import { Button, ScrollView, Text } from "react-native";

import { Meta } from "@/data/app-meta-core";
import { refileDays } from "@/data/refile-days";
import { SYNCED_SPECS } from "@/data/sync-tables";
import type { Database } from "@/db/client";
import { ensureOutboxTriggers } from "@/db/outbox-triggers";
import { accounts } from "@/db/schema";
import { bootTransaction } from "@/db/transaction";
import { newId } from "@/domain/ids";

import migrations from "../../../drizzle/migrations";

const DEFAULT_COUNT = 50_000;
const SEED_BATCH = 2000;

const seed = Effect.fn("RefileBenchmark.seed")(function* seed(db: Database, count: number, offsetAt: OffsetAt) {
    const end = yield* DateTime.now;
    const start = DateTime.toDate(DateTime.subtract(end, { years: 5 }));
    const span = DateTime.toEpochMillis(end) - start.getTime();
    db.insert(accounts)
        .values(
            ["a", "b"].map((id) => ({
                currency: "USD",
                dateCreated: start,
                id,
                initialBalanceDate: start,
                name: id,
                updatedAt: start,
            }))
        )
        .run();
    const inserts = [
        [
            count,
            "INSERT INTO transactions (id, date, day, month, updatedAt, amount, income) VALUES (?, ?, ?, ?, ?, 12.5, 0)",
        ],
        [
            Math.floor(count / 10),
            `INSERT INTO transfers (id, date, day, month, updatedAt, dateCreated,
            fromAccountId, fromAmount, fromCurrency, toAccountId, toAmount, toCurrency)
            VALUES (?, ?, ?, ?, ?, ?2, 'a', 25, 'USD', 'b', 25, 'USD')`,
        ],
    ] as const;
    for (const [total, query] of inserts) {
        const insert = db.$client.prepareSync(query);
        try {
            for (let from = 0; from < total; from += SEED_BATCH) {
                bootTransaction(db, () => {
                    for (let i = from; i < Math.min(from + SEED_BATCH, total); i += 1) {
                        const date = start.getTime() + Math.floor(Math.random() * span);
                        const { day, month } = filedOn(date, offsetAt);
                        insert.executeSync(newId(), date, day, month, date);
                    }
                });
                yield* Effect.sleep("1 millis");
            }
        } finally {
            insert.finalizeSync();
        }
    }
});

const measure = Effect.fn("RefileBenchmark.measure")(function* measure(db: Database, count: number) {
    const madrid = namedZone("Europe/Madrid");
    const caracas = namedZone("America/Caracas");
    if (!madrid || !caracas) {
        throw new Error("Missing Madrid or Caracas time zone");
    }

    const seedStart = performance.now();
    yield* seed(db, count, madrid.offsetAt);
    yield* Meta.set(db, "dayZone", "Europe/Madrid");
    const lines = [`Seed ${Math.round(performance.now() - seedStart)} ms`];
    for (const zone of [caracas, madrid]) {
        const start = performance.now();
        const { changed, maxBatchMs } = yield* refileDays(db, zone);
        lines.push(
            `${zone.timeZone}  ${Math.round(performance.now() - start)} ms\n${changed} changed, slowest batch ${maxBatchMs.toFixed(1)} ms`
        );
    }
    return lines.join("\n\n");
});

async function benchmark(count: number) {
    const name = `refile-benchmark-${newId()}.db`;
    const sqlite = openDatabaseSync(name, { enableChangeListener: true });
    try {
        sqlite.execSync("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON");
        const db = drizzle(sqlite);
        await migrate(db, migrations);
        ensureOutboxTriggers(db, SYNCED_SPECS);

        return await Effect.runPromise(measure(db, count));
    } finally {
        try {
            sqlite.closeSync();
        } finally {
            deleteDatabaseSync(name);
        }
    }
}

export default function RefileDaysBenchmark() {
    const { n } = useLocalSearchParams<{ n?: string }>();
    const requested = Number(n);
    const count = Number.isSafeInteger(requested) && requested > 0 ? requested : DEFAULT_COUNT;
    const [running, setRunning] = useState(false);
    const [result, setResult] = useState("");
    const run = async () => {
        setRunning(true);
        setResult("Running…");
        try {
            setResult(await benchmark(count));
        } catch (error) {
            setResult(String(error));
        }
        setRunning(false);
    };
    return (
        <ScrollView contentInsetAdjustmentBehavior="automatic" className="bg-background" testID="refile-days">
            <Text className="text-foreground p-4">
                {count} transactions, {Math.floor(count / 10)} transfers
            </Text>
            <Button disabled={running} onPress={run} testID="refile-days-run" title="Run benchmark" />
            <Text className="text-foreground p-4" selectable testID="refile-days-result">
                {result}
            </Text>
        </ScrollView>
    );
}
