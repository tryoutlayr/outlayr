import { errorCode } from "./error-ref";

export type ProfileLossCode = "NOT_PROFILE_MEMBER" | "PROFILE_DELETED";

export function profileLossCode(error: Error): ProfileLossCode | null {
    const code = errorCode(error);
    return code === "NOT_PROFILE_MEMBER" || code === "PROFILE_DELETED" ? code : null;
}

const LOST_NOTICE = "outlayr-profile-lost";
const DELETED_NOTICE = "outlayr-profile-deleted";

const storage = () => {
    try {
        return sessionStorage;
    } catch {
        return null;
    }
};

export function noteProfileLost() {
    storage()?.setItem(LOST_NOTICE, "1");
}

export function takeProfileLost() {
    const store = storage();
    if (store === null) {
        return false;
    }
    const lost = store.getItem(LOST_NOTICE) !== null;
    store.removeItem(LOST_NOTICE);
    return lost;
}

export function noteProfileDeleted(profileId: string) {
    storage()?.setItem(DELETED_NOTICE, profileId);
}

export function takeDeletedProfile(profileId: string | null): string | null {
    const store = storage();
    if (store === null) {
        return null;
    }
    const deleted = store.getItem(DELETED_NOTICE);
    if (deleted === null || (profileId !== null && deleted !== profileId)) {
        return null;
    }
    store.removeItem(DELETED_NOTICE);
    return deleted;
}
