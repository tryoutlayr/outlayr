export type ProductNewsChoice = "yes" | "no" | "unanswered";
export type ProductNewsPrompt = "signup" | "ask" | null;
export type ProductNewsSource = "signup" | "ask" | "settings";

export interface ProductNewsSnapshot {
    readonly available: boolean;
    readonly choice: ProductNewsChoice;
    readonly email: string | null;
    readonly prompt: ProductNewsPrompt;
}

export interface ProductNewsGuardState {
    readonly covered: boolean;
    readonly freeSyncDue: boolean;
    readonly lockOpen: boolean;
    readonly noticeDue: boolean;
    readonly onTabs: boolean;
    readonly paymentAlertsOpen: boolean;
    readonly updateDue: boolean;
}

export const PRODUCT_NEWS_TIMEOUT_MS = 3000;

export function productNewsVisible(view: ProductNewsSnapshot): boolean {
    return view.available && view.email !== null;
}

export function productNewsCountryCode(regionCode: string | null | undefined): string | null {
    const trimmed = regionCode?.trim() ?? "";
    return /^[A-Za-z]{2}$/.test(trimmed) ? trimmed.toUpperCase() : null;
}

export function productNewsChoice(value: boolean): "yes" | "no" {
    return value ? "yes" : "no";
}

export function productNewsOn(view: ProductNewsSnapshot | null): boolean {
    return view?.choice === "yes";
}

export function productNewsGuardsClear(guards: ProductNewsGuardState): boolean {
    return (
        guards.onTabs &&
        guards.lockOpen &&
        !guards.covered &&
        !guards.updateDue &&
        !guards.noticeDue &&
        !guards.freeSyncDue &&
        !guards.paymentAlertsOpen
    );
}

export function productNewsSignupDue(view: ProductNewsSnapshot | null, guards: ProductNewsGuardState): boolean {
    return view !== null && productNewsVisible(view) && view.prompt === "signup" && productNewsGuardsClear(guards);
}

export function productNewsAskDue(
    view: ProductNewsSnapshot | null,
    guards: ProductNewsGuardState,
    dismissed: boolean
): boolean {
    return (
        view !== null &&
        productNewsVisible(view) &&
        view.prompt === "ask" &&
        !dismissed &&
        productNewsGuardsClear(guards)
    );
}

export type ProductNewsSheetPress = "yes" | "no" | "dismiss";

export function productNewsSheetChoice(press: ProductNewsSheetPress): "yes" | "no" {
    return press === "yes" ? "yes" : "no";
}
