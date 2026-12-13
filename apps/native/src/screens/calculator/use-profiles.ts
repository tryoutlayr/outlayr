import { useRef, useState } from "react";

import { loadCalculatorProfiles, saveCalculatorProfiles } from "@/data/calculator-profiles";
import type { CalculatorProfile } from "@/data/calculator-profiles";
import { useOnMount } from "@/lib/lifecycle";

interface ProfilesState {
    failed: boolean;
    profiles: readonly CalculatorProfile[] | null;
    remove: (id: string) => Promise<void>;
    save: (profile: CalculatorProfile) => Promise<void>;
}

export function useCalculatorProfiles(): ProfilesState {
    const [profiles, setProfiles] = useState<readonly CalculatorProfile[] | null>(null);
    const [failed, setFailed] = useState(false);
    const committed = useRef<readonly CalculatorProfile[]>([]);
    const ready = useRef(false);
    const loading = useRef<Promise<void> | null>(null);

    useOnMount(() => {
        let live = true;
        loading.current = loadCalculatorProfiles()
            .then((loaded) => {
                if (!live) {
                    return;
                }
                committed.current = loaded;
                ready.current = true;
                setProfiles(loaded);
            })
            .catch(() => {
                if (live) {
                    setFailed(true);
                }
            });
        return () => {
            live = false;
        };
    });

    async function whenReady() {
        await loading.current;
        if (!ready.current) {
            throw new Error("Payment profiles could not be loaded");
        }
    }

    async function write(next: readonly CalculatorProfile[]) {
        await saveCalculatorProfiles([...next]);
        committed.current = next;
        setProfiles(next);
    }

    async function save(profile: CalculatorProfile) {
        await whenReady();
        const before = committed.current;
        const exists = before.some((held) => held.id === profile.id);
        await write(exists ? before.map((held) => (held.id === profile.id ? profile : held)) : [...before, profile]);
    }

    async function remove(id: string) {
        await whenReady();
        await write(committed.current.filter((profile) => profile.id !== id));
    }

    return { failed, profiles, remove, save };
}
