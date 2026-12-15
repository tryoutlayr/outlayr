import { previousMonth } from "@outlayr/money/monthly-recap-offer";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

export { previousMonth, recapMonthKey, recapRowVisible } from "@outlayr/money/monthly-recap-offer";

const MONTH_KEY = /^(\d{4})-(\d{2})$/;

export function recapMonth(key: string | undefined, now: Date, zone = DEVICE_ZONE): Date {
    const { firstOfMonth, at } = zonedCalendar(zone);
    const match = key === undefined ? null : MONTH_KEY.exec(key);
    if (match === null) {
        return previousMonth(now, zone);
    }
    const month = at(Number(match[1]), Number(match[2]) - 1, 1);
    return month.getTime() > firstOfMonth(now).getTime() || Number.isNaN(month.getTime())
        ? previousMonth(now, zone)
        : month;
}
