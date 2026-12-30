import { Meta } from "./app-meta-core";
import { profileRegistry } from "./profile-registry";

/** Accounts whose person erased everything here, and whose server copy is not known to be gone. */
export const owedErasers = () =>
    Meta.getSync(profileRegistry(), "oriChatErasures")
        .filter(({ everything }) => everything === true)
        .map(({ userId }) => userId);
