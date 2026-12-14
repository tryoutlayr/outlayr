import type { ReactNode } from "react";

import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

import { Brand } from "./logo-mark";

export function BrandPage({ actions, children }: { actions?: ReactNode; children: ReactNode }) {
    return (
        <div className="app-shell bg-app-bg text-foreground flex min-h-dvh flex-col px-4 sm:px-5 lg:px-11">
            <header className="flex shrink-0 flex-wrap items-center gap-3 pt-6 pb-2 lg:pt-9">
                <Brand className="mr-auto" />
                {actions}
            </header>
            {children}
        </div>
    );
}

export function SessionEmail() {
    const { data: session } = authClient.useSession();
    return (
        <span className="text-muted-foreground ph-no-capture text-app-label min-w-0 wrap-anywhere">
            {session?.user.email}
        </span>
    );
}

export function Centered({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <main className="flex flex-1 items-center justify-center py-10 max-sm:pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <div className={cn("w-full max-w-[440px]", className)}>{children}</div>
        </main>
    );
}
