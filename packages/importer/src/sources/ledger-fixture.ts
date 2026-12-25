import { deviceOffset } from "@outlayr/money/ledger-zone";

import type { OutlayrLedgerState } from "../types";

export const EMPTY_LEDGER: OutlayrLedgerState = {
    accounts: [],
    budgetCategoryIds: [],
    categories: [],
    currency: "USD",
    currencyChosen: true,
    entries: [],
    offsetAt: deviceOffset,
    presetLabel: (preset) => preset,
};
