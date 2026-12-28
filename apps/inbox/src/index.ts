import { receive } from "./receive";
import type { InboxEnv } from "./receive";
import { manageRule } from "./rules";

export default {
    email: (message, env) => receive(message, env),
    fetch: (request, env) => manageRule(request, env),
} satisfies ExportedHandler<InboxEnv>;
