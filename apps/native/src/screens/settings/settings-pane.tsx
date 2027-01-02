import { View } from "react-native";

import { useTranslation } from "@/i18n/context";
import { ColumnStack } from "@/navigation/column-stack";
import type { ColumnPage } from "@/navigation/column-stack";
import { PaneStackContext } from "@/navigation/page-router";
import type { PageParams } from "@/navigation/page-router";
import { useStackChrome } from "@/navigation/stack-chrome";

import { isPanePath, paneTarget } from "./pane-pages";

export interface PanePage {
    /** One per opening: a second search result on the same page opens it again, on its own row. */
    key: string;
    params?: PageParams;
    path: string;
}

/** An area has its title on its card, and takes the place of the one before it. */
const AREA = { animation: "none", headerShown: false } as const;

interface SettingsPaneProps {
    /** From the page with this key, and only while it is on top: an answer that took a while can come after it left. */
    onBack: (key: string, count: number) => void;
    onOpen: (path: string, params?: PageParams) => void;
    onReplace: (key: string, path: string, params?: PageParams) => void;
    pages: readonly PanePage[];
}

/** The area picked in the list, with the pages opened from it on top, each under the system's own header. */
export function SettingsPane({ onBack, onOpen, onReplace, pages }: SettingsPaneProps) {
    const t = useTranslation();
    const chrome = useStackChrome();
    const columns = pages.flatMap(({ key, params, path }, index): ColumnPage[] => {
        const target = paneTarget(path);
        if (target === undefined) {
            return [];
        }
        const { Page, titleKey } = target;
        const stack = {
            back: () => {
                if (index === 0) {
                    return false;
                }
                onBack(key, 1);
                return true;
            },
            push: (to: string, given?: PageParams) => {
                if (!isPanePath(to)) {
                    return false;
                }
                onOpen(to, given);
                return true;
            },
            replace: (to: string, given?: PageParams) => {
                if (!isPanePath(to)) {
                    return false;
                }
                onReplace(key, to, given);
                return true;
            },
        };
        const opened = titleKey === undefined ? chrome.pushed : chrome.titled(t(titleKey));
        if (index === 0) {
            // With no bar over it, Android would scroll the page through the clock.
            const content = (
                <PaneStackContext value={stack}>
                    <View className="android:bg-m3-surface android:pt-safe flex-1" collapsable={false}>
                        <Page />
                    </View>
                </PaneStackContext>
            );
            return [{ content, key, options: AREA, params }];
        }
        const content = (
            <PaneStackContext value={stack}>
                <Page />
            </PaneStackContext>
        );
        return [{ content, key, options: opened, params }];
    });
    return <ColumnStack onPop={onBack} pages={columns} />;
}
