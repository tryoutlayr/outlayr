import { accountCutoff, ledgerCutoff } from "@outlayr/money/ledger-cells";

const LIGHT_MONTHS = { "/": 13, "/accounts": null, "/budgets": 13, "/transactions": 1 } as const;

export type LightPath = keyof typeof LIGHT_MONTHS;

const isLightPath = (pathname: string): pathname is LightPath => Object.hasOwn(LIGHT_MONTHS, pathname);

export const lightPathOf = (pathname: string, searchStr: string) =>
    searchStr === "" && isLightPath(pathname) ? pathname : null;

export function lightSince(path: LightPath, asOf: number) {
    if (path === "/accounts") {
        return accountCutoff(asOf);
    }
    return ledgerCutoff(asOf, LIGHT_MONTHS[path]);
}
