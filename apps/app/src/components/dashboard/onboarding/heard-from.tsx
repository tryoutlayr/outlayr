import AiChat02Icon from "@hugeicons/core-free-icons/AiChat02Icon";
import AppStoreIcon from "@hugeicons/core-free-icons/AppStoreIcon";
import InstagramIcon from "@hugeicons/core-free-icons/InstagramIcon";
import Linkedin01Icon from "@hugeicons/core-free-icons/Linkedin01Icon";
import Megaphone01Icon from "@hugeicons/core-free-icons/Megaphone01Icon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import NewTwitterIcon from "@hugeicons/core-free-icons/NewTwitterIcon";
import RedditIcon from "@hugeicons/core-free-icons/RedditIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import TiktokIcon from "@hugeicons/core-free-icons/TiktokIcon";
import UserMultipleIcon from "@hugeicons/core-free-icons/UserMultipleIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { captureConsented } from "@outlayr/shared/analytics";
import { HEARD_FROM_DETAIL_MAX, heardFromOrder, heardFromProperties } from "@outlayr/shared/heard-from";
import { useId, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { Pick } from "@/components/ui/pick";
import { TextField } from "@/components/ui/text-field";

const ICONS = {
    ai_assistant: AiChat02Icon,
    app_store: AppStoreIcon,
    friend: UserMultipleIcon,
    instagram: InstagramIcon,
    linkedin: Linkedin01Icon,
    meta_ad: Megaphone01Icon,
    other: MoreHorizontalIcon,
    reddit_hn: RedditIcon,
    search: Search01Icon,
    tiktok: TiktokIcon,
    x: NewTwitterIcon,
} as const;

type Source = keyof typeof ICONS;

export interface HeardFrom {
    detail: string;
    source: Source;
}

export function sendHeardFrom({ detail, source }: HeardFrom) {
    captureConsented("heard_from_answered", heardFromProperties(source, detail));
}

const sourceIcon = (source: Source) => <HugeiconsIcon className="size-4" icon={ICONS[source]} />;

const ROW = "border-app-rule flex min-h-11 items-center justify-between gap-3 border-t py-2";

export function HeardFromRows({ onChange, value }: { onChange: (next: HeardFrom) => void; value: HeardFrom | null }) {
    const { heardFrom } = useIntlayer("dashboard-onboarding").done;
    const [order] = useState(() => heardFromOrder());
    const labelId = useId();
    const options = order.map((source) => ({
        icon: sourceIcon(source),
        label: heardFrom.sources[source].value,
        value: source,
    }));
    return (
        <>
            <div className={ROW}>
                <dt className="text-app-label text-muted-foreground" id={labelId}>
                    {heardFrom.label}
                </dt>
                <dd>
                    <Pick
                        align="end"
                        className="w-auto min-w-40"
                        contentClassName="max-lg:[&_input]:text-app-field!"
                        labelledBy={labelId}
                        onPick={(next) => {
                            const source = order.find((item) => item === next);
                            if (source !== undefined) {
                                onChange({ detail: value?.detail ?? "", source });
                            }
                        }}
                        options={options}
                        placeholder={heardFrom.choose.value}
                        value={value?.source ?? null}
                    />
                </dd>
            </div>
            {value?.source === "other" ? (
                <div className={`${ROW} py-2`}>
                    <div className="min-w-0 flex-1">
                        <TextField
                            aria-label={heardFrom.where.value}
                            autoFocus
                            label={heardFrom.where}
                            maxLength={HEARD_FROM_DETAIL_MAX}
                            onChange={(event) => onChange({ ...value, detail: event.target.value })}
                            value={value.detail}
                        />
                    </div>
                </div>
            ) : null}
        </>
    );
}
