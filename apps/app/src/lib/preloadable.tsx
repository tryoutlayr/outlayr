import { lazy, Suspense, useState } from "react";
import type { ComponentType } from "react";

/**
 * A lazy component whose code can load ahead of its first render. React holds a lazy component's fallback for
 * 300 ms even when its code is already here, so one that has loaded renders directly.
 */
export function preloadable<Props extends object>(
    load: () => Promise<ComponentType<Props>>,
    Waiting?: ComponentType<Props>
) {
    let ready: ComponentType<Props> | null = null;
    const Later = lazy(async () => ({ default: await load() }));
    function Preloadable(props: Props) {
        const [Ready] = useState(() => ready);
        return Ready ? (
            <Ready {...props} />
        ) : (
            <Suspense fallback={Waiting ? <Waiting {...props} /> : null}>
                <Later {...props} />
            </Suspense>
        );
    }
    const preload = async () => {
        ready = await load();
    };
    return [Preloadable, preload] as const;
}
