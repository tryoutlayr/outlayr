import type { SiteLocale } from "@outlayr/shared/i18n";
import { APP_STORE_URL, PLAY_STORE_URL } from "@outlayr/shared/urls";

import { useCopy, useLocale } from "@/lib/copy";
import { appStoreUrl, playStoreUrl } from "@/lib/download";

const APP_STORE_BADGE = {
    en: "/badges/app-store.svg",
    de: "/badges/app-store-de.svg",
    es: "/badges/app-store-es.svg",
    fr: "/badges/app-store-fr.svg",
    it: "/badges/app-store-it.svg",
    ja: "/badges/app-store-ja.svg",
    ko: "/badges/app-store-ko.svg",
    nl: "/badges/app-store-nl.svg",
    pt: "/badges/app-store-pt.svg",
} as const satisfies Record<SiteLocale, string>;

const GOOGLE_PLAY_BADGE = {
    en: "/badges/google-play",
    de: "/badges/google-play-de",
    es: "/badges/google-play-es",
    fr: "/badges/google-play-fr",
    it: "/badges/google-play-it",
    ja: "/badges/google-play-ja",
    ko: "/badges/google-play-ko",
    nl: "/badges/google-play-nl",
    pt: "/badges/google-play-pt",
} as const satisfies Record<SiteLocale, string>;

type Placement = "ad" | "answer" | "closing" | "dialog" | "hero" | "intro" | "invite" | "pricing" | "story";

const HEIGHT = { lg: "h-13", md: "h-12", sm: "h-11" } as const;

interface StoreBadgesProps {
    placement: Placement;
    size?: keyof typeof HEIGHT;
    lead?: "app-store" | "google-play";
    platform?: "android" | "ios";
    search?: string;
}

export function StoreBadges({ lead = "google-play", placement, platform, search, size = "md" }: StoreBadgesProps) {
    const { badges } = useCopy("site");
    const { locale } = useLocale();
    const googlePlay = GOOGLE_PLAY_BADGE[locale];
    const loading =
        placement === "ad" || placement === "hero" || placement === "intro" || placement === "invite"
            ? "eager"
            : "lazy";
    const height = `${HEIGHT[size]} w-auto`;
    const query = search === undefined ? null : new URLSearchParams(search);
    const googlePlayHref = query === null ? PLAY_STORE_URL : playStoreUrl(query);
    const appStoreHref = query === null ? APP_STORE_URL : appStoreUrl(query);
    const googlePlayBadge = (
        <a
            className="fluid shrink-0 hover:-translate-y-0.5 active:translate-y-px"
            href={googlePlayHref}
            data-placement={placement}
            data-track="google_play_badge_clicked"
        >
            <img
                alt={badges.googlePlay}
                className={height}
                height={96}
                loading={loading}
                src={`${googlePlay}-2x.webp`}
                srcSet={`${googlePlay}-2x.webp 2x, ${googlePlay}-3x.webp 3x`}
                width={322}
            />
        </a>
    );
    const appStoreBadge = (
        <a
            className="fluid shrink-0 hover:-translate-y-0.5 active:translate-y-px"
            href={appStoreHref}
            data-placement={placement}
            data-track="app_store_badge_clicked"
        >
            <img
                alt={badges.appStore}
                className={height}
                height={40}
                loading={loading}
                src={APP_STORE_BADGE[locale]}
                width={120}
            />
        </a>
    );
    const shownGooglePlay = platform === "ios" ? null : googlePlayBadge;
    const shownAppStore = platform === "android" ? null : appStoreBadge;
    return (
        <div className="flex flex-wrap items-center gap-4">
            {lead === "app-store" ? shownAppStore : shownGooglePlay}
            {lead === "app-store" ? shownGooglePlay : shownAppStore}
        </div>
    );
}
