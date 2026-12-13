/** Edit distance, abandoned once it cannot stay under `earlyExitAt`, which is then reported as `earlyExitAt + 1`. */
export function boundedLevenshtein(a: string, b: string, earlyExitAt: number): number {
    if (Math.abs(a.length - b.length) > earlyExitAt) {
        return earlyExitAt + 1;
    }
    let previous = Array.from({ length: b.length + 1 }, (_, col) => col);
    let distance = b.length;
    for (let row = 1; row <= a.length; row += 1) {
        const current: number[] = [row];
        let rowMin = row;
        let left = row;
        const [first = earlyExitAt + 1] = previous;
        let diagonal = first;
        for (const [offset, up] of previous.slice(1).entries()) {
            const cost = a.charAt(row - 1) === b.charAt(offset) ? 0 : 1;
            const value = Math.min(up + 1, left + 1, diagonal + cost);
            current.push(value);
            rowMin = Math.min(rowMin, value);
            diagonal = up;
            left = value;
        }
        if (rowMin > earlyExitAt) {
            return earlyExitAt + 1;
        }
        distance = left;
        previous = current;
    }
    return distance;
}
