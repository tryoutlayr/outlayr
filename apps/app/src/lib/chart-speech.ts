/**
 * One chart row for a screen reader: the x label, then each series that has a value. PanelUI's default reads
 * only series registered in effects, so the server's list would lack every value the client's has.
 */
export const spokenRow = (x: string, values: readonly (readonly [label: string, value: string | null])[]) =>
    [x, ...values.flatMap(([label, value]) => (value === null ? [] : [`${label} ${value}`]))].join(", ");
