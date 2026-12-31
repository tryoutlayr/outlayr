import { insert, t } from "intlayer";
import type { Dictionary } from "intlayer";

/** What a budget's bar says aloud, on Budgets, Home and a category's page. */
const budgetMeter = {
    content: {
        left: insert(
            t({
                en: "{{spent}} of {{limit}}, {{amount}} left",
                de: "{{spent}} von {{limit}}, {{amount}} übrig",
                es: "{{spent}} de {{limit}}, quedan {{amount}}",
                fr: "{{spent}} sur {{limit}}, reste {{amount}}",
                pt: "{{spent}} de {{limit}}, restam {{amount}}",
                it: "{{spent}} su {{limit}}, {{amount}} rimasti",
                nl: "{{spent}} van {{limit}}, nog {{amount}}",
                ja: "{{limit}}中{{spent}}、残り{{amount}}",
                ko: "{{limit}} 중 {{spent}}, {{amount}} 남음",
            })
        ),
        over: insert(
            t({
                en: "{{spent}} of {{limit}}, {{amount}} over",
                de: "{{spent}} von {{limit}}, {{amount}} drüber",
                es: "{{spent}} de {{limit}}, {{amount}} de más",
                fr: "{{spent}} sur {{limit}}, {{amount}} de trop",
                pt: "{{spent}} de {{limit}}, {{amount}} a mais",
                it: "{{spent}} su {{limit}}, {{amount}} oltre",
                nl: "{{spent}} van {{limit}}, {{amount}} te veel",
                ja: "{{limit}}中{{spent}}、{{amount}}超過",
                ko: "{{limit}} 중 {{spent}}, {{amount}} 초과",
            })
        ),
        today: t({
            en: "Today",
            de: "Heute",
            es: "Hoy",
            fr: "Aujourd'hui",
            pt: "Hoje",
            it: "Oggi",
            nl: "Vandaag",
            ja: "今日",
            ko: "오늘",
        }),
    },
    key: "budget-meter",
} satisfies Dictionary;

export default budgetMeter;
