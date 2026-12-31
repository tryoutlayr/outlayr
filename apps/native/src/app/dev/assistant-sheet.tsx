import { Redirect } from "expo-router";
import { lazy, Suspense } from "react";

const Fixture = __DEV__ ? lazy(() => import("@/screens/dev/assistant-sheet-fixture")) : null;

export default function AssistantSheetFixtureRoute() {
    return Fixture ? (
        <Suspense fallback={null}>
            <Fixture />
        </Suspense>
    ) : (
        <Redirect href="/" />
    );
}
