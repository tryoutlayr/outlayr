import * as Cause from "effect/Cause";
import { useRef, useState } from "react";

import { withPhoto } from "@/components/identity-picker-shared";
import type { IdentityPickerContentProps, IdentitySelection } from "@/components/identity-picker-shared";
import { useLinkLogo } from "@/components/use-link-logo";
import { categoryIconLabelKey } from "@/domain/category-icon-catalog";
import type { useTranslation } from "@/i18n/context";
import type { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import type { AtomCommand } from "@/state/atom-command";
import { useAtomAction } from "@/state/use-atom-action";

export function useIdentityPickerActions<E>(
    { value, onChange, onLinkedWebsite }: Pick<IdentityPickerContentProps, "value" | "onChange" | "onLinkedWebsite">,
    command: AtomCommand<IdentitySelection, IdentitySelection | null, E>,
    t: ReturnType<typeof useTranslation>,
    haptics: ReturnType<typeof useHaptics>
) {
    const [photoFailed, setPhotoFailed] = useState(false);
    const labelFor = (key: string) => {
        const labelKey = categoryIconLabelKey(key);
        return labelKey === undefined ? "" : t(labelKey);
    };

    const link = useLinkLogo((logo) => {
        onChange(withPhoto(value, logo.photoUri, logo.hue === null ? [] : [logo.hue]));
        onLinkedWebsite?.(logo);
    });

    const pickColor = (color: string) => {
        haptics("selection");
        onChange({ ...value, color });
    };

    const picking = useRef(false);
    const pickFromLibrary = useAtomAction(
        command,
        {
            onFailure: (cause) => {
                console.error("Failed to pick a photo", Cause.squash(cause));
                setPhotoFailed(true);
            },
            onSettled: () => {
                picking.current = false;
            },
            onSuccess: (next) => {
                if (next != null) {
                    link.drop();
                    onChange(next);
                }
            },
        },
        SILENT
    );

    // A rejected launch (revoked permission, host torn down) looks like a missed tap, so it is said out loud,
    // inline under the well: the sheet covers the toast viewport, and an alert would be a second modal.
    const pickPhoto = () => {
        if (picking.current) {
            return;
        }
        picking.current = true;
        setPhotoFailed(false);
        pickFromLibrary(value);
    };

    return { labelFor, link, photoFailed, pickColor, pickPhoto };
}
