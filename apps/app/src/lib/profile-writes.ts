import type { PushRow } from "@outlayr/backend/confect/sync";
import { api } from "@outlayr/backend/convex/_generated/api";

import { categoryPush, seededCategories } from "./category-writes";
import { convexClient } from "./convex";
import { settingsRows, webDeviceId } from "./ledger-write";
import type { LedgerProfile } from "./profile-registry";
import { answerOrThrow } from "./sync-answer";
import { recordSuperseded } from "./sync-status";

export interface ProfileIdentity {
    color: string | null;
    emoji: string | null;
    icon: string | null;
}

type ProfileRow = Extract<PushRow, { table: "profiles" }>;

const pushProfileRow = async (row: ProfileRow) => {
    const args = { deviceId: webDeviceId(), rows: [row], sentAt: Date.now() };
    const pushed = await convexClient().mutation(api.sync.pushV2, args);
    recordSuperseded(answerOrThrow(pushed).superseded ?? 0);
};

const pushProfileRows = async (profileId: string, rows: PushRow[]) => {
    const args = { deviceId: webDeviceId(), profileId, rows, sentAt: Date.now() };
    const pushed = await convexClient().mutation(api.sync.pushV2, args);
    recordSuperseded(answerOrThrow(pushed).superseded ?? 0);
};

const fieldsOf = (
    profile: Pick<
        LedgerProfile,
        "customColor" | "dateCreated" | "emoji" | "icon" | "imageColor" | "imageKey" | "name" | "sortOrder"
    >
) => ({
    customColor: profile.customColor,
    dateCreated: profile.dateCreated,
    emoji: profile.emoji,
    icon: profile.icon,
    imageColor: profile.imageColor,
    imageKey: profile.imageKey,
    name: profile.name,
    sortOrder: profile.sortOrder,
});

export async function createProfile(
    profiles: readonly LedgerProfile[],
    input: {
        categoryLabel: (preset: string) => string;
        currency: string;
        homeTimeZone: string | null;
        identity: ProfileIdentity;
        name: string;
    }
) {
    const now = Date.now();
    const id = crypto.randomUUID();
    const sortOrder = Math.max(-1, ...profiles.map((profile) => profile.sortOrder)) + 1;
    await pushProfileRows(id, [
        ...settingsRows(
            {
                currency: input.currency,
                currencyChosen: "true",
                // A new profile counts days where its owner does; no browser claims a zone for a profile.
                ...(input.homeTimeZone !== null && { homeTimeZone: input.homeTimeZone }),
            },
            now
        ),
        ...seededCategories(input.categoryLabel, now).map((row) => categoryPush(row)),
    ]);
    await pushProfileRow({
        deletedAt: null,
        fields: {
            customColor: input.identity.color,
            dateCreated: now,
            emoji: input.identity.emoji,
            icon: input.identity.icon,
            imageColor: null,
            imageKey: null,
            name: input.name,
            sortOrder,
        },
        localId: id,
        restoredAt: null,
        table: "profiles",
        updatedAt: now,
    });
    return id;
}

const keepsPhoto = (identity: ProfileIdentity) => identity.emoji === null && identity.icon === null;

export async function saveProfile(profile: LedgerProfile, input: { identity: ProfileIdentity; name: string }) {
    const now = Date.now();
    const keepPhoto = keepsPhoto(input.identity);
    await pushProfileRow({
        deletedAt: null,
        fields: {
            ...fieldsOf(profile),
            customColor: input.identity.color,
            emoji: input.identity.emoji,
            icon: input.identity.icon,
            imageColor: keepPhoto ? profile.imageColor : null,
            imageKey: keepPhoto ? profile.imageKey : null,
            name: input.name,
        },
        localId: profile.id,
        restoredAt: null,
        table: "profiles",
        updatedAt: now,
    });
}

export async function deleteProfile(profile: LedgerProfile) {
    const now = Date.now();
    await pushProfileRow({
        deletedAt: now,
        fields: fieldsOf(profile),
        localId: profile.id,
        restoredAt: null,
        table: "profiles",
        updatedAt: now,
    });
}
