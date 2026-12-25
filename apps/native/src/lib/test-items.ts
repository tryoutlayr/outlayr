export function itemAt<T>(values: readonly T[], index: number): T {
    const value = values[index];
    if (value === undefined) {
        throw new Error(`expected item ${index}`);
    }
    return value;
}
