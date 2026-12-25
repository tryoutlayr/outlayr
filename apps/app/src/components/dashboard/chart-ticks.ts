export function tickIndexes(length: number, max: number) {
    if (length <= 0) {
        return [];
    }
    if (length === 1) {
        return [0];
    }
    const count = Math.min(max, length);
    return [...new Set(Array.from({ length: count }, (_, index) => Math.round((index * (length - 1)) / (count - 1))))];
}
