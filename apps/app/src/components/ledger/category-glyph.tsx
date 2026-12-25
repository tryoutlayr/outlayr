import Airplane01Icon from "@hugeicons/core-free-icons/Airplane01Icon";
import BankIcon from "@hugeicons/core-free-icons/BankIcon";
import Bone01Icon from "@hugeicons/core-free-icons/Bone01Icon";
import Briefcase01Icon from "@hugeicons/core-free-icons/Briefcase01Icon";
import Building01Icon from "@hugeicons/core-free-icons/Building01Icon";
import Bus01Icon from "@hugeicons/core-free-icons/Bus01Icon";
import Car01Icon from "@hugeicons/core-free-icons/Car01Icon";
import CashbackIcon from "@hugeicons/core-free-icons/CashbackIcon";
import ChartUpIcon from "@hugeicons/core-free-icons/ChartUpIcon";
import Coffee02Icon from "@hugeicons/core-free-icons/Coffee02Icon";
import Coins01Icon from "@hugeicons/core-free-icons/Coins01Icon";
import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import Dress01Icon from "@hugeicons/core-free-icons/Dress01Icon";
import Dumbbell01Icon from "@hugeicons/core-free-icons/Dumbbell01Icon";
import FilmRoll01Icon from "@hugeicons/core-free-icons/FilmRoll01Icon";
import FlashIcon from "@hugeicons/core-free-icons/FlashIcon";
import Fuel01Icon from "@hugeicons/core-free-icons/Fuel01Icon";
import GiftCardIcon from "@hugeicons/core-free-icons/GiftCardIcon";
import GiftIcon from "@hugeicons/core-free-icons/GiftIcon";
import HairDryerIcon from "@hugeicons/core-free-icons/HairDryerIcon";
import HealthIcon from "@hugeicons/core-free-icons/HealthIcon";
import Home01Icon from "@hugeicons/core-free-icons/Home01Icon";
import KidIcon from "@hugeicons/core-free-icons/KidIcon";
import LaptopIcon from "@hugeicons/core-free-icons/LaptopIcon";
import MoneyBag01Icon from "@hugeicons/core-free-icons/MoneyBag01Icon";
import MoneyReceive01Icon from "@hugeicons/core-free-icons/MoneyReceive01Icon";
import FALLBACK_ICON from "@hugeicons/core-free-icons/MoreHorizontalCircle01Icon";
import Mortarboard01Icon from "@hugeicons/core-free-icons/Mortarboard01Icon";
import PercentCircleIcon from "@hugeicons/core-free-icons/PercentCircleIcon";
import RepeatIcon from "@hugeicons/core-free-icons/RepeatIcon";
import Restaurant01Icon from "@hugeicons/core-free-icons/Restaurant01Icon";
import SafeIcon from "@hugeicons/core-free-icons/SafeIcon";
import Shield01Icon from "@hugeicons/core-free-icons/Shield01Icon";
import ShoppingBag01Icon from "@hugeicons/core-free-icons/ShoppingBag01Icon";
import ShoppingCart01Icon from "@hugeicons/core-free-icons/ShoppingCart01Icon";
import Sofa01Icon from "@hugeicons/core-free-icons/Sofa01Icon";
import Target01Icon from "@hugeicons/core-free-icons/Target01Icon";
import TaxesIcon from "@hugeicons/core-free-icons/TaxesIcon";
import TipsIcon from "@hugeicons/core-free-icons/TipsIcon";
import Wallet01Icon from "@hugeicons/core-free-icons/Wallet01Icon";
import Wifi01Icon from "@hugeicons/core-free-icons/Wifi01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { useOnMount } from "@outlayr/shared/lifecycle";
import { createIsomorphicFn } from "@tanstack/react-start";
import { useRef, useState, useSyncExternalStore } from "react";
import type { ComponentProps } from "react";

import { CATEGORY_ICONS } from "./category-icons";

type Icons = ReadonlyMap<string, IconSvgElement>;

