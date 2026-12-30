import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import { useState } from "react";
import type { ReactNode } from "react";
import { Alert } from "react-native";

import type { SavedNotice } from "@/components/ori/ori-saved-slip";
import type { TodayProps } from "@/components/ori/ori-today";
import { useDatabase } from "@/contexts/local-data-context";
import { useNow } from "@/data/use-now";
import { useOriToday } from "@/data/use-ori-today";
import type { OriAbout } from "@/domain/ori-open";
import type { OriToday } from "@/domain/ori-today";
import { useTranslation } from "@/i18n/context";
import { useLayoutMirror, useMirror, useTimers } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";
import { voidFlowCommand } from "@/state/entry-commands";
import { dismissToday, saveToday, TodayStale, undoToday } from "@/state/ori-today";
import { useAtomCommand } from "@/state/use-atom-command";

// The queries read synchronously on mount. Publish their first complete snapshot without remounting the stage.
function TodayReader({ about, publish }: { about?: OriAbout; publish: (result: OriToday) => void }) {
    const result = useOriToday(useDatabase(), useNow(), about);
    useLayoutMirror([result], ([read]) => {
        publish(read);
        return undefined;
    });
    return null;
}

interface Saving {
    hold: () => boolean;
    release: () => void;
    say: (notice: SavedNotice) => void;
    slip: unknown;
}

/** What matters today, or what the notification was about, and what can be done about it from here. */
export function useOriNews(from: OriAbout | undefined, { hold, release, say, slip }: Saving) {
    const db = useDatabase();
    const t = useTranslation();
    const haptics = useHaptics();
    const timers = useTimers();
    const runFlow = useAtomCommand(voidFlowCommand);
    const [about, setAbout] = useState(from);
    const [result, setResult] = useState<OriToday | null>(null);
    const [reader, setReader] = useState<ReactNode>(null);
    const [revision, refresh] = useState(0);
    useMirror([revision, about], ([key]) =>
        timers.frame(() => setReader(<TodayReader about={about} key={key} publish={setResult} />))
    );

    const change = (write: Effect.Effect<unknown, Error>) => {
        if (!hold()) {
            return;
        }
        void runFlow(
            write.pipe(
                Effect.tap(() => Effect.sync(() => haptics("success"))),
                Effect.catchCause((cause) =>
                    Effect.sync(() => {
                        if (Cause.squash(cause) instanceof TodayStale) {
                            refresh((value) => value + 1);
                            return;
                        }
                        haptics("error");
                        Alert.alert(t("voice.plan.failed.title"), t("voice.plan.failed.body"));
                    })
                ),
                Effect.ensuring(Effect.sync(release))
            )
        );
    };

    const today: TodayProps = {
        mathOpen: about?.kind === "short",
        noticeShown: slip !== null,
        onChange: (next, title) =>
            change(
                saveToday(db, next).pipe(
                    Effect.tap((changes) =>
                        Effect.sync(() =>
                            say({
                                onClosed: () => undefined,
                                onUndo: () => change(undoToday(db, changes)),
                                title,
                            })
                        )
                    )
                )
            ),
        onDismiss: (dismiss) =>
            change(
                dismissToday(db, dismiss).pipe(
                    Effect.tap(() =>
                        Effect.sync(() => {
                            if (result?.kind === "matters" && result.matters[0].dismiss.key === dismiss.key) {
                                setAbout(undefined);
                            }
                        })
                    )
                )
            ),
        result,
    };
    return { reader, today };
}
