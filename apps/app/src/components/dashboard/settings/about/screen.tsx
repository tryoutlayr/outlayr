import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { SITE_URL } from "@outlayr/shared/urls";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Suspense, lazy } from "react";
import { useIntlayer } from "react-intlayer";

import { instantStatusText, useInstantSetting } from "@/components/dashboard/settings/instant-save";
import { flowMotion } from "@/components/ui/flow-motion";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { metaFlag, useMeta } from "@/lib/ledger-settings";

import packageJson from "../../../../../../native/package.json";
import { SectionHead, SettingRow, SettingsSection } from "../parts";
import { SuggestButton } from "./suggest";
import type { ABOUT_TABS } from "./tabs";

const LicensesTab = lazy(() => import("./licenses").then((module) => ({ default: module.LicensesTab })));

type AboutTab = (typeof ABOUT_TABS)[number];

const X_PROFILE = "https://x.com/tryoutlayr";
const OUTLAYR_REPO = "https://github.com/tryoutlayr/outlayr";
const DIME_REPO = "https://github.com/rafsoh/dimeApp";
const GPL_LINK = "https://www.gnu.org/licenses/gpl-3.0.html";

const ROW =
    "border-app-rule hover:bg-app-hover focus-visible:ring-app-tint/25 text-app-body text-app-ink focus-visible:bg-app-hover flex min-h-11 w-full items-center gap-2 py-3 text-left font-medium outline-none focus-visible:ring-2";

async function copyText(value: string) {
    try {
        await navigator.clipboard.writeText(value);
        return true;
    } catch {
        return false;
    }
}

function ExternalRow({
    field,
    first = false,
    href,
    label,
}: {
    field?: string;
    first?: boolean;
    href: string;
    label: ReactNode;
}) {
    const row = (
        <a className={`${ROW} ${first ? "" : "border-t"}`} href={href} rel="noreferrer" target="_blank">
            <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
            <HugeiconsIcon icon={ArrowUpRight01Icon} className="text-app-muted size-4 shrink-0" />
        </a>
    );
    return field ? <div data-setting-field={field}>{row}</div> : row;
}

function ActionRow({
    external = false,
    field,
    first = false,
    label,
    onClick,
}: {
    external?: boolean;
    field?: string;
    first?: boolean;
    label: ReactNode;
    onClick: () => void;
}) {
    const row = (
        <button className={`${ROW} ${first ? "" : "border-t"}`} onClick={onClick} type="button">
            <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
            <HugeiconsIcon
                icon={external ? ArrowUpRight01Icon : ArrowRight01Icon}
                className="text-app-muted size-4 shrink-0"
            />
        </button>
    );
    return field ? <div data-setting-field={field}>{row}</div> : row;
}

function AboutTabView({ onLicenses }: { onLicenses: () => void }) {
    const copy = useIntlayer("dashboard-about");
    const inviteCopy = useIntlayer("dashboard-invite");
    const shareFailed = inviteCopy.copyFailed.value;
    const share = () => {
        if (navigator.canShare?.({ url: SITE_URL })) {
            void navigator.share({ url: SITE_URL }).catch(() => undefined);
            return;
        }
        void copyText(SITE_URL).then((ok) => {
            if (ok) {
                toast(copy.copied.value);
            } else {
                toast.error(shareFailed);
            }
        });
    };
    return (
        <>
            <SettingsSection
                action={
                    <span data-setting-field="about.version">{copy.version({ version: packageJson.version })}</span>
                }
                title="Outlayr"
            >
                <p className="text-app-body py-3">{copy.intro}</p>
                <div className="flex flex-col">
                    <ActionRow external field="about.share" first label={copy.share} onClick={share} />
                    <ExternalRow field="about.followX" href={X_PROFILE} label={copy.followX} />
                </div>
            </SettingsSection>
            <SettingsSection field="about.license" title={copy.licence}>
                <div className="text-app-label flex flex-col gap-2.5 py-3">
                    <p className="text-app-body">{copy.fork}</p>
                    <p className="text-app-muted">{copy.copyright}</p>
                    <p className="text-app-muted">{copy.warranty}</p>
                </div>
            </SettingsSection>
            <SettingsSection title={copy.links}>
                <div className="flex flex-col">
                    <ExternalRow first href={OUTLAYR_REPO} label={copy.outlayrRepo} />
                    <ExternalRow href={DIME_REPO} label={copy.dimeRepo} />
                    <ExternalRow href={GPL_LINK} label={copy.gplLink} />
                    <ActionRow label={copy.licenses} onClick={onLicenses} />
                </div>
            </SettingsSection>
        </>
    );
}

