import { useEffect, useState } from 'react';
import { Avatar2D, ItemThumbnail } from '../components/rubix/Avatar2D';
import { AvatarViewer3D } from '../components/rubix/AvatarViewer3D';
import { getEquippedItems, RUBIX_CATALOG } from '../rubix/catalog';
import { fetchUserById, toggleFriendship } from '../rubix/store';
import type { RubixUser } from '../rubix/types';

interface ProfilePageProps {
  profileId: number;
  currentUser: RubixUser;
  onUserUpdated: (user: RubixUser) => void;
  onNavigate: (path: string) => void;
}

export function ProfilePage({
  profileId,
  currentUser,
  onUserUpdated,
  onNavigate,
}: ProfilePageProps) {
  const [viewerMode, setViewerMode] = useState<'3d' | '2d'>('3d');
  const [itemsTab, setItemsTab] = useState<'wearing' | 'owned'>('wearing');
  const [fetchedProfile, setFetchedProfile] = useState<RubixUser | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(profileId !== currentUser.id);
  const [friendError, setFriendError] = useState('');

  useEffect(() => {
    if (profileId === currentUser.id) {
      setLoadingProfile(false);
      setFetchedProfile(currentUser);
      return;
    }
    let active = true;
    setLoadingProfile(true);
    fetchUserById(profileId).then((user) => {
      if (!active) return;
      setFetchedProfile(user);
      setLoadingProfile(false);
    });
    return () => {
      active = false;
    };
  }, [profileId, currentUser.id, currentUser.friendIds.length]);

  const profile = profileId === currentUser.id ? currentUser : fetchedProfile;

  if (loadingProfile) {
    return (
      <main className="mx-auto max-w-5xl px-5 py-16 text-center text-sm text-[#5b636a]">
        Loading profile...
      </main>
    );
  }

  if (!profile) {
    return (
      <main className="mx-auto max-w-5xl px-5 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-[#191b1d]">
          Profile not found
        </h1>
        <p className="mt-2 text-sm text-[#5b636a] tabular-nums">
          No Rubix account exists with ID {profileId}.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/home')}
          className="mt-6 px-4 py-2 text-sm font-semibold text-white bg-[#0074bd] hover:bg-[#0063a1] rounded cursor-pointer"
        >
          Back to Home
        </button>
      </main>
    );
  }

  const isOwn = profile.id === currentUser.id;
  const isFriend = currentUser.friendIds.includes(profile.id);
  const equippedItems = getEquippedItems(profile.avatar);
  const equippedIds = new Set(equippedItems.map((i) => i.id));
  const ownedItems = RUBIX_CATALOG.filter((item) =>
    profile.ownedItemIds.includes(item.id),
  );
  const displayedItems = itemsTab === 'wearing' ? equippedItems : ownedItems;

  const formattedDate = new Date(profile.joinedAt).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const handleToggleFriend = async () => {
    setFriendError('');
    const res = await toggleFriendship(profile.id, !isFriend);
    if (res.ok && res.user) {
      onUserUpdated(res.user);
    } else {
      setFriendError(res.error ?? 'Could not update friends.');
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-5 py-8 space-y-8">
      {/* Profile Header with Headshot */}
      <section className="bg-white border border-[#dfe3e6] rounded-md p-6 flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div className="w-24 h-24 rounded-full overflow-hidden border border-[#cfd5da] bg-[#eaeef2] shrink-0">
            <Avatar2D
              avatar={profile.avatar}
              variant="headshot"
              className="w-full h-full"
            />
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#191b1d]">
              {profile.username}
            </h1>
            <p className="mt-1 text-xs text-[#5b636a] tabular-nums">
              ID {profile.id}
              <span aria-hidden="true" className="mx-1.5">·</span>
              Joined {formattedDate}
              <span aria-hidden="true" className="mx-1.5">·</span>
              {profile.friendIds.length}{' '}
              {profile.friendIds.length === 1 ? 'Friend' : 'Friends'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {isOwn ? (
            <button
              type="button"
              onClick={() => onNavigate('/avatar')}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#0074bd] hover:bg-[#0063a1] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Customize Avatar
            </button>
          ) : (
            <div className="flex flex-col items-end gap-1">
              <button
                type="button"
                onClick={handleToggleFriend}
                className={`px-4 py-2 text-sm font-semibold rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isFriend
                    ? 'text-[#191b1d] bg-white border border-[#cfd5da] hover:bg-[#f2f4f5]'
                    : 'text-white bg-[#0074bd] hover:bg-[#0063a1]'
                }`}
              >
                {isFriend ? 'Remove Friend' : 'Add Friend'}
              </button>
              {friendError && (
                <p className="text-xs text-[#c4281c]">{friendError}</p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Avatar Viewer (2D / 3D) + Items */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 bg-white border border-[#dfe3e6] rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-[#dfe3e6] flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#191b1d]">
              Avatar Viewer
            </h2>
            <div className="flex items-center gap-1 p-0.5 bg-[#f2f4f5] rounded">
              <button
                type="button"
                onClick={() => setViewerMode('2d')}
                className={`px-3 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  viewerMode === '2d'
                    ? 'bg-white text-[#191b1d] border border-[#dfe3e6]'
                    : 'text-[#5b636a] hover:text-[#191b1d]'
                }`}
              >
                2D
              </button>
              <button
                type="button"
                onClick={() => setViewerMode('3d')}
                className={`px-3 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  viewerMode === '3d'
                    ? 'bg-white text-[#191b1d] border border-[#dfe3e6]'
                    : 'text-[#5b636a] hover:text-[#191b1d]'
                }`}
              >
                3D
              </button>
            </div>
          </div>

          <div className="h-[340px] w-full flex items-center justify-center bg-[#eaeef2]">
            {viewerMode === '3d' ? (
              <AvatarViewer3D avatar={profile.avatar} className="w-full h-full" />
            ) : (
              <Avatar2D
                avatar={profile.avatar}
                variant="full"
                className="w-full h-full object-contain"
              />
            )}
          </div>
        </section>

        <section className="lg:col-span-7 bg-white border border-[#dfe3e6] rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-[#dfe3e6] flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#191b1d]">
              Items
            </h2>
            <div className="flex items-center gap-1 p-0.5 bg-[#f2f4f5] rounded">
              <button
                type="button"
                onClick={() => setItemsTab('wearing')}
                className={`px-3 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  itemsTab === 'wearing'
                    ? 'bg-white text-[#191b1d] border border-[#dfe3e6]'
                    : 'text-[#5b636a] hover:text-[#191b1d]'
                }`}
              >
                Wearing ({equippedItems.length})
              </button>
              <button
                type="button"
                onClick={() => setItemsTab('owned')}
                className={`px-3 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  itemsTab === 'owned'
                    ? 'bg-white text-[#191b1d] border border-[#dfe3e6]'
                    : 'text-[#5b636a] hover:text-[#191b1d]'
                }`}
              >
                Owned ({ownedItems.length})
              </button>
            </div>
          </div>

          <div className="p-4">
            {displayedItems.length === 0 ? (
              <p className="py-6 text-sm text-center text-[#5b636a]">
                No items in this view.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {displayedItems.map((item) => {
                  const worn = equippedIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      className="border border-[#dfe3e6] rounded overflow-hidden bg-white"
                    >
                      <div className="aspect-square w-full bg-[#eff2f4] border-b border-[#dfe3e6]">
                        <ItemThumbnail item={item} className="w-full h-full" />
                      </div>
                      <div className="p-2.5">
                        <p className="text-xs font-semibold text-[#191b1d] truncate">
                          {item.name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#69727a]">
                          {item.slot}
                          {worn && itemsTab === 'owned' ? ' · Equipped' : ''}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
