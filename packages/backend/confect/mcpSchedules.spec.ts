import { FunctionSpec, GroupSpec } from "@confect/core";

import { McpUser } from "./mcpLedger";
import {
    CorrectedCharge,
    CorrectPostedChargeInput,
    ListSchedulesInput,
    PauseScheduleInput,
    ResumeScheduleInput,
    Schedules,
    ScheduleView,
    StopScheduleInput,
    UpdateScheduleInput,
} from "./mcpSchedules";

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.internalQuery({
            name: "listSchedules",
            args: () => ({ ...ListSchedulesInput, user: McpUser }),
            returns: () => Schedules,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "updateSchedule",
            args: () => ({ ...UpdateScheduleInput, user: McpUser }),
            returns: () => ScheduleView,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "correctPostedCharge",
            args: () => ({ ...CorrectPostedChargeInput, user: McpUser }),
            returns: () => CorrectedCharge,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "pauseSchedule",
            args: () => ({ ...PauseScheduleInput, user: McpUser }),
            returns: () => ScheduleView,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "resumeSchedule",
            args: () => ({ ...ResumeScheduleInput, user: McpUser }),
            returns: () => ScheduleView,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "stopSchedule",
            args: () => ({ ...StopScheduleInput, user: McpUser }),
            returns: () => ScheduleView,
        })
    );
