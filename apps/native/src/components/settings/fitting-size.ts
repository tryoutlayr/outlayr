function letterWidth(letter: string): number {
    if (letter === " ") {
        return 0.28;
    }
    if (/[fijlrtI.,'’]/.test(letter)) {
        return 0.35;
    }
    if (/[mw]/i.test(letter)) {
        return 0.95;
    }
    return letter === letter.toLowerCase() ? 0.6 : 0.72;
}

/** The width of a line in em, just over what it takes in both platforms' semibold. Bold takes up to 3% more. */
export function textWidth(text: string): number {
    return [...text].reduce((sum, letter) => sum + letterWidth(letter), 0);
}

/** The longest word in em. Text breaks inside a word that does not fit. */
export function longestWord(text: string): number {
    return Math.max(...text.split(/[\s-]+/).map(textWidth));
}

/** `size`, or the largest one that keeps `width` em inside `room`. */
export function fittingSize(size: number, width: number, room: number, fontScale: number): number {
    return Math.min(size, room / (width * fontScale));
}
