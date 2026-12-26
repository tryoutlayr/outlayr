import { Redirect, useLocalSearchParams } from "expo-router";
import type { ComponentType } from "react";

import { DictateFixture } from "@/screens/dev/dictate-fixture";
import {
    OriAnswerFixture,
    OriFixture,
    OriFlowFixture,
    OriGuideFixture,
    OriOpeningFixture,
    OriPlanFixture,
    OriTodayFixture,
} from "@/screens/dev/ori-fixture";

const FIXTURES = {
    dictate: DictateFixture,
    "ori-amount": () => <OriFixture state="amount" />,
    "ori-answer": OriAnswerFixture,
    "ori-flow": OriFlowFixture,
    "ori-guide": OriGuideFixture,
    "ori-installments": () => <OriFixture state="installments" />,
    "ori-nopurchase": () => <OriFixture state="nopurchase" />,
    "ori-offline": () => <OriFixture state="offline" />,
    "ori-offtopic": () => <OriFixture state="offtopic" />,
    "ori-opening": OriOpeningFixture,
    "ori-plan": OriPlanFixture,
    "ori-review": () => <OriFixture state="review" />,
    "ori-today": () => <OriTodayFixture mode="short" />,
    "ori-today-clear": () => <OriTodayFixture mode="clear" />,
    "ori-today-math": () => <OriTodayFixture mode="math" />,
    "ori-today-notice": () => <OriTodayFixture mode="notice" />,
    "ori-today-quiet": () => <OriTodayFixture mode="quiet" />,
    "ori-unreadable": () => <OriFixture state="unreadable" />,
    "ori-unsupported": () => <OriFixture state="unsupported" />,
} satisfies Record<string, ComponentType<{ matching?: string; state?: string }>>;

const isFixture = (sheet: string | undefined): sheet is keyof typeof FIXTURES =>
    sheet !== undefined && Object.hasOwn(FIXTURES, sheet);

/** Its own route, so these open in the same modal card as `transactions/voice` and `transactions/dictate`. */
export function DevOri() {
    const {
        matching,
        sheet = "",
        state,
    } = useLocalSearchParams<{ matching?: string; sheet?: string; state?: string }>();
    if (!__DEV__ || !isFixture(sheet)) {
        return <Redirect href="/" />;
    }
    const Fixture: ComponentType<{ matching?: string; state?: string }> = FIXTURES[sheet];
    return <Fixture matching={matching} state={state} />;
}
