import { useAtomValue } from "@effect/atom-react/Hooks";
import { useRef, useState } from "react";

import { ImportSheet } from "@/components/import-sheet/import-sheet";
import type { ImportSheetHandle } from "@/components/import-sheet/import-sheet";
import { useProEntitled } from "@/hooks/use-pro-locked";
import { useAuthSession } from "@/lib/auth-session";
import { useMirror } from "@/lib/lifecycle";
import { notionConnectionAtom } from "@/state/notion-commands";

import { NotionSheet } from "./notion-sheet";
import type { NotionSheetHandle } from "./notion-sheet";
import { startFileImport, startNotionImport } from "./start-file-import";

/**
 * Notion's sheet and the import it leads to, opened on every tap. Mount it on the first one: it asks the server for
 * the connection, which a page that only offers Notion has no reason to do.
 */
export function NotionImport({ taps }: { taps: number }) {
    const { accountId, gate } = useAuthSession();
    const entitled = useProEntitled();
    const [refreshes, setRefreshes] = useState(0);
    const connection = useAtomValue(notionConnectionAtom({ accountId, attempt: taps + refreshes, entitled }));
    const fileSheet = useRef<ImportSheetHandle>(null);
    const notionSheet = useRef<NotionSheetHandle>(null);

    const upload = () => {
        startFileImport("notion");
        fileSheet.current?.present();
    };

    useMirror([taps], () => {
        if (gate === "unconfigured") {
            upload();
        } else {
            notionSheet.current?.present();
        }
        return undefined;
    });

    return (
        <>
            <ImportSheet ref={fileSheet} />
            <NotionSheet
                connection={connection}
                onImport={(event) => {
                    startNotionImport(event);
                    fileSheet.current?.present();
                }}
                onRefresh={() => setRefreshes((count) => count + 1)}
                onUpload={upload}
                ref={notionSheet}
            />
        </>
    );
}
