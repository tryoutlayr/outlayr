import { SettingsScreen } from "@/components/settings/settings-screen";
import { profileView } from "@/domain/settings-profile";
import type { ProfileProbe } from "@/domain/settings-profile";
import { useLanguage, useTranslation } from "@/i18n/context";
import { ProfileCard } from "@/screens/settings/home/profile-row";

const noop = () => undefined;

const FREE: ProfileProbe = {
    account: { kind: "signed-in", user: { email: "alex@example.com", name: "Alex Medina" } },
    autologs: { cap: 10, used: 5 },
    paymentFailed: false,
    plan: "free",
    status: null,
    sync: {
        enabled: true,
        everythingSynced: true,
        heldByLimit: false,
        pending: 0,
        signedOut: false,
        syncedAt: new Date(2027, 0, 1),
    },
};

const PRO: ProfileProbe = {
    ...FREE,
    autologs: null,
    plan: "pro",
    status: { kind: "renews", on: new Date(2027, 1, 4) },
};

// The store and the server decide these, and a simulator can reach neither.
const STATES: readonly ProfileProbe[] = [
    { ...FREE, account: { kind: "signed-out" } },
    { ...FREE, account: { kind: "pending" } },
    FREE,
    PRO,
    { ...PRO, status: { kind: "trial", on: new Date(2027, 0, 7) } },
    { ...PRO, status: { kind: "ends", on: new Date(2027, 0, 4) } },
    { ...PRO, paymentFailed: true },
    { ...PRO, account: { kind: "signed-out" } },
    { ...PRO, sync: { ...PRO.sync, enabled: false } },
    { ...FREE, account: { kind: "signed-out" }, sync: { ...FREE.sync, signedOut: true } },
    { ...PRO, account: { kind: "signed-out" }, sync: { ...PRO.sync, signedOut: true } },
    { ...FREE, sync: { ...FREE.sync, heldByLimit: true } },
];

export default function SettingsHomeFixture() {
    const t = useTranslation();
    const { language } = useLanguage();
    return (
        <SettingsScreen gutter={16}>
            {STATES.map((probe, index) => (
                <ProfileCard key={index} onPress={noop} view={profileView(probe, t, language)} />
            ))}
        </SettingsScreen>
    );
}
