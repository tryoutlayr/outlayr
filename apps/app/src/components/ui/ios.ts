/** Safari and every other browser on an iPhone or iPad. Styles ask the same question with `@supports`. */
export const isIOS = typeof CSS !== "undefined" && CSS.supports("-webkit-touch-callout", "none");
