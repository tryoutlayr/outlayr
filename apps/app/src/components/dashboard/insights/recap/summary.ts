import { byId } from "../overview/days";
import type { Daybook, DayCell } from "../overview/days";

/** The largest spending days of the month, ties going to the earlier day. */
export function topDaysOf(book: Daybook, limit = 2): DayCell[] {
    if (book.kind === "year") {
        return [];
    }
    return book.days
        .filter((day) => !day.future && day.spent > 0)
        .toSorted((a, b) => b.spent - a.spent || byId(a.day, b.day))
        .slice(0, limit);
}

export function topDaysShareOf(book: Daybook, days: readonly DayCell[]) {
    const total = book.kind === "year" ? 0 : book.spent;
    if (total <= 0) {
        return 0;
    }
    return days.reduce((sum, day) => sum + day.spent, 0) / total;
}

export function dailyTicks(days: readonly { day: string }[], formatDate: (day: string) => string) {
    const last = days.length - 1;
    const indexes = [...new Set([0, 7, 14, 21, last])].filter((index) => index >= 0 && index <= last);
    return indexes.map((index) => {
        const day = days[index];
        if (day === undefined) {
            return { index, label: "" };
        }
        return { index, label: index === 0 ? formatDate(day.day) : String(Number(day.day.slice(8))) };
    });
}
