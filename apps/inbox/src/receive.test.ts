import { afterEach, expect, test, vi } from "vite-plus/test";

import { receive } from "./receive";

const ENV = {
    BANK_EMAIL_SECRET: "s".repeat(40),
    CONVEX_SITE_URL: "https://backend.example.com",
    EMAIL_RULES_TOKEN: "token",
    INBOX_DOMAIN: "example.com",
    WORKER_NAME: "inbox",
    ZONE_ID: "zone",
};
const ADDRESS = "7k2mq4xw9t@example.com";

function email(to: string) {
    const raw = vi.fn(() => new Blob(["From: a@example.com\r\n\r\nHello"]).stream());
    const setReject = vi.fn();
    return {
        message: {
            get raw() {
                return raw();
            },
            rawSize: 30,
            setReject,
            to,
        },
        raw,
        setReject,
    };
}

function backend(response: () => Response) {
    const send = vi.fn(() => Promise.resolve(response()));
    vi.stubGlobal("fetch", send);
    return send;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

test.each([
    "daniel@example.com",
    "support@example.com",
    "7k2mq4xw9@example.com",
    "7k2mq4xw9tt@example.com",
    "7k2mq4xw91@example.com",
    "7k2mq4xw9t@other.example.com",
    "x7k2mq4xw9t@example.com",
])("refuses %s before reading the email", async (to) => {
    const send = backend(() => new Response("accepted", { status: 202 }));
    const { message, raw, setReject } = email(to);
    await receive(message, ENV);

    expect(setReject).toHaveBeenCalledOnce();
    expect(raw).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
});

test("accepts the address in any case", async () => {
    const send = backend(() => new Response("accepted", { status: 202 }));
    const { message, setReject } = email("7K2MQ4XW9T@Example.com");
    await receive(message, ENV);

    expect(setReject).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
});

test("refuses for good only an address the backend does not know", async () => {
    backend(() => new Response("unknown_address", { status: 404 }));
    const { message, setReject } = email(ADDRESS);
    await receive(message, ENV);

    expect(setReject).toHaveBeenCalledOnce();
});

test.each([401, 404, 500, 503])("asks the sender to retry when the backend answers %i", async (status) => {
    backend(() => new Response("No matching routes found", { status }));
    const { message, setReject } = email(ADDRESS);

    await expect(receive(message, ENV)).rejects.toThrow(`The backend answered ${status}`);
    expect(setReject).not.toHaveBeenCalled();
});
