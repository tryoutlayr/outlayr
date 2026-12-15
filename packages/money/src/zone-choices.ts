import { zoneOffsets } from "./ledger-zone";

// Hermes has no Intl.supportedValuesOf, so the picker list stays static on every platform.
export const ZONE_CHOICES = [
    "Pacific/Pago_Pago",
    "Pacific/Honolulu",
    "Pacific/Marquesas",
    "America/Anchorage",
    "America/Los_Angeles",
    "America/Phoenix",
    "America/Denver",
    "America/Mexico_City",
    "America/Chicago",
    "America/New_York",
    "America/Toronto",
    "America/Bogota",
    "America/Lima",
    "America/Panama",
    "America/Caracas",
    "America/La_Paz",
    "America/Halifax",
    "America/Santiago",
    "America/Asuncion",
    "America/St_Johns",
    "America/Sao_Paulo",
    "America/Argentina/Buenos_Aires",
    "America/Montevideo",
    "Atlantic/South_Georgia",
    "Atlantic/Azores",
    "Atlantic/Cape_Verde",
    "UTC",
    "Europe/London",
    "Europe/Lisbon",
    "Africa/Accra",
    "Africa/Casablanca",
    "Europe/Madrid",
    "Europe/Paris",
    "Europe/Berlin",
    "Europe/Rome",
    "Africa/Lagos",
    "Europe/Athens",
    "Europe/Kyiv",
    "Europe/Bucharest",
    "Africa/Cairo",
    "Africa/Johannesburg",
    "Africa/Nairobi",
    "Europe/Istanbul",
    "Europe/Moscow",
    "Asia/Jerusalem",
    "Asia/Riyadh",
    "Asia/Baghdad",
    "Asia/Tehran",
    "Asia/Dubai",
    "Asia/Baku",
    "Asia/Kabul",
    "Asia/Karachi",
    "Asia/Tashkent",
    "Asia/Yekaterinburg",
    "Asia/Kolkata",
    "Asia/Kathmandu",
    "Asia/Dhaka",
    "Asia/Bishkek",
    "Asia/Yangon",
    "Asia/Bangkok",
    "Asia/Jakarta",
    "Asia/Ho_Chi_Minh",
    "Asia/Shanghai",
    "Asia/Hong_Kong",
    "Asia/Singapore",
    "Asia/Manila",
    "Australia/Perth",
    "Asia/Tokyo",
    "Asia/Seoul",
    "Australia/Darwin",
    "Australia/Adelaide",
    "Australia/Brisbane",
    "Australia/Sydney",
    "Pacific/Guam",
    "Pacific/Norfolk",
    "Pacific/Auckland",
    "Pacific/Fiji",
    "Pacific/Chatham",
    "Pacific/Tongatapu",
    "Pacific/Kiritimati",
] as const;

export function zoneCity(id: string) {
    const segment = id.slice(id.lastIndexOf("/") + 1);
    return segment.replaceAll("_", " ");
}

export function zoneChoices(at: number, include: readonly (string | null)[]) {
    const ids = new Set<string>(ZONE_CHOICES);
    for (const id of include) {
        if (id !== null && id !== "") {
            ids.add(id);
        }
    }
    const choices: { id: string; city: string; offsetMinutes: number }[] = [];
    for (const id of ids) {
        const offsetAt = zoneOffsets(id);
        if (offsetAt === null) {
            continue;
        }
        choices.push({
            id,
            city: zoneCity(id),
            offsetMinutes: Math.round(offsetAt(at) / 60_000),
        });
    }
    return choices.sort(
        (left, right) => left.offsetMinutes - right.offsetMinutes || left.city.localeCompare(right.city)
    );
}
