import { Redirect } from "expo-router";
import { lazy, Suspense } from "react";

const Fixture = __DEV__ ? lazy(() => import("@/screens/dev/runway-fixture")) : null;

export default function RunwayFixtureRoute() {
    return Fixture ? (
        <Suspense fallback={null}>
            <Fixture />
        </Suspense>
    ) : (
        <Redirect href="/" />
    );
}
