export interface TablistPlayer {
  id: number;
  username: string;
}

interface TablistProps {
  visible: boolean;
  playerName?: string;
  players?: TablistPlayer[];
}

/**
 * Classic 2016 Roblox top-right player tablist showing real connected players.
 * Toggle visibility with the Tab key.
 */
export function Tablist({ visible, playerName = 'Player1', players }: TablistProps) {
  if (!visible) return null;

  const list: TablistPlayer[] =
    players && players.length > 0 ? players : [{ id: 0, username: playerName }];

  return (
    <aside
      aria-label="Players"
      className="fixed top-2 right-2 z-10 w-[180px] select-none pointer-events-auto text-white bg-[#1f1f1f]/75 font-sans"
    >
      <div className="px-2.5 py-1.5 text-[13px] font-semibold tracking-wide border-b border-white/15">
        Players
      </div>
      <ul className="py-0.5 max-h-[260px] overflow-y-auto">
        {list.map((p) => (
          <li
            key={p.id}
            className="px-2.5 py-1.5 text-[14px] leading-tight whitespace-nowrap truncate"
          >
            {p.username}
          </li>
        ))}
      </ul>
    </aside>
  );
}
