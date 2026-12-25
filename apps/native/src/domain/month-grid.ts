import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

/** Each row is a week of seven slots; `null` pads the days before and after the month. */
export function monthGrid(month: Date, firstWeekday: number, zone: LedgerZone = DEVICE_ZONE): (Date | null)[][] {
    const calendar = zonedCalendar(zone);
    const first = calendar.firstOfMonth(month);
    const end = calendar.startOfDay(calendar.addMonths(first, 1));
    const endMs = end.getTime();
    const firstMs = first.getTime();
    const rows: (Date | null)[][] = [];
    let row: (Date | null)[] = [];
    let current = calendar.startOfDay(calendar.startOfWeek(first, firstWeekday));
    while (current.getTime() < endMs) {
        row.push(current.getTime() >= firstMs ? current : null);
        if (row.length === 7) {
            rows.push(row);
            row = [];
        }
        current = new Date(calendar.addLocalDays(current.getTime(), 1));
    }
    if (row.length > 0) {
        while (row.length < 7) {
            row.push(null);
        }
        rows.push(row);
    }
    return rows;
}
