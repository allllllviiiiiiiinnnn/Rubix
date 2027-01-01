import type { RefObject } from 'react';

export interface ChatBubble {
  id: number;
  text: string;
  fading: boolean;
}

interface BubbleChatProps {
  anchorRef: RefObject<HTMLDivElement | null>;
  bubbles: ChatBubble[];
}

/**
 * Classic 2016 Roblox white BubbleChat anchored above the player's R6 head.
 * Anchor position is updated directly via transform by the 3D engine (zero React re-renders per frame).
 */
export function BubbleChat({ anchorRef, bubbles }: BubbleChatProps) {
  return (
    <div
      ref={anchorRef}
      aria-live="polite"
      className={`fixed top-0 left-0 z-10 pointer-events-none select-none origin-bottom flex flex-col items-center gap-1 ${
        bubbles.length > 0 ? 'will-change-transform' : ''
      }`}
      style={{ visibility: 'hidden' }}
    >
      {bubbles.map((bubble, index) => {
        const isBottom = index === bubbles.length - 1;
        return (
          <div
            key={bubble.id}
            className={`relative bg-white text-[#1a1a1a] border border-black/15 rounded-lg px-3 py-1.5 max-w-[220px] shadow-sm text-[14px] font-medium leading-snug text-center break-words animate-bubble-pop transition-opacity duration-300 ${
              bubble.fading ? 'opacity-0' : 'opacity-100'
            }`}
          >
            {bubble.text}
            {isBottom && (
              <>
                {/* Classic white triangle tail pointing down to the noob's head */}
                <span
                  aria-hidden="true"
                  className="absolute left-1/2 -bottom-[7px] -translate-x-1/2 w-0 h-0 border-x-[7px] border-x-transparent border-t-[7px] border-t-black/15"
                />
                <span
                  aria-hidden="true"
                  className="absolute left-1/2 -bottom-[6px] -translate-x-1/2 w-0 h-0 border-x-[6px] border-x-transparent border-t-[6px] border-t-white"
                />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
