export const FLOW_STYLES = `
[data-flow-net="line"] { stroke: var(--color-app-worth); }
[data-flow-net="fill"] { fill: color-mix(in oklab, var(--color-app-worth) 10%, transparent); }
@media (prefers-reduced-motion: no-preference) {
  [data-flow-headline], [data-flow-entries] { animation: flow-rise var(--duration-app-press) var(--ease-app-dissolve) both; }
  [data-flow-net="line"] { stroke-dasharray: 1; animation: flow-net-draw var(--duration-app-dissolve) var(--ease-app-slide) both; }
  [data-flow-net="fill"] { animation: flow-net-fill var(--duration-app-press) var(--ease-app-dissolve) var(--duration-app-dissolve) both; }
  [data-flow-net="dot"] { animation: flow-fade var(--duration-app-press) var(--ease-app-dissolve) var(--duration-app-press) both; }
  [data-flow-waterfall="bar"] { animation: flow-drop var(--duration-app-dissolve) var(--ease-app-slide) both; transform-box: fill-box; transform-origin: center; }
  [data-flow-panel="in"] { animation: flow-slide-in var(--duration-app-dissolve) var(--ease-app-slide) both; }
}
@keyframes flow-net-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes flow-net-fill { from { opacity: 0; } }
@keyframes flow-fade { from { opacity: 0; } }
@keyframes flow-drop { from { opacity: 0; transform: translateY(6px); } }
@keyframes flow-slide-in { from { opacity: 0; transform: translateX(16px); } }
@keyframes flow-rise { from { opacity: 0; transform: translateY(3px); } }
@media (max-width: 767px) and (prefers-reduced-motion: no-preference) {
  [data-flow-panel="in"] { animation-name: flow-slide-up; }
}
@keyframes flow-slide-up { from { opacity: 0; transform: translateY(24px); } }
`;
