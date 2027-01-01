import { useEffect, useState, type FormEvent } from 'react';
import { Avatar2D } from '../components/rubix/Avatar2D';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { fetchUsersByIds, findUserByQuery, isStandaloneMode, toggleFriendship } from '../rubix/store';
import { getAvatarCacheKey, renderBaseplateThumbnail } from '../rubix/thumbnailRenderer';
import type { RubixUser } from '../rubix/types';

interface HomePageProps {
  currentUser: RubixUser;
  onUserUpdated: (user: RubixUser) => void;
  onNavigate: (path: string) => void;
}

export function HomePage({ currentUser, onUserUpdated, onNavigate }: HomePageProps) {
  const [friendQuery, setFriendQuery] = useState('');
  const [friendMsg, setFriendMsg] = useState<{ type: 'error' | 'ok'; text: string } | null>(null);
  const avatarKey = getAvatarCacheKey(currentUser.avatar, 'full');
  const [baseplateThumb, setBaseplateThumb] = useState<string | null>(() =>
    renderBaseplateThumbnail(currentUser.avatar),
  );

  useEffect(() => {
    const next = renderBaseplateThumbnail(currentUser.avatar);
    if (next) setBaseplateThumb(next);
  }, [avatarKey]);

  const [friends, setFriends] = useState<RubixUser[]>([]);
  const friendIdsKey = currentUser.friendIds.join(',');

  useEffect(() => {
    let active = true;
    fetchUsersByIds(currentUser.friendIds).then((list) => {
      if (active) setFriends(list);
    });
    return () => {
      active = false;
    };
  }, [friendIdsKey]);

  const handleAddFriend = async (e: FormEvent) => {
    e.preventDefault();
    setFriendMsg(null);
    const trimmed = friendQuery.trim();
    if (!trimmed) return;

    const found = await findUserByQuery(trimmed);
    if (!found) {
      setFriendMsg({ type: 'error', text: 'No Rubix account found with that username or ID.' });
      return;
    }
    if (found.id === currentUser.id) {
      setFriendMsg({ type: 'error', text: 'You cannot add yourself as a friend.' });
      return;
    }
    if (currentUser.friendIds.includes(found.id)) {
      setFriendMsg({ type: 'error', text: `You are already friends with ${found.username}.` });
      return;
    }

    const res = await toggleFriendship(found.id, true);
    if (res.ok && res.user) {
      onUserUpdated(res.user);
      setFriendQuery('');
      setFriendMsg({ type: 'ok', text: `Added ${found.username} to your friends.` });
    } else {
      setFriendMsg({ type: 'error', text: res.error ?? 'Could not add friend.' });
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-5 py-8 space-y-10">
      {/* Your Profile */}
      <section className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#dfe3e6]">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => onNavigate(`/users/${currentUser.id}/profile`)}
            className="w-20 h-20 rounded-full overflow-hidden border border-[#cfd5da] bg-[#eaeef2] shrink-0 cursor-pointer hover:opacity-95 transition-opacity"
            aria-label={`Open ${currentUser.username}'s profile`}
          >
            <Avatar2D avatar={currentUser.avatar} variant="headshot" className="w-full h-full" />
          </button>
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#191b1d]">
              Hello, {currentUser.username}
            </h1>
            <p className="mt-0.5 text-xs text-[#5b636a] tabular-nums">
              Profile ID {currentUser.id}
              <span aria-hidden="true" className="mx-1.5">·</span>
              {friends.length} {friends.length === 1 ? 'Friend' : 'Friends'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate(`/users/${currentUser.id}/profile`)}
            className="px-4 py-2 text-sm font-semibold text-[#191b1d] bg-white border border-[#cfd5da] rounded hover:bg-[#f2f4f5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            View Profile
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/avatar')}
            className="px-4 py-2 text-sm font-semibold text-[#191b1d] bg-white border border-[#cfd5da] rounded hover:bg-[#f2f4f5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Customize Avatar
          </button>
        </div>
      </section>

      {/* Friends */}
      <section>
        <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
          <h2 className="font-display text-lg font-bold text-[#191b1d]">
            Friends
          </h2>
          <form onSubmit={handleAddFriend} className="flex items-center gap-2">
            <input
              type="text"
              value={friendQuery}
              onChange={(e) => {
                setFriendQuery(e.target.value);
                setFriendMsg(null);
              }}
              placeholder="Username or ID"
              aria-label="Add friend by username or ID"
              className="w-44 px-3 py-1.5 text-xs bg-white border border-[#cfd5da] rounded focus:outline-none focus:border-[#0074bd]"
            />
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0074bd] hover:bg-[#0063a1] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Add Friend
            </button>
          </form>
        </div>

        {friendMsg && (
          <p
            className={`mb-3 text-xs font-medium ${
              friendMsg.type === 'error' ? 'text-[#c4281c]' : 'text-[#0a7a42]'
            }`}
          >
            {friendMsg.text}
          </p>
        )}

        {friends.length === 0 ? (
          <div className="bg-white border border-[#dfe3e6] rounded-md px-6 py-7 text-sm text-[#5b636a]">
            No friends yet. Add a friend by username or ID.
          </div>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-4">
            {friends.map((friend) => (
              <button
                key={friend.id}
                type="button"
                onClick={() => onNavigate(`/users/${friend.id}/profile`)}
                className="group flex flex-col items-center text-center cursor-pointer"
              >
                <div className="w-20 h-20 rounded-full overflow-hidden border border-[#cfd5da] bg-[#eaeef2] group-hover:border-[#0074bd] transition-colors">
                  <Avatar2D avatar={friend.avatar} variant="headshot" className="w-full h-full" />
                </div>
                <span className="mt-2 text-xs font-semibold text-[#191b1d] group-hover:text-[#0074bd] truncate w-full">
                  {friend.username}
                </span>
                <span className="text-[11px] text-[#69727a] tabular-nums">
                  ID {friend.id}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Games — just Baseplate */}
      <section>
        <h2 className="font-display text-lg font-bold text-[#191b1d] mb-4">
          Games
        </h2>

        <div className="max-w-sm bg-white border border-[#dfe3e6] rounded-md overflow-hidden">
          <div className="aspect-video w-full bg-[#79b7f0] overflow-hidden border-b border-[#dfe3e6]">
            {baseplateThumb && (
              <img
                src={baseplateThumb}
                alt="Baseplate 3D game"
                draggable={false}
                className="w-full h-full object-cover select-none"
              />
            )}
          </div>
          <div className="p-4">
            <h3 className="font-display text-base font-bold text-[#191b1d]">
              Baseplate
            </h3>
            <p className="mt-1 text-xs text-[#5b636a]">
              Classic 2016 physics · Stud textures · Spawn & void
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/games/baseplate')}
              className="mt-4 w-full py-2.5 px-4 text-sm font-bold text-white bg-[#02b757] hover:bg-[#029e4b] active:bg-[#028a41] rounded transition-colors cursor-pointer"
            >
              Play
            </button>
          </div>
        </div>
      </section>

      {/* Quiet install / download row */}
      {!isStandaloneMode() && (
        <div className="pt-4 flex flex-wrap items-center gap-4">
          <PWAInstallButton inline />
          <a
            href="/download/rubix.html"
            download="rubix.html"
            className="text-xs font-medium text-[#0074bd] hover:underline"
          >
            Download single-file HTML
          </a>
        </div>
      )}
    </main>
  );
}
