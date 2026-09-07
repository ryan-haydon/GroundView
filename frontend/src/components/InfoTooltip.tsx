import type { ReactNode } from 'react';

interface InfoTooltipProps {
  trigger: ReactNode;
  children: ReactNode;
}

/**
 * A styled hover card, not the browser's native `title` tooltip — plain black
 * -on-white OS tooltips don't have room for "here's the formula, here are the
 * thresholds, here's where this result falls." Pure CSS (`group`/`group-hover`),
 * no JS state, so there's no hover-flicker to manage.
 */
export function InfoTooltip({ trigger, children }: InfoTooltipProps) {
  return (
    <span className="group relative inline-block">
      {trigger}
      <div
        className="pointer-events-none absolute left-0 top-full z-30 mt-2 w-80 origin-top-left scale-95 rounded-lg border border-neutral-200 bg-white p-3.5 text-xs leading-relaxed text-neutral-600 opacity-0 shadow-xl transition-all duration-150 group-hover:pointer-events-auto group-hover:scale-100 group-hover:opacity-100"
        role="tooltip"
      >
        <div className="absolute -top-1.5 left-4 h-3 w-3 rotate-45 border-l border-t border-neutral-200 bg-white" />
        {children}
      </div>
    </span>
  );
}
