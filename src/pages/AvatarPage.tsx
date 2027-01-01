import { useState } from 'react';
import { Avatar2D, ItemThumbnail } from '../components/rubix/Avatar2D';
import { AvatarViewer3D } from '../components/rubix/AvatarViewer3D';
import {
  BRICK_COLOR_PALETTE,
  cloneAvatar,
  DEFAULT_AVATAR,
  RUBIX_CATALOG,
} from '../rubix/catalog';
import { saveUserAvatar } from '../rubix/store';
import type { AvatarConfig, BodyPartKey, RubixItem, RubixUser } from '../rubix/types';

interface AvatarPageProps {
  currentUser: RubixUser;
  onUserUpdated: (user: RubixUser) => void;
  onNavigate: (path: string) => void;
}

const BODY_PART_OPTIONS: { key: BodyPartKey | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'head', label: 'Head' },
  { key: 'torso', label: 'Torso' },
  { key: 'leftArm', label: 'Left Arm' },
  { key: 'rightArm', label: 'Right Arm' },
  { key: 'leftLeg', label: 'Left Leg' },
  { key: 'rightLeg', label: 'Right Leg' },
];

export function AvatarPage({ currentUser, onUserUpdated, onNavigate }: AvatarPageProps) {
  const [draft, setDraft] = useState<AvatarConfig>(() => cloneAvatar(currentUser.avatar));
  const [viewerMode, setViewerMode] = useState<'3d' | '2d'>('3d');
  const [activePart, setActivePart] = useState<BodyPartKey | 'all'>('torso');
  const [activeSlot, setActiveSlot] = useState<'Colors' | 'Head' | 'Face' | 'Hat'>('Colors');
  const [savedToast, setSavedToast] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const applyColor = (hex: string) => {
    setSavedToast(false);
    setDraft((prev) => {
      if (activePart === 'all') {
        return {
          ...prev,
          colors: {
            head: hex,
            torso: hex,
            leftArm: hex,
            rightArm: hex,
            leftLeg: hex,
            rightLeg: hex,
          },
        };
      }
      return {
        ...prev,
        colors: {
          ...prev.colors,
          [activePart]: hex,
        },
      };
    });
  };

  const applyItem = (item: RubixItem) => {
    setSavedToast(false);
    setDraft((prev) => {
      if (item.slot === 'Head' && item.headShape) {
        return { ...prev, headShape: item.headShape };
      }
      if (item.slot === 'Face' && item.faceId) {
        return { ...prev, faceId: item.faceId };
      }
      if (item.slot === 'Hat' && item.hatId) {
        return {
          ...prev,
          hatId: prev.hatId === item.hatId ? 'none' : item.hatId,
        };
      }
      return prev;
    });
  };

  const isItemEquipped = (item: RubixItem): boolean => {
    if (item.slot === 'Head') return draft.headShape === item.headShape;
    if (item.slot === 'Face') return draft.faceId === item.faceId;
    if (item.slot === 'Hat') return draft.hatId === item.hatId;
    return false;
  };

  const handleSave = async () => {
    setSaving(true);
    setSavedToast(false);
    setSaveError('');
    try {
      const res = await saveUserAvatar(draft);
      if (res.ok && res.user) {
        onUserUpdated(res.user);
        setSavedToast(true);
      } else {
        setSaveError(res.error ?? 'Could not save avatar.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setSavedToast(false);
    setDraft(cloneAvatar(DEFAULT_AVATAR));
  };

  const slotItems =
    activeSlot === 'Colors'
      ? []
      : RUBIX_CATALOG.filter((item) => item.slot === activeSlot);

  const selectedHex =
    activePart === 'all' ? null : draft.colors[activePart];

  return (
    <main className="mx-auto max-w-5xl px-5 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#191b1d]">
            Customize Avatar
          </h1>
          <p className="mt-0.5 text-sm text-[#5b636a]">
            Changes apply to your headshot, profile viewer, and Baseplate 3D character.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleReset}
            className="px-3.5 py-2 text-sm font-semibold text-[#191b1d] bg-white border border-[#cfd5da] rounded hover:bg-[#f2f4f5] transition-colors cursor-pointer"
          >
            Reset
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#02b757] hover:bg-[#029e4b] disabled:opacity-60 rounded transition-colors cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Avatar'}
          </button>
        </div>
      </div>

      {saveError && (
        <div className="mb-5 bg-[#fdecec] border border-[#f5c2c0] rounded px-4 py-2.5 text-xs font-medium text-[#a3201b]">
          {saveError}
        </div>
      )}

      {savedToast && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 bg-[#e8f7ef] border border-[#b4e3ca] rounded px-4 py-2.5 text-xs font-medium text-[#0a6d38]">
          <span>Avatar saved!</span>
          <button
            type="button"
            onClick={() => onNavigate(`/users/${currentUser.id}/profile`)}
            className="font-semibold underline cursor-pointer"
          >
            View on Profile
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Live Preview */}
        <section className="lg:col-span-5 bg-white border border-[#dfe3e6] rounded-md overflow-hidden lg:sticky lg:top-20">
          <div className="px-4 py-3 border-b border-[#dfe3e6] flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#191b1d]">
              Preview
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
              <AvatarViewer3D avatar={draft} className="w-full h-full" />
            ) : (
              <Avatar2D avatar={draft} variant="full" className="w-full h-full object-contain" />
            )}
          </div>

          <div className="p-4 border-t border-[#dfe3e6] flex items-center gap-3">
            <div className="w-12 h-12 rounded-full overflow-hidden border border-[#cfd5da] bg-[#eaeef2] shrink-0">
              <Avatar2D avatar={draft} variant="headshot" className="w-full h-full" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#191b1d]">Headshot</p>
              <p className="text-[11px] text-[#69727a]">
                Shown on your profile & friends list
              </p>
            </div>
          </div>
        </section>

        {/* Controls */}
        <section className="lg:col-span-7 bg-white border border-[#dfe3e6] rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-[#dfe3e6] flex items-center gap-1 overflow-x-auto">
            {(['Colors', 'Head', 'Face', 'Hat'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveSlot(tab)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeSlot === tab
                    ? 'bg-[#0074bd] text-white'
                    : 'text-[#4e565e] hover:bg-[#f2f4f5]'
                }`}
              >
                {tab === 'Colors' ? 'Body Colors' : tab}
              </button>
            ))}
          </div>

          <div className="p-5">
            {activeSlot === 'Colors' ? (
              <div className="space-y-5">
                <div>
                  <p className="text-xs font-semibold text-[#3c4248] mb-2">
                    Select body part
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {BODY_PART_OPTIONS.map((part) => (
                      <button
                        key={part.key}
                        type="button"
                        onClick={() => setActivePart(part.key)}
                        className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer ${
                          activePart === part.key
                            ? 'bg-[#191b1d] text-white border-[#191b1d]'
                            : 'bg-white text-[#3c4248] border-[#cfd5da] hover:bg-[#f2f4f5]'
                        }`}
                      >
                        {part.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold text-[#3c4248] mb-2">
                    Pick a color
                  </p>
                  <div className="grid grid-cols-5 sm:grid-cols-5 gap-2.5">
                    {BRICK_COLOR_PALETTE.map((swatch) => {
                      const active = selectedHex?.toLowerCase() === swatch.hex.toLowerCase();
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          title={swatch.name}
                          onClick={() => applyColor(swatch.hex)}
                          className={`group flex flex-col items-center gap-1 p-1 rounded border transition-colors cursor-pointer ${
                            active
                              ? 'border-[#0074bd] bg-[#eef6fc]'
                              : 'border-transparent hover:border-[#cfd5da]'
                          }`}
                        >
                          <span
                            className="w-10 h-10 rounded border border-black/15 block"
                            style={{ backgroundColor: swatch.hex }}
                          />
                          <span className="text-[10px] text-[#5b636a] truncate max-w-full">
                            {swatch.name.split(' ').slice(-1)[0]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {activeSlot === 'Hat' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSavedToast(false);
                      setDraft((prev) => ({ ...prev, hatId: 'none' }));
                    }}
                    className={`text-left border rounded overflow-hidden cursor-pointer transition-colors ${
                      draft.hatId === 'none'
                        ? 'border-[#0074bd] ring-1 ring-[#0074bd]'
                        : 'border-[#dfe3e6] hover:border-[#b5bec6]'
                    }`}
                  >
                    <div className="aspect-square w-full bg-[#eff2f4] border-b border-[#dfe3e6] flex items-center justify-center text-xs text-[#69727a]">
                      No Hat
                    </div>
                    <div className="p-2.5">
                      <p className="text-xs font-semibold text-[#191b1d]">None</p>
                      <p className="text-[11px] text-[#69727a]">
                        {draft.hatId === 'none' ? 'Equipped' : 'Remove hat'}
                      </p>
                    </div>
                  </button>
                )}

                {slotItems.map((item) => {
                  const equipped = isItemEquipped(item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => applyItem(item)}
                      className={`text-left border rounded overflow-hidden cursor-pointer transition-colors ${
                        equipped
                          ? 'border-[#0074bd] ring-1 ring-[#0074bd]'
                          : 'border-[#dfe3e6] hover:border-[#b5bec6]'
                      }`}
                    >
                      <div className="aspect-square w-full bg-[#eff2f4] border-b border-[#dfe3e6]">
                        <ItemThumbnail item={item} className="w-full h-full" />
                      </div>
                      <div className="p-2.5">
                        <p className="text-xs font-semibold text-[#191b1d] truncate">
                          {item.name}
                        </p>
                        <p className="text-[11px] text-[#69727a]">
                          {equipped ? 'Equipped' : 'Wear'}
                        </p>
                      </div>
                    </button>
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
