const MAX_TERM_MONTHS = 600;

export function readLoanTerm(text: string): number | null | undefined {
    const trimmed = text.trim();
    if (trimmed === "") {
        return null;
    }
    if (!/^\d+$/.test(trimmed)) {
        return undefined;
    }
    const value = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(value) || value < 1 || value > MAX_TERM_MONTHS) {
        return undefined;
    }
    return value;
}
