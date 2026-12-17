import type { Daybook, DayCell } from "../overview/days";

const byDay = (a: string, b: string) => {
    if (a < b) {
        return -1;
    }
    return a > b ? 1 : 0;
};

/** The largest spending days of the month, ties going to the earlier day. */
export function topDaysOf(book: Daybook, limit = 2): DayCell[] {
    if (book.kind === "year") {
        return [];
    }
    return book.days
        .filter((day) => !day.future && day.spent > 0)
        .toSorted((a, b) => b.spent - a.spent || byDay(a.day, b.day))
        .slice(0, limit);
}

export function topDaysShareOf(book: Daybook, days: readonly DayCell[]) {
    const total = book.kind === "year" ? 0 : book.spent;
    if (total <= 0) {
        return 0;
    }
    return days.reduce((sum, day) => sum + day.spent, 0) / total;
}
