import { referralParams } from "@outlayr/shared/referral";
import { chooseTheme, readTheme, subscribeTheme } from "@outlayr/shared/theme";
import { APP_STORE_URL, PLAY_STORE_URL } from "@outlayr/shared/urls";

import { campaignParams, campaignUrl } from "@/lib/campaign";
import { appStoreUrl, GET_APP_ID, isIpadAsMac, opensStore, playStoreUrl } from "@/lib/download";
import { startMotion } from "@/lib/motion";
import { track } from "@/lib/track";

const WATCHED_SECTIONS = ["top", "how", "features", "pricing"];

const onIpad = () => isIpadAsMac(navigator.userAgent, navigator.maxTouchPoints);

function openDialog(name: string) {
    for (const dialog of document.querySelectorAll<HTMLDialogElement>("dialog[open]")) {
        dialog.close();
    }
    document.querySelector<HTMLDialogElement>(`dialog[data-dialog="${name}"]`)?.showModal();
}

function onGetApp(event: MouseEvent, placement: string | undefined) {
    void track("get_app_clicked", { placement });
    const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
    if (modified || opensStore(navigator.userAgent)) {
        return;
    }
    event.preventDefault();
    if (onIpad()) {
        location.assign(appStoreUrl(new URLSearchParams(location.search)));
        return;
    }
    openDialog("get-app");
}

function isOutside(box: DOMRect, { clientX, clientY }: MouseEvent) {
    return clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom;
}

document.addEventListener("click", (event) => {
    const { target } = event;
    if (!(target instanceof Element)) {
        return;
    }
    const tracked = target.closest<HTMLElement>("[data-track]");
    if (tracked?.dataset.track) {
        void track(tracked.dataset.track, { placement: tracked.dataset.placement });
    }
    const getApp = target.closest<HTMLElement>("[data-get-app]");
    if (getApp) {
        onGetApp(event, getApp.dataset.getApp);
        return;
    }
    const opener = target.closest<HTMLElement>("[data-opens]");
    if (opener?.dataset.opens) {
        openDialog(opener.dataset.opens);
        return;
    }
    const dialog = target.closest("dialog");
    // A click on the backdrop targets the dialog itself.
    if (dialog && (target.closest("[data-close]") || isOutside(dialog.getBoundingClientRect(), event))) {
        dialog.close();
    }
    if (target.closest("[data-theme-toggle]")) {
        chooseTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
    }
});

const themeSelect = document.querySelector<HTMLSelectElement>("[data-theme-select]");

function showTheme() {
    if (themeSelect) {
        themeSelect.value = readTheme();
    }
}

themeSelect?.addEventListener("change", () => {
    const { value } = themeSelect;
    chooseTheme(value === "light" || value === "dark" ? value : "system");
});
subscribeTheme(showTheme);
showTheme();

const languageSelect = document.querySelector<HTMLSelectElement>("[data-language-select]");
languageSelect?.addEventListener("change", () => {
    const page = new URL(location.origin);
    page.pathname = languageSelect.value;
    location.assign(page);
});

function watchSections() {
    const links = document.querySelectorAll<HTMLElement>("[data-section]");
    if (links.length === 0) {
        return;
    }
    const observer = new IntersectionObserver(
        (entries) => {
            for (const { isIntersecting, target } of entries) {
                if (isIntersecting) {
                    for (const link of links) {
                        link.toggleAttribute("data-current", link.dataset.section === target.id);
                    }
                }
            }
        },
        { rootMargin: "-45% 0px -50% 0px" }
    );
    for (const id of WATCHED_SECTIONS) {
        const section = document.querySelector(`#${id}`);
        if (section) {
            observer.observe(section);
        }
    }
}

// The app keeps its own cookie choice, so a referral the tag hasn't stored yet travels in the sign-in link.
function carryReferral() {
    const referral = referralParams();
    if (referral.size === 0) {
        return;
    }
    for (const link of document.querySelectorAll<HTMLAnchorElement>("a[data-carry-referral]")) {
        const url = new URL(link.href);
        for (const [key, value] of referral) {
            url.searchParams.set(key, value);
        }
        link.href = url.href;
    }
}

// An ad can land on any page; without this its campaign is lost to the CTA's own utm or a bare store link.
function carryCampaign() {
    const campaign = campaignParams(new URLSearchParams(location.search));
    if (campaign.size === 0) {
        return;
    }
    for (const link of document.querySelectorAll<HTMLAnchorElement>("a[href]")) {
        if (!URL.canParse(link.href)) {
            continue;
        }
        const href = campaignUrl(new URL(link.href), location.origin, campaign, link.dataset);
        if (href !== null) {
            link.href = href;
        }
    }
    for (const link of document.querySelectorAll<HTMLAnchorElement>(`a[href="${PLAY_STORE_URL}"]`)) {
        link.href = playStoreUrl(campaign);
    }
    for (const link of document.querySelectorAll<HTMLAnchorElement>(`a[href="${APP_STORE_URL}"]`)) {
        link.href = appStoreUrl(campaign);
    }
}

if (location.hash === `#${GET_APP_ID}` && onIpad()) {
    location.replace(appStoreUrl(new URLSearchParams(location.search)));
}
startMotion();
watchSections();
carryReferral();
carryCampaign();

const whenIdle = window.requestIdleCallback ?? window.setTimeout;
whenIdle(() => import("./analytics"));
// Some visits load the page in a hidden cross-origin iframe, where Chrome denies registering tools.
if (document.modelContext && window === window.top) {
    void import("./webmcp");
}
