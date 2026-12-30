import { DEVICE_ZONE, namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { expect, test } from "vite-plus/test";

import { probeIn } from "./dst-probe";
import { shortFireAt, shortNotice } from "./short-reminder";
import type { Shortage } from "./short-reminder";

const day = (date: number, hour = 0) => new Date(2027, 0, date, hour);
const time = { hour: 8, minute: 0 };
const shortage: Shortage = {
    row: {
        amount: -850,
        balance: -225.99,
        date: day(14),
        id: "row",
        name: "Rent",
        source: { kind: "transaction", category: null, id: "rent", recurring: true },
    },
    zone: DEVICE_ZONE,
    payday: day(15),
    exact: true,
    currency: "USD",
};

test("the last chance to warn is the reminder time on the eve of the shortage", () => {
    expect(shortFireAt(day(14), day(4, 8), time)).toStrictEqual(day(11, 8));
    expect(shortFireAt(day(14), day(4, 7), time)).toBeNull();
    expect(shortFireAt(day(14), day(11, 8), time)).toStrictEqual(day(12, 8));
    expect(shortFireAt(day(14), day(13, 7), time)).toStrictEqual(day(13, 8));
    expect(shortFireAt(day(14), day(13, 8), time)).toBeNull();
});

test("crossing the spring change keeps the device hour and a distant ledger keeps its bill day", () => {
    expect(probeIn("America/New_York", ["short", "2026", "2", "11", "0", "0", "2026", "2", "6"])).toBe(
        "2026-03-08T12:30:00.000Z"
    );
    const zone = namedZone("Pacific/Kiritimati");
    if (!zone) {
        throw new Error("Missing time zone");
    }
    const calendar = zonedCalendar(zone);
    const date = calendar.at(2027, 0, 14);
    expect(shortFireAt(date, day(10), time, zone)).toStrictEqual(day(11, 8));
    const away = { ...shortage, zone, row: { ...shortage.row, date }, payday: calendar.at(2027, 0, 15) };
    expect(shortNotice(away, day(13, 8), false, "en")).toMatchObject({
        title: "Rent is due tomorrow",
        body: "You'll be $225.99 short. Payday is Friday.",
    });
});

test("the lock screen dates both payments from the fire day and keeps accounts and hidden amounts private", () => {
    expect(shortNotice(shortage, day(11, 8), false, "en")).toMatchObject({
        title: "Rent is due Thursday",
        body: "You'll be $225.99 short. Payday is Friday.",
    });
    const card: Shortage = {
        ...shortage,
        row: {
            ...shortage.row,
            name: "Private Visa",
            source: { kind: "card", accountId: "1", dueId: "card:1", overdue: false },
        },
    };
    expect(shortNotice(card, day(11, 8), true, "en")).toMatchObject({
        title: "Thursday's payments",
        body: "You won't have enough. Payday is Friday.",
    });
    const estimated = { ...shortage, exact: false, payday: day(21) };
    expect(shortNotice(estimated, day(11, 8), false, "en").body).toContain("$225.99 USD?");
    expect(shortNotice(estimated, day(11, 8), false, "en").body).toContain("21");
    expect(shortNotice(shortage, day(13, 8), true, "es").title).toContain("mañana");
});
