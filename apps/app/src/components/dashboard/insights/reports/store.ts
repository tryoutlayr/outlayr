import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import { scopedList } from "@/lib/scoped-list";

import { Definition } from "./model";

const KEY = "outlayr.reports.v1";

const SavedReport = Schema.Struct({
    createdAt: Schema.Number,
    definition: Definition,
    id: Schema.String,
    name: Schema.NonEmptyString,
    openedAt: Schema.Number,
});

export type SavedReport = typeof SavedReport.Type;

const NONE: readonly SavedReport[] = [];

function storeFor(userId: string) {
    const { commit, snapshot, subscribe } = scopedList(`${KEY}:${userId}`, SavedReport, NONE);
    const save = (name: string, definition: Definition, now: number): SavedReport => {
        const report: SavedReport = { createdAt: now, definition, id: crypto.randomUUID(), name, openedAt: now };
        commit([report, ...snapshot()]);
        return report;
    };
    return {
        change: (id: string, change: Partial<Pick<SavedReport, "definition" | "name" | "openedAt">>) => {
            commit(snapshot().map((report) => (report.id === id ? { ...report, ...change } : report)));
        },
        duplicate: (id: string, name: string, now: number) => {
            const source = snapshot().find((report) => report.id === id);
            return source ? save(name, source.definition, now) : null;
        },
        remove: (id: string) => {
            commit(snapshot().filter((report) => report.id !== id));
        },
        save,
        snapshot,
        subscribe,
    };
}

type ReportStore = ReturnType<typeof storeFor>;

const stores = new Map<string, ReportStore>();

/** The list lives in the browser, so each account keeps its own: a second account here never reads the first's. */
export function reportStore(userId: string): ReportStore {
    const store = stores.get(userId) ?? storeFor(userId);
    stores.set(userId, store);
    return store;
}

export const useSavedReports = (store: ReportStore) =>
    useSyncExternalStore(store.subscribe, store.snapshot, () => NONE);
