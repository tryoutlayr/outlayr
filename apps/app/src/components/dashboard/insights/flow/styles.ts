export const FLOW_STYLES = `
@media (prefers-reduced-motion: no-preference) {
  [data-flow-headline] { animation: flow-rise 140ms cubic-bezier(0.2, 0, 0, 1) both; }
  [data-flow-net="line"] { stroke-dasharray: 1; animation: flow-net-draw 300ms cubic-bezier(0.32, 0.72, 0, 1) both; }
  [data-flow-net="fill"] { animation: flow-net-fill 90ms cubic-bezier(0.2, 0, 0, 1) 210ms both; }
  [data-flow-net="dot"] { animation: flow-fade 160ms cubic-bezier(0.2, 0, 0, 1) 150ms both; }
  [data-flow-waterfall="bar"] { animation: flow-drop 260ms cubic-bezier(0.32, 0.72, 0, 1) both; transform-box: fill-box; transform-origin: center; }
  [data-flow-panel="in"] { animation: flow-slide-in 220ms cubic-bezier(0.32, 0.72, 0, 1) both; }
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
