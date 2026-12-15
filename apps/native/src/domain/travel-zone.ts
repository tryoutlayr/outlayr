import { zoneOffsets } from "@outlayr/money/ledger-zone";

export function travelZone(home: string | null, device: string | null, at: number): string | null {
    if (home === null || device === null || home === device) {
        return null;
    }
    const homeOffset = zoneOffsets(home);
    const deviceOffset = zoneOffsets(device);
    return homeOffset && deviceOffset && homeOffset(at) !== deviceOffset(at) ? device : null;
}
