import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { FunctionImpl, GroupImpl } from "./_generated/server";
import { POLICY_NOTICES } from "./legal";
import spec from "./legal.spec";
import { noticesSince } from "./lib/policyNotices";

const notices = FunctionImpl.make(spec, "notices", ({ seen }) => Effect.succeed(noticesSince(POLICY_NOTICES, seen)));

export default GroupImpl.make(spec).pipe(Layer.provide(notices), GroupImpl.finalize);
