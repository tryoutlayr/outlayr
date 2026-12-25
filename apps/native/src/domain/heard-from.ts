export {
    HEARD_FROM_DETAIL_MAX,
    HeardFromSource,
    heardFromOrder,
    heardFromProperties,
} from "@outlayr/shared/heard-from";

export interface HeardFromLaunch {
    readonly analytics: boolean;
    readonly blocked: boolean;
    readonly dueAtLaunch: boolean;
    readonly onTabs: boolean;
    readonly ready: boolean;
    readonly yearSheetOpening: boolean;
}

export function heardFromLaunchDue(state: HeardFromLaunch): boolean {
    return (
        state.dueAtLaunch && state.ready && state.onTabs && !state.blocked && !state.yearSheetOpening && state.analytics
    );
}
