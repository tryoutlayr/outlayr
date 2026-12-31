/** One chart row for a screen reader: the x label, then each series that has a value. */
export const spokenRow = (x: string, values: readonly (readonly [label: string, value: string | null])[]) =>
    [x, ...values.flatMap(([label, value]) => (value === null ? [] : [`${label} ${value}`]))].join(", ");
