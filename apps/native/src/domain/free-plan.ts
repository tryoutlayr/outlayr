/** The first day of the month after `at`, when the filled pool starts again. */
export function monthlyResetDate(at: number): Date {
    const date = new Date(at);
    return new Date(date.getFullYear(), date.getMonth() + 1, 1);
}
