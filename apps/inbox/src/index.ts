import { receive } from "./receive";
import type { InboxEnv } from "./receive";

export default {
    email: (message, env) => receive(message, env),
} satisfies ExportedHandler<InboxEnv>;
