import { api } from "@outlayr/backend/convex/_generated/api";
import type { DbClient } from "@tanstack/react-db";
import { ConvexError } from "convex/values";

import { IMPORTED_KEY } from "./app-import/extras";
import { forgetBarCounts } from "./bar-counts";
import { convexClient } from "./convex";
import { hasJobs, hearErasure, isErasing, isMark, markErasure, noteErased } from "./erasure-mark";
import { ledgerCommitter } from "./ledger-committer";
import { ledgerBooks, ledgerSync } from "./ledger-db";
import { HISTORY_COOKIE } from "./ledger-history";
import { clearLedgerCopy } from "./ledger-vault";
import { profileOf } from "./ledger-write";
import { ONBOARDING_KEY } from "./onboarding";
import { parseProfileId } from "./profile";
import { noteProfileDeleted } from "./profile-loss";
import { removeProfileAndSwitch, switchToProfile } from "./profile-switch";
import { reviveProfile } from "./profile-writes";
import { answerOrThrow } from "./sync-answer";
import { forgetProfileUnsent } from "./unsent";

const CLOCK_TIMEOUT_MS = 10_000;
const ERASE_TIMEOUT_MS = 30_000;
const NEXT_LOOK_MS = 1000;
const PROFILE_ID_LENGTH = 36;

const NO_ANSWER = "unanswered";

const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
    });

const within = <Answer>(answer: Promise<Answer>, ms: number) =>
    Promise.race([answer, sleep(ms).then((): typeof NO_ANSWER => NO_ANSWER)]);

let hasAsked = false;
/** The moment a request nobody answered went by. Asked again, it must not reach what was written since. */
let unansweredBefore: number | null = null;
/** The dialog that asked is still up, so nothing new can be typed here. */
let isAsking = false;

export const stopAsking = () => {
    isAsking = false;
};

/** The dialog closed, so the next request is a new one. */
export const endRequest = () => {
    unansweredBefore = null;
};

const isDialogUp = () => isAsking;

/**
 * Asks the server to erase everything the person has, and answers the moment it goes by. `unanswered` is not a no: the
 * request can still get through, and then the server finishes by itself.
 */
export async function startErasure(
    userId: string,
    starters: { id: string; name: string }[]
): Promise<number | "refused" | typeof NO_ANSWER> {
    const client = convexClient();
    isAsking = true;
    let at: number | typeof NO_ANSWER;
    try {
        // Convex runs one page's mutations in order, so what this one had sent is in before the moment is taken.
        const before =
            unansweredBefore ?? (await within(client.mutation(api.oriChats.serverTime, {}), CLOCK_TIMEOUT_MS));
        if (before === NO_ANSWER) {
            stopAsking();
            return "refused";
        }
        unansweredBefore = before;
        at = await within(client.mutation(api.dataErasure.erase, { before, starters, userId }), ERASE_TIMEOUT_MS);
    } catch {
        stopAsking();
        endRequest();
        return "refused";
    }
    if (at === NO_ANSWER) {
        stopAsking();
    } else {
        endRequest();
        hasAsked = true;
    }
    return at;
}

async function untilEmptied(userId: string, before: number) {
    for (;;) {
        try {
            // oxlint-disable-next-line no-await-in-loop -- each look waits on the one before it.
            const left = await convexClient().query(api.dataErasure.emptied, { before, userId });
            if (left !== null) {
                return;
            }
        } catch (error) {
            // Signed out, or someone else is signed in. Anything else can pass.
            if (error instanceof ConvexError) {
                throw error;
            }
        }
        // oxlint-disable-next-line no-await-in-loop -- as above.
        await sleep(NEXT_LOOK_MS);
    }
}

const TYPED_IN = "textarea, input:not([type=search], [type=checkbox], [type=radio], [type=range])";

function watchTyping() {
    const fields = new Set<HTMLInputElement | HTMLTextAreaElement>();
    const note = (target: EventTarget | null) => {
        if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && target.matches(TYPED_IN)) {
            fields.add(target);
        }
    };
    const onInput = (event: Event) => note(event.target);
    note(document.activeElement);
    document.addEventListener("input", onInput, true);
    return {
        isTyping: () =>
            document.querySelector('[role="dialog"], [role="alertdialog"]') !== null ||
            [...fields].some((field) => field.isConnected && field.value !== ""),
        stop: () => document.removeEventListener("input", onInput, true),
    };
}

/**
 * A reload must not drop what the person is writing since the erase, nor what they saved and the server lacks. Watches
 * from the moment the page hears of the erase, and `failedBefore` leaves out the saves that had failed by then.
 */
function watchPage(db: DbClient, userId: string) {
    const typing = watchTyping();
    const committer = ledgerCommitter(db, userId);
    // What a later erase holds back does not count either: it cannot be sent, so waiting for it would never end.
    const failed = () => committer.getSnapshot().failed - committer.heldBack();
    const failedBefore = failed();
    const isBusy = () => typing.isTyping() || hasJobs();
    return {
        release: committer.release,
        stop: typing.stop,
        untilQuiet: async () => {
            while (!isDialogUp()) {
                if (
                    !isBusy() &&
                    // oxlint-disable-next-line no-await-in-loop -- each look waits on the one before it.
                    (await committer.flushAll()) &&
                    failed() <= failedBefore &&
                    !isBusy()
                ) {
                    return;
                }
                // oxlint-disable-next-line no-await-in-loop -- as above.
                await sleep(NEXT_LOOK_MS);
            }
        },
    };
}