// The category presets and the account picker's icons, which nearly every ledger shows.
const COMMON_ICONS: Icons = new Map([
    ["Airplane01", Airplane01Icon],
    ["Bank", BankIcon],
    ["Bone01", Bone01Icon],
    ["Briefcase01", Briefcase01Icon],
    ["Building01", Building01Icon],
    ["Bus01", Bus01Icon],
    ["Car01", Car01Icon],
    ["Cashback", CashbackIcon],
    ["ChartUp", ChartUpIcon],
    ["Coffee02", Coffee02Icon],
    ["Coins01", Coins01Icon],
    ["CreditCard", CreditCardIcon],
    ["Dress01", Dress01Icon],
    ["Dumbbell01", Dumbbell01Icon],
    ["FilmRoll01", FilmRoll01Icon],
    ["Flash", FlashIcon],
    ["Fuel01", Fuel01Icon],
    ["Gift", GiftIcon],
    ["GiftCard", GiftCardIcon],
    ["HairDryer", HairDryerIcon],
    ["Health", HealthIcon],
    ["Home01", Home01Icon],
    ["Kid", KidIcon],
    ["Laptop", LaptopIcon],
    ["MoneyBag01", MoneyBag01Icon],
    ["MoneyReceive01", MoneyReceive01Icon],
    ["Mortarboard01", Mortarboard01Icon],
    ["PercentCircle", PercentCircleIcon],
    ["Repeat", RepeatIcon],
    ["Restaurant01", Restaurant01Icon],
    ["Safe", SafeIcon],
    ["Shield01", Shield01Icon],
    ["ShoppingBag01", ShoppingBag01Icon],
    ["ShoppingCart01", ShoppingCart01Icon],
    ["Sofa01", Sofa01Icon],
    ["Target01", Target01Icon],
    ["Taxes", TaxesIcon],
    ["Tips", TipsIcon],
    ["Wallet01", Wallet01Icon],
    ["Wifi01", Wifi01Icon],
]);

let fetched: Icons | undefined;
let request: Promise<boolean> | undefined;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

// The browser build drops the server half and its import, so the full set stays a chunk of its own.
const allIcons = createIsomorphicFn()
    .server((): Icons | undefined => CATEGORY_ICONS)
    .client((): Icons | undefined => fetched);

/** Answers whether the set arrived. A failure leaves every icon already on screen alone, and the next one retries. */
function fetchIcons() {
    request ??= import("./category-icons")
        .then((module) => {
            fetched = module.CATEGORY_ICONS;
            for (const listener of listeners) {
                listener();
            }
            return true;
        })
        .catch(() => {
            request = undefined;
            return false;
        });
    return request;
}

type GlyphProps = Omit<ComponentProps<typeof HugeiconsIcon>, "icon" | "ref"> & { name: string };

/** Hydration keeps the icon the server drew, so the full set is fetched only for one the browser must draw itself. */
function RareGlyph({ name, ...props }: GlyphProps) {
    const icons = useSyncExternalStore(subscribe, allIcons, allIcons);
    const drawn = useRef<SVGSVGElement>(null);
    const [failed, setFailed] = useState(false);
    useOnMount(() => {
        if (drawn.current?.childElementCount === 0) {
            void fetchIcons().then((arrived) => setFailed(!arrived));
        }
    });
    if (icons || failed) {
        return <HugeiconsIcon icon={icons?.get(name) ?? FALLBACK_ICON} {...props} />;
    }
    return (
        <svg
            className={props.className}
            // oxlint-disable-next-line react/no-danger -- Always empty: it only stops React clearing the server's icon
            dangerouslySetInnerHTML={{ __html: "" }}
            height={props.size}
            ref={drawn}
            suppressHydrationWarning
            width={props.size}
        />
    );
}

export function CategoryGlyph({ name, ...props }: Omit<GlyphProps, "name"> & { name: string | null }) {
    const icon = name ? COMMON_ICONS.get(name) : FALLBACK_ICON;
    if (icon || !name) {
        return <HugeiconsIcon icon={icon ?? FALLBACK_ICON} {...props} />;
    }
    return <RareGlyph key={name} name={name} {...props} />;
}
