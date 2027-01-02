import { Redirect } from "expo-router";
import { lazy, Suspense } from "react";

const Fixture = __DEV__ ? lazy(() => import("@/screens/dev/connected-assistant-fixture")) : null;

export default function ConnectedAssistantFixtureRoute() {
    return Fixture ? (
        <Suspense fallback={null}>
            <Fixture />
        </Suspense>
    ) : (
        <Redirect href="/" />
    );
}
