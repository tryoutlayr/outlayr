import SquareLock02Icon from "@hugeicons/core-free-icons/SquareLock02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";
import { Skeleton } from "skullet/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { LoadError, useKeptFailure } from "@/components/ui/load-error";
import { profileQuery } from "@/lib/account-state";

import { EmailDialog } from "./account";
import { SectionHead, SettingRow, SettingsSection } from "./parts";
import { SETTING_FIELD_IDS } from "./registry";

const PAGE = "flex min-w-0 flex-col gap-6 pb-8 max-sm:gap-5";

export function Email() {
    const copy = useIntlayer("dashboard-email");
    const { account, sections } = useIntlayer("dashboard-settings");
    const query = useQuery(profileQuery);
    const user = query.data;
    const firstLoad = useKeptFailure(query.error, query.isPending);
    const [changing, setChanging] = useState(false);
    const kinds = [
        { key: "signIn", label: copy.signIn },
        { key: "welcome", label: copy.welcome },
        { key: "billing", label: copy.billing },
    ];
    const email = user ? user.email.trim() : "";
    let hint: ReactNode;
    if (user !== undefined) {
        hint = user.emailVerified ? account.verified : <span className="text-app-warn">{account.unverified}</span>;
    }
    const changed = () => {
        toast.success(copy.changed.value);
    };
    return (
        <>
            <div className={PAGE}>
                <SectionHead title={sections.email} />
                <SettingsSection title={copy.address}>
                    {firstLoad.error !== null && user === undefined ? (
                        <LoadError
                            error={firstLoad.error}
                            kind="panel"
                            onRetry={() => query.refetch()}
                            retrying={firstLoad.retrying}
                            title={copy.loadFailed}
                        />
                    ) : (
                        <Skeleton loading={user === undefined}>
                            {user !== undefined && email === "" ? (
                                <div
                                    className="flex flex-col items-center gap-3 py-8 text-center"
                                    data-setting-field={SETTING_FIELD_IDS.emailAddress}
                                >
                                    <p className="text-app-body font-medium">{copy.noAddress}</p>
                                    <Button
                                        data-setting-control=""
                                        onClick={() => setChanging(true)}
                                        size="sm"
                                        variant="outline"
                                    >
                                        {account.change}
                                    </Button>
                                </div>
                            ) : (
                                <SettingRow
                                    field={SETTING_FIELD_IDS.emailAddress}
                                    hint={hint}
                                    label={<span className="ph-no-capture break-all">{email}</span>}
                                >
                                    {email === "" ? null : (
                                        <Button
                                            data-setting-control=""
                                            onClick={() => setChanging(true)}
                                            size="sm"
                                            variant="outline"
                                        >
                                            {account.change}
                                        </Button>
                                    )}
                                </SettingRow>
                            )}
                        </Skeleton>
                    )}
                </SettingsSection>
                {email === "" ? null : (
                    <SettingsSection field={SETTING_FIELD_IDS.emailAlwaysSent} title={copy.alwaysSent}>
                        {kinds.map(({ key, label }) => (
                            <SettingRow key={key} label={label}>
                                <HugeiconsIcon
                                    aria-hidden
                                    className="text-app-muted size-4 shrink-0"
                                    icon={SquareLock02Icon}
                                />
                            </SettingRow>
                        ))}
                    </SettingsSection>
                )}
            </div>
            <EmailDialog onChanged={changed} onClose={() => setChanging(false)} open={changing} />
        </>
    );
}
