import { describe, expect, it } from "vite-plus/test";

import { AuthFailure } from "@/lib/account";

import { accountFailure } from "./account-failure";

describe("accountFailure", () => {
    it("puts a rate limit on sending a code on the step that sent it", () => {
        expect(accountFailure(new AuthFailure({ status: 429 }), "send")).toBe("sendLimited");
    });

    it("puts a rate limit on checking a code on the code field", () => {
        expect(accountFailure(new AuthFailure({ status: 429 }), "code")).toBe("codeLimited");
    });

    it("keeps a rate limit on a step without a limit as a save failure", () => {
        expect(accountFailure(new AuthFailure({ status: 429 }))).toBe("save");
    });

    it("puts a wrong code on the code field", () => {
        expect(accountFailure(new AuthFailure({ code: "INVALID_OTP", status: 400 }), "code")).toBe("wrongCode");
        expect(accountFailure(new AuthFailure({ code: "INVALID_OTP", status: 400 }), "send")).toBe("save");
    });

    it("keeps a plain error as a save failure", () => {
        expect(accountFailure(new Error("network"))).toBe("save");
        expect(accountFailure(new Error("network"), "send")).toBe("save");
    });
});
