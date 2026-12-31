/** The sidebar and its fold are gone, so a browser that saved one is left with neither value. */
export function forgetSidebarFold() {
    void window.cookieStore?.delete("outlayr-sidebar").catch(() => undefined);
    try {
        window.localStorage.removeItem("outlayr-nav-rail");
    } catch {
        // Blocked storage never kept one.
    }
}
