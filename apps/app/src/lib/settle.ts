// The React Compiler skips a component that holds a try/finally, so an async handler hands its job here.
export const settleJob = async (
    job: () => Promise<void> | void,
    on: { done?: () => void; failed: (cause: unknown) => void }
) => {
    try {
        await job();
    } catch (cause) {
        on.failed(cause);
    } finally {
        on.done?.();
    }
};
