import type { ReactNode } from 'react';

interface InfoTooltipProps {
  trigger: ReactNode;
  children: ReactNode;
  /** 'right' anchors the card's right edge to the trigger's right edge instead
   * of its left — for triggers sitting near the right edge of their
   * container, where a left-anchored card would run off screen. Ignored
   * when `side` is 'left'. Defaults to 'left'. */
  align?: 'left' | 'right';
  /** 'left' / 'right' open the card beside the trigger instead of below it —
   * for triggers stacked tightly in a vertical column (the map's top-right
   * toggle buttons open 'left'; the Homeowner "Nearby Amenities" toggles open
   * 'right'), where a below-anchored card would sit on top of the next
   * trigger down and make it impossible to reach with a mouse. Defaults to
   * 'bottom'. */
  side?: 'bottom' | 'left' | 'right';
}

/**
 * A styled hover card, not the browser's native `title` tooltip — plain black
 * -on-white OS tooltips don't have room for "here's the formula, here are the
 * thresholds, here's where this result falls." Pure CSS (`group`/`group-hover`),
 * no JS state, so there's no hover-flicker to manage. Used everywhere in this
 * app that needs a hover explanation, instead of the native `title` attribute,
 * so every hover card looks the same regardless of which page it's on.
 */
export function InfoTooltip({ trigger, children, align = 'left', side = 'bottom' }: InfoTooltipProps) {
  const isLeft = side === 'left';
  const isRight = side === 'right';
  return (
    <span className="group relative inline-block">
      {trigger}
      <div
        className={`pointer-events-none absolute z-30 w-80 scale-95 rounded-lg border border-neutral-200 bg-white p-3.5 text-xs leading-relaxed text-neutral-600 opacity-0 shadow-xl transition-all duration-150 group-hover:pointer-events-auto group-hover:scale-100 group-hover:opacity-100 ${
          isLeft
            ? 'right-full top-0 mr-2 origin-top-right'
            : isRight
              ? 'left-full top-0 ml-2 origin-top-left'
              : `top-full mt-2 ${align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left'}`
        }`}
        role="tooltip"
      >
        <div
          className={`absolute h-3 w-3 rotate-45 border-neutral-200 bg-white ${
            isLeft
              ? '-right-1.5 top-4 border-r border-t'
              : isRight
                ? '-left-1.5 top-4 border-b border-l'
                : `-top-1.5 border-l border-t ${align === 'right' ? 'right-4' : 'left-4'}`
          }`}
        />
        {children}
      </div>
    </span>
  );
}
