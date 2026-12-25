import { loadData, Skia } from "@shopify/react-native-skia";
import type { SkImage } from "@shopify/react-native-skia";
import { useSyncExternalStore } from "react";

import oriDark from "@/assets/images/ori/voice-dark.webp";
import oriLight from "@/assets/images/ori/voice-light.webp";
import { useMirror } from "@/lib/lifecycle";
import { useIsDark } from "@/theme/use-is-dark";

type Source = typeof oriDark;

const atlases = new Map<Source, SkImage | "loading">();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function loaded(source: Source): SkImage | null {
    const atlas = atlases.get(source);
    return atlas === undefined || atlas === "loading" ? null : atlas;
}

async function load(source: Source) {
    if (atlases.has(source)) {
        return;
    }
    atlases.set(source, "loading");
    try {
        const atlas = await loadData(source, (data) => Skia.Image.MakeImageFromEncoded(data));
        if (atlas === null) {
            atlases.delete(source);
        } else {
            atlases.set(source, atlas);
        }
    } catch {
        atlases.delete(source);
    }
    for (const listener of listeners) {
        listener();
    }
}

/**
 * Ori's frames, still encoded, and null until they are read. Kept for the next screen that shows her, since reading
 * them again takes longer than her trip out of the + button. When the theme changes, the old ones stay up until then.
 */
export function useOriAtlas(): SkImage | null {
    const [source, other] = useIsDark() ? [oriDark, oriLight] : [oriLight, oriDark];
    useMirror([source], () => {
        void load(source);
        return undefined;
    });
    return useSyncExternalStore(subscribe, () => loaded(source) ?? loaded(other));
}
