import { productNewsOnByDefault } from "@outlayr/shared/consent";
import { Redirect, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";

import { FirstRun } from "@/components/first-run";
import { ToggleRow } from "@/components/list/list-row";
import { productNewsChoice, productNewsCountryCode } from "@/domain/product-news";
import { useRegionCode } from "@/hooks/use-region-code";
import { useTranslation } from "@/i18n/context";
import { useOnUnmount } from "@/lib/lifecycle";
import { useProductNews } from "@/lib/product-news";
import { SILENT } from "@/state/atom-command";
import { setProductNewsCommand } from "@/state/product-news-commands";
import { useAtomAction } from "@/state/use-atom-action";

export function ProductNewsSignup() {
    const router = useRouter();
    const regionCode = useRegionCode();
    const productNews = useProductNews();
    const [saving, setSaving] = useState(false);
    const answering = useRef(false);
    const live = useRef(true);
    useOnUnmount(() => {
        live.current = false;
    });
    const save = useAtomAction(
        setProductNewsCommand,
        {
            onSettled: () => {
                if (!live.current) {
                    return;
                }
                if (router.canGoBack()) {
                    router.back();
                } else {
                    router.replace("/");
                }
            },
        },
        SILENT
    );

    if (productNews.kind === "loading") {
        return <View className="bg-fr-ground flex-1" />;
    }
    if (
        productNews.kind !== "ready" ||
        productNews.view.email === null ||
        (!saving && productNews.view.prompt !== "signup")
    ) {
        return <Redirect href="/" />;
    }

    const submit = (choice: "yes" | "no") => {
        if (answering.current) {
            return;
        }
        answering.current = true;
        setSaving(true);
        save({ choice, countryCode: productNewsCountryCode(regionCode), source: "signup" });
    };

    return (
        <ProductNewsSignupView
            busy={saving}
            email={productNews.view.email}
            initialOn={productNewsOnByDefault(regionCode)}
            onContinue={submit}
        />
    );
}

export function ProductNewsSignupView({
    busy = false,
    email,
    initialOn,
    onContinue,
}: {
    readonly busy?: boolean;
    readonly email: string;
    readonly initialOn: boolean;
    readonly onContinue: (choice: "yes" | "no") => void;
}) {
    const t = useTranslation();
    const [value, setValue] = useState(initialOn);

    return (
        <FirstRun
            action={{
                disabled: busy,
                label: t("productNews.ready.button"),
                onPress: () => onContinue(productNewsChoice(value)),
            }}
            body={email}
            layout="stage"
            ori={{ pose: "happy" }}
            title={t("productNews.ready.title")}
        >
            <View className="border-fr-rule border-t">
                <ToggleRow
                    detail={t("productNews.hint")}
                    icon="Mail01"
                    onValueChange={setValue}
                    title={t("productNews.switch.label")}
                    titleLines={2}
                    value={value}
                />
            </View>
        </FirstRun>
    );
}
