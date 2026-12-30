/** The newest words of a running transcript, keyed so only words that were not there before animate in. */
export function liveWords(partial: string, limit: number) {
    const all = partial.trim().split(/\s+/u).filter(Boolean);
    const skipped = Math.max(0, all.length - limit);
    return all.slice(skipped).map((word, index) => ({ key: skipped + index, word }));
}
