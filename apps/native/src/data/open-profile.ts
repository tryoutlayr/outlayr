import { activeProfileId } from "@/lib/active-profile";
import { useJoinedProfiles } from "@/lib/joined-profiles";

import { useProfiles } from "./profiles";

/** The profile whose ledger is open. Null in Personal, and for a profile this device cannot place. */
export function useOpenProfile(): { joined: boolean; name: string } | null {
    const own = useProfiles();
    const joined = useJoinedProfiles();
    const id = activeProfileId();
    const mine = own.find((profile) => profile.id === id);
    if (mine) {
        return { joined: false, name: mine.name };
    }
    const shared = joined.find((profile) => profile.profileId === id);
    return shared ? { joined: true, name: shared.look.name } : null;
}
