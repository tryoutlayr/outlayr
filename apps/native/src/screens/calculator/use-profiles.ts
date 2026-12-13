import { useState } from "react";

import { loadCalculatorProfiles, updateCalculatorProfiles } from "@/data/calculator-profiles";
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
    useOnMount(() => {
        loadCalculatorProfiles()
            .then(setProfiles)
            .catch(() => setFailed(true));
    });

    async function save(profile: CalculatorProfile) {
        const next = await updateCalculatorProfiles((all) =>
            all.some(({ id }) => id === profile.id)
                ? all.map((held) => (held.id === profile.id ? profile : held))
                : [...all, profile]
        );
        setProfiles(next);
    }

    async function remove(id: string) {
        setProfiles(await updateCalculatorProfiles((all) => all.filter((profile) => profile.id !== id)));
    }

    return { failed, profiles, remove, save };
}
