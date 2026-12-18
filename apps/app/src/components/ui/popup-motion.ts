/** shadcn's menu and popover entrance: fade and zoom from the trigger, sliding in from the side it opens on. */
export const POPUP_MOTION =
    "transition-[opacity,scale,translate] duration-(--duration-app-press) ease-(--ease-app-dissolve) data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-[side=bottom]:data-starting-style:-translate-y-2 data-[side=left]:data-starting-style:translate-x-2 data-[side=right]:data-starting-style:-translate-x-2 data-[side=top]:data-starting-style:translate-y-2";
