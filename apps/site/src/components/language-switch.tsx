import { LANGUAGES, isPublished, localizedPath, publishedLocales } from "@outlayr/shared/i18n";

import { cmsRequest } from "@/lib/cms-request";
import { useCopy, useLocale } from "@/lib/copy";

import { SELECT } from "./select";

export function LanguageSwitch({ path }: { path: string }) {
    const paths = cmsRequest.getStore()?.paths;
    function destination(option: typeof locale) {
        if (paths?.size) {
            return paths.get(option) ?? "/";
        }
        return isPublished(path, option) ? path : "/";
    }
    const { footer } = useCopy("site");
    const { locale } = useLocale();
    return (
        <label className="relative">
            <span className="sr-only">{footer.language}</span>
            <select autoComplete="off" className={SELECT} data-language-select>
                {publishedLocales("/").map((option) => (
                    <option
                        key={option}
                        lang={LANGUAGES[option].lang}
                        selected={option === locale}
                        value={localizedPath(destination(option), option)}
                    >
                        {LANGUAGES[option].name}
                    </option>
                ))}
            </select>
        </label>
    );
}
