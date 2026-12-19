import { useOnChange, useTimers } from "@outlayr/shared/lifecycle";
import { createContext, useContext, useState } from "react";

import type { Candidate, RecurringModel, Schedule } from "@/lib/recurring";

const Leaving = createContext<ReadonlySet<Schedule | Candidate>>(new Set());
export const LeavingRows = Leaving.Provider;
export const useLeavingRows = () => useContext(Leaving);

// Only the list retains the old rows for the dissolve. Writes, step order and totals use the live model.
export function useDisplayedRows(model: RecurringModel) {
    const [previous, setPrevious] = useState(model);
    const timers = useTimers();
    const ids = new Set(model.schedules.map((row) => row.id));
    const keys = new Set(model.candidates.map((row) => row.key));
    // Logging replaces the carrier. Its successor already represents that chain in the list.
    const previousIds = new Set(previous.schedules.map((row) => row.id));
    const successors = new Set(model.schedules.filter((row) => !previousIds.has(row.id)).map((row) => row.key));
    const removed = previous.schedules.filter((row) => !ids.has(row.id) && !successors.has(row.key));
    const reviewed = previous.candidates.filter((row) => !keys.has(row.key));
    const leaving = new Set([...removed, ...reviewed]);
    if (previous !== model && !leaving.size) {
        setPrevious(model);
    }
    // A filter may hide every leaving row, so cleanup cannot rely on animationend.
    useOnChange([JSON.stringify([removed.map((row) => row.id), reviewed.map((row) => row.key)])], () => {
        if (!leaving.size || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            setPrevious(model);
            return;
        }
        return timers.after(200, () => setPrevious(model));
    });
    const shown = leaving.size
        ? {
              ...model,
              schedules: [...model.schedules, ...removed],
              candidates: reviewed.length ? previous.candidates : model.candidates,
          }
        : model;
    return { leaving, shown };
}
