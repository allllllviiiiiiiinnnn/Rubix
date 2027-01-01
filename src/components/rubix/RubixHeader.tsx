import type { RubixUser } from '../../rubix/types';

interface RubixHeaderProps {
  currentUser: RubixUser;
  activePath: string;
  onNavigate: (path: string) => void;
  onLogout: () => void;
}

export function RubixHeader({
  currentUser,
  activePath,
  onNavigate,
  onLogout,
}: RubixHeaderProps) {
  const isHome = activePath === '/' || activePath === '/home';
  const isOwnProfile = activePath === `/users/${currentUser.id}/profile`;
  const isAvatar = activePath === '/avatar';

  const navLinkClass = (active: boolean) =>
    `text-sm font-medium whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
      active
        ? 'text-[#0074bd] border-b-2 border-[#0074bd]'
        : 'text-[#4e565e] hover:text-[#191b1d] border-b-2 border-transparent'
    }`;

  return (
    <header className="sticky top-0 z-30 w-full bg-white border-b border-[#dfe3e6]">
      <div className="mx-auto max-w-5xl h-14 px-5 flex items-center justify-between gap-8">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="/home"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/home');
          }}
          className="font-display text-xl font-extrabold tracking-tight text-[#191b1d] whitespace-nowrap shrink-0"
        >
          Rubix
        </a>

        {/* Zone 2: Concise Nav Links */}
        <nav className="flex items-center gap-6">
          <a
            href="/home"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/home');
            }}
            className={navLinkClass(isHome)}
          >
            Home
          </a>
          <a
            href={`/users/${currentUser.id}/profile`}
            onClick={(e) => {
              e.preventDefault();
              onNavigate(`/users/${currentUser.id}/profile`);
            }}
            className={navLinkClass(isOwnProfile)}
          >
            Profile
          </a>
          <a
            href="/avatar"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/avatar');
            }}
            className={navLinkClass(isAvatar)}
          >
            Avatar
          </a>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onLogout}
            className="px-3.5 py-1.5 text-xs font-semibold text-[#191b1d] border border-[#cfd5da] rounded hover:bg-[#f2f4f5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Log Out
          </button>
        </div>
      </div>
    </header>
  );
}
