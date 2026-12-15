import { Redirect } from "expo-router";
import { lazy, Suspense } from "react";

const Benchmark = __DEV__ ? lazy(() => import("@/screens/dev/refile-days")) : null;

export default function RefileDaysRoute() {
    return Benchmark ? (
        <Suspense fallback={null}>
            <Benchmark />
        </Suspense>
    ) : (
        <Redirect href="/" />
    );
}