function LabFlag({
    fallback,
    field,
    hint,
    label,
    metaKey,
}: {
    fallback: boolean;
    field: string;
    hint: ReactNode;
    label: string;
    metaKey: string;
}) {
    const full = useIntlayer("dashboard-settings");
    const meta = useMeta();
    const instant = useInstantSetting(metaKey, String(metaFlag(meta, metaKey, fallback)));
    const status = instantStatusText(instant.status, full.frame.saving.value, full.frame.saved.value) ?? undefined;
    return (
        <SettingRow field={field} hint={hint} label={label} restoring={instant.restoring} status={status}>
            <Switch
                aria-label={label}
                checked={instant.value === "true"}
                data-setting-control=""
                onCheckedChange={(next) => instant.set(String(next))}
            />
        </SettingRow>
    );
}

function LabTab() {
    const about = useIntlayer("dashboard-about");
    const { lab } = useIntlayer("dashboard-settings");
    return (
        <div className="flex min-w-0 flex-col gap-6 max-sm:gap-5" data-setting-field="about.featureLab">
            <SettingsSection title={about.labAdding}>
                <LabFlag
                    fallback={false}
                    field="about.lab.confetti"
                    hint={lab.confettiNote}
                    label={lab.confetti.value}
                    metaKey="confetti"
                />
            </SettingsSection>
            <SettingsSection title={about.labBudgets}>
                <LabFlag
                    fallback
                    field="about.lab.budgetRows"
                    hint={lab.budgetRowsNote}
                    label={lab.budgetRows.value}
                    metaKey="budgetViewStyle"
                />
            </SettingsSection>
            <SettingsSection title={about.labLog}>
                <LabFlag
                    fallback={false}
                    field="about.lab.lineGraph"
                    hint={lab.experimental}
                    label={lab.lineGraph.value}
                    metaKey="logViewLineGraph"
                />
            </SettingsSection>
            <SettingsSection title={about.labRows}>
                <LabFlag
                    fallback={false}
                    field="about.lab.swapTime"
                    hint={lab.swapTimeNote}
                    label={lab.swapTime.value}
                    metaKey="swapTimeLabel"
                />
            </SettingsSection>
        </div>
    );
}

function LicensesFallback() {
    return (
        <div aria-hidden className="flex flex-col gap-4">
            <div className="bg-app-fill rounded-app-sm h-8 w-56" />
            <div className="flex flex-col">
                {[0, 1, 2, 3, 4, 5].map((row) => (
                    <div className="border-app-rule flex items-center gap-4 border-t py-3 first:border-t-0" key={row}>
                        <span className="bg-app-fill rounded-app-sm h-3.5 w-2/5" />
                        <span className="bg-app-fill rounded-app-sm ms-auto h-3 w-14" />
                        <span className="bg-app-fill rounded-app-sm h-3 w-16" />
                    </div>
                ))}
            </div>
        </div>
    );
}

export function AboutSettings() {
    const copy = useIntlayer("dashboard-about");
    const search: { tab?: AboutTab } = useSearch({ strict: false });
    const navigate = useNavigate();
    const tab = search.tab ?? "about";
    const open = (next: AboutTab) =>
        navigate({ replace: true, resetScroll: false, search: { tab: next }, to: "/settings/about" });
    return (
        <div className="flex min-w-0 flex-col gap-6 pb-8 max-sm:gap-5" ref={flowMotion}>
            <SectionHead action={tab === "about" ? <SuggestButton /> : undefined} title={copy.about} />
            <Tabs
                onValueChange={(next) => {
                    if (next !== null) {
                        open(next);
                    }
                }}
                value={tab}
            >
                <TabsList
                    aria-label={copy.about.value}
                    className="border-app-rule w-full justify-start border-b p-0 group-data-horizontal/tabs:h-10"
                    variant="line"
                >
                    <TabsTrigger className="h-10 flex-none px-3" value="about">
                        {copy.about}
                    </TabsTrigger>
                    <TabsTrigger className="h-10 flex-none px-3" value="licenses">
                        {copy.tabLicenses}
                    </TabsTrigger>
                    <TabsTrigger className="h-10 flex-none px-3" value="lab">
                        {copy.featureLab}
                    </TabsTrigger>
                </TabsList>
            </Tabs>
            <div className="flex min-w-0 flex-col gap-6 max-sm:gap-5" data-motion="dissolve" key={tab}>
                {tab === "about" ? <AboutTabView onLicenses={() => open("licenses")} /> : null}
                {tab === "licenses" ? (
                    <div className="flex min-w-0 flex-col" data-setting-field="about.licenses">
                        <Suspense fallback={<LicensesFallback />}>
                            <LicensesTab />
                        </Suspense>
                    </div>
                ) : null}
                {tab === "lab" ? <LabTab /> : null}
            </div>
        </div>
    );
}
