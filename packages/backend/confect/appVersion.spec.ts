import { FunctionSpec, GroupSpec } from "@confect/core";

import { MinimumAppVersion } from "./appVersion";

export default GroupSpec.make().addFunction(
    // Public: signed-out devices have to read the floor before they can sign in.
    FunctionSpec.publicQuery({ name: "minimum", args: () => ({}), returns: () => MinimumAppVersion })
);
