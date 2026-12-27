/** What an installment is worth in the list's currency, cut from the purchase as valued on the day it was bought. */
export interface CountedValue {
    boughtOn: Date;
    /** Null when no rate converts the purchase, which a total then leaves out. */
    value: number | null;
}

interface CountedRow {
    amount: number;
    amountUsd?: number | null;
    counted?: CountedValue;
    currency?: string | null;
    date?: Date;
}

/** The row as a total must read it: an installment converts at the purchase's rate, never the one of its due day. */
export function asCounted<Row extends CountedRow>(row: Row, currency: string): Row {
    if (row.counted === undefined) {
        return row;
    }
    const { boughtOn, value } = row.counted;
    return value === null
        ? { ...row, date: boughtOn }
        : { ...row, amount: value, amountUsd: currency === "USD" ? value : null, currency };
}
