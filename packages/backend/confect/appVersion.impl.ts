import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { FunctionImpl, GroupImpl } from "./_generated/server";
import { MINIMUM_APP_VERSION } from "./appVersion";
import spec from "./appVersion.spec";

const minimum = FunctionImpl.make(spec, "minimum", () => Effect.succeed(MINIMUM_APP_VERSION));

export default GroupImpl.make(spec).pipe(Layer.provide(minimum), GroupImpl.finalize);
