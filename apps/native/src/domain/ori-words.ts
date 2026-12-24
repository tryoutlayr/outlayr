export interface TextLine {
    height: number;
    text: string;
    width: number;
    x: number;
    y: number;
}

/** Where a quoted word sits inside laid-out text. Proportional within its line, which is close enough to fly from. */
export function quoteOrigin(lines: readonly TextLine[], text: string, quote: string) {
    const start = text.toLowerCase().indexOf(quote.trim().toLowerCase());
    if (quote.trim() === "" || start === -1) {
        return null;
    }
    let from = 0;
    for (const line of lines) {
        const at = text.indexOf(line.text.trim(), from);
        const lineStart = at === -1 ? from : at;
        const { length } = line.text.trim();
        if (length > 0 && start < lineStart + length) {
            const perCharacter = line.width / length;
            return {
                height: line.height,
                width: quote.trim().length * perCharacter,
                x: line.x + Math.max(0, start - lineStart) * perCharacter,
                y: line.y,
            };
        }
        from = lineStart + length;
    }
    return null;
}

/** The newest words of a running transcript, keyed so only words that were not there before animate in. */
export function liveWords(partial: string, limit: number) {
    const all = partial.trim().split(/\s+/u).filter(Boolean);
    const skipped = Math.max(0, all.length - limit);
    return all.slice(skipped).map((word, index) => ({ key: skipped + index, word }));
}
