import { inOptInRegion } from "@outlayr/shared/consent";

export { inOptInRegion } from "@outlayr/shared/consent";

export function analyticsOnByDefault(regionCode: string | null | undefined): boolean {
    return !inOptInRegion(regionCode);
}