/** Whether the open profile holds something the server let in after the erase. */
async function isUsedSince(db: DbClient, profileId: string) {
    const nextSeq = await convexClient().query(api.sync.currentSeq, { profileId });
    await ledgerSync(db).reached(nextSeq - 1);
    const { appMeta: _settings, exchangeRates: _rates, ...tables } = ledgerBooks(db);
    return Object.values(tables).some((rows) => rows.some((row) => row.deletedAt === null));
}

/**
 * Takes what the browser holds about the ledgers that went. A key that names the person goes unless it is listed, so a
 * store added later is covered. Answers whether there was any.
 */
export function forgetErased(userId: string, goneProfiles: readonly string[]) {
    const isGone = (key: string) => {
        const profileId = parseProfileId(key.slice(-PROFILE_ID_LENGTH));
        return profileId === null || goneProfiles.includes(profileId);
    };
    let taken = "";
    const take = (goes: (key: string) => boolean) => {
        for (const key of Object.keys(localStorage).filter(goes)) {
            taken += localStorage.getItem(key) ?? "";
            localStorage.removeItem(key);
        }
    };
    try {
        take((key) => key.includes(userId) && !isMark(key) && !key.startsWith(ONBOARDING_KEY) && isGone(key));
        // Named by the import they belong to, which the history just taken lists.
        const imports = taken;
        take((key) => {
            const [name, recordId = "", profileId] = key.split(":");
            return (
                name === IMPORTED_KEY &&
                imports.includes(recordId) &&
                (profileId === undefined || goneProfiles.includes(profileId))
            );
        });
        for (const profileId of goneProfiles) {
            forgetProfileUnsent(profileId);
        }
    } catch {
        // Storage is off, so nothing was kept.
    }
    return taken !== "";
}

interface Follower {
    readonly categoryLabel: (preset: string) => string;
    readonly db: DbClient;
    /** What an erased profile is called when it stays. */
    readonly profileName: string;
    readonly userId: string;
}

const deletedProfiles = async () => {
    const page = await convexClient().query(api.sync.pullSinceV2, { cursor: 0, limit: 1000, tables: ["profiles"] });
    return answerOrThrow(page)
        .rows.filter((row) => row.deletedAt !== null)
        .map((row) => row.localId);
};

let target = 0;
/** The erase came while this page was open, so it still shows, or has in memory, what went. */
let isNews = false;
let following: Promise<void> | null = null;

/** The page is about to go, and nothing after this may run on it. */
const leaving = () => Promise.race<never>([]);

async function finish(
    at: number,
    { categoryLabel, db, profileName, userId }: Follower,
    untilQuiet: () => Promise<void>
) {
    const profileId = profileOf(db);
    let gone = await deletedProfiles();
    const isErasedHere = profileId !== null && gone.includes(profileId);
    if (isErasedHere || (profileId === null && isNews)) {
        await untilQuiet();
    }
    if (isErasedHere && (await isUsedSince(db, profileId))) {
        await reviveProfile(profileId, profileName, categoryLabel);
        gone = gone.filter((id) => id !== profileId);
    }
    const hadTraces = forgetErased(userId, gone);
    void window.cookieStore?.delete({ name: HISTORY_COOKIE, path: "/" }).catch(() => undefined);
    await Promise.all([forgetBarCounts(), clearLedgerCopy()]);
    markErasure(userId, at);
    if (profileId === null) {
        if (isNews || hadTraces) {
            if (hasAsked && window.location.pathname === "/settings/data") {
                noteErased();
            }
            // Another tab may have left the browser on a profile.
            await switchToProfile(null).catch(() => window.location.reload());
            return leaving();
        }
    } else if (gone.includes(profileId)) {
        noteProfileDeleted(profileId);
        await removeProfileAndSwitch(profileId);
        return leaving();
    } else if (isErasedHere) {
        window.location.reload();
        return leaving();
    }
}

async function follow(follower: Follower) {
    const page = watchPage(follower.db, follower.userId);
    let done = 0;
    try {
        // A later erase can come at any point, even while this one is cleaned up after.
        while (target > done) {
            const at = target;
            // oxlint-disable-next-line no-await-in-loop -- one erase at a time.
            await untilEmptied(follower.userId, at);
            if (target === at) {
                // oxlint-disable-next-line no-await-in-loop -- as above.
                await finish(at, follower, page.untilQuiet);
                done = at;
            }
        }
        // The page can hear of a later erase before anything here follows it.
        if (!isErasing()) {
            page.release();
        }
    } finally {
        page.stop();
    }
}

/**
 * Waits until the server has emptied the ledgers, then takes what this browser kept and starts the page over. Resolves
 * only if the page stays as it is.
 */
export function followErasure(at: number, cameWhileOpen: boolean, follower: Follower): Promise<void> {
    // Before the count of failed saves is taken: this can run ahead of the page's own note of the erase.
    hearErasure(at);
    target = Math.max(target, at);
    isNews ||= cameWhileOpen;
    following ??= follow(follower).finally(() => {
        following = null;
    });
    return following;
}
