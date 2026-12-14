import { useDatabase } from "@/contexts/local-data-context";
import { SILENT } from "@/state/atom-command";
import { startProSetupCommand } from "@/state/pro-setup-commands";
import { useAtomAction } from "@/state/use-atom-action";

/** Records the first Pro purchase, which dates month one for the checklist and its reminders. */
export function useProSetupStart() {
    const db = useDatabase();
    const start = useAtomAction(startProSetupCommand, {}, SILENT);
    return () => start(db);
}
