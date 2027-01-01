import { Redirect } from "expo-router";
import { lazy, Suspense } from "react";

const Fixture = __DEV__ ? lazy(() => import("@/screens/dev/settings-rows-fixture")) : null;

export default function SettingsRowsFixtureRoute() {
    return Fixture ? (
        <Suspense fallback={null}>
            <Fixture />
        </Suspense>
    ) : (
        <Redirect href="/" />
    );
}
