import { describe, expect, it } from "vite-plus/test";

import { productNewsEmail } from "./emails/product-news";
import { LANGUAGES } from "./language";

const ADDRESS = "danestves LLC, 651 N Broad St, Suite 201, Middletown, DE 19709, USA";

describe("product email", () => {
    it("keeps the unsubscribe placeholder and postal address in html and text for every language", async () => {
        for (const language of LANGUAGES) {
            const email = await productNewsEmail({
                action: { href: "https://tryoutlayr.com/open", label: "Open Outlayr" },
                headline: ["Your spending,", "at a glance"],
                kind: "news",
                language,
                lead: ["Hi."],
                preview: "What's new.",
                subject: "What's new",
            });
            expect(email.html).toContain('href="{{ unsubscribe_url }}"');
            expect(email.html).toContain(ADDRESS);
            expect(email.text).toContain("{{ unsubscribe_url }}");
            expect(email.text).toContain(ADDRESS);
        }
    });
});
