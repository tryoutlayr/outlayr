import SquareLock02Icon from "@hugeicons/core-free-icons/SquareLock02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLoaderData } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";
import { Skeleton } from "skullet/react";

import { Button } from "@/components/ui/button";
import { flowMotion } from "@/components/ui/flow-motion";
import { LoadError, useKeptFailure } from "@/components/ui/load-error";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { profileQuery } from "@/lib/account-state";
import { cacheProductNewsChoice, countryCodeOf, productNewsQuery, saveProductNews } from "@/lib/product-news";
import type { ProductNews, ProductNewsChoice } from "@/lib/product-news";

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
            <div className={PAGE} ref={flowMotion}>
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
                <ProductNewsSetting />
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

function ProductNewsSetting() {
    const copy = useIntlayer("dashboard-email");
    const { frame } = useIntlayer("dashboard-settings");
    const query = useQuery(productNewsQuery);
    const queryClient = useQueryClient();
    const { country } = useLoaderData({ from: "__root__" });
    const save = useMutation<null, Error, ProductNewsChoice, { previous: ProductNews | undefined }>({
        mutationFn: (choice: ProductNewsChoice) =>
            saveProductNews({ choice, countryCode: countryCodeOf(country), source: "settings" }),
        onError: (_error, choice, context) => {
            const current = queryClient.getQueryData<ProductNews>(productNewsQuery.queryKey);
            if (current?.choice === choice && context?.previous !== undefined) {
                queryClient.setQueryData(productNewsQuery.queryKey, context.previous);
            }
            toast.error(frame.saveFailedRestored.value, {
                action: {
                    label: frame.retry.value,
                    onAction: () => {
                        save.mutate(choice);
                    },
                },
                duration: 10_000,
            });
        },
        onMutate: (choice) => {
            const previous = queryClient.getQueryData<ProductNews>(productNewsQuery.queryKey);
            cacheProductNewsChoice(queryClient, choice);
            return { previous };
        },
    });
    const news = query.data;
    if (!news?.available || !news.email) {
        return null;
    }
    return (
        <SettingsSection title={copy.optional}>
            <SettingRow field={SETTING_FIELD_IDS.emailProductNews} hint={copy.productNewsHint} label={copy.productNews}>
                <Switch
                    aria-label={copy.productNews.value}
                    checked={news.choice === "yes"}
                    data-setting-control=""
                    onCheckedChange={(next) => {
                        save.mutate(next ? "yes" : "no");
                    }}
                />
            </SettingRow>
        </SettingsSection>
    );
}
