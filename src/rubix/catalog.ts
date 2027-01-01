import { COLORS_2016 } from '../game/constants';
import type { AvatarConfig, RubixItem } from './types';

export interface BrickColorSwatch {
  name: string;
  hex: string;
}

export const BRICK_COLOR_PALETTE: BrickColorSwatch[] = [
  { name: 'Bright yellow', hex: '#f5cd30' },
  { name: 'Bright blue', hex: '#0d69ac' },
  { name: 'Br. yellowish green', hex: '#a4bd47' },
  { name: 'Institutional white', hex: '#f8f8f8' },
  { name: 'Light stone grey', hex: '#e5e4df' },
  { name: 'Medium stone grey', hex: '#a3a2a5' },
  { name: 'Dark stone grey', hex: '#635f62' },
  { name: 'Really black', hex: '#1b2a35' },
  { name: 'Bright red', hex: '#c4281c' },
  { name: 'Bright orange', hex: '#da8541' },
  { name: 'Light orange', hex: '#eab892' },
  { name: 'Nougat', hex: '#cc8e69' },
  { name: 'Brown', hex: '#7c5c46' },
  { name: 'Bright violet', hex: '#6b327c' },
  { name: 'Sand blue', hex: '#74869d' },
  { name: 'Cyan', hex: '#04afec' },
  { name: 'Earth green', hex: '#27462d' },
  { name: 'Bright green', hex: '#4b974b' },
  { name: 'Hot pink', hex: '#e8589a' },
  { name: 'Pastel Blue', hex: '#80bbdc' },
];

export const DEFAULT_AVATAR: AvatarConfig = {
  colors: {
    head: COLORS_2016.NOOB_HEAD,
    torso: COLORS_2016.NOOB_TORSO,
    leftArm: COLORS_2016.NOOB_ARM,
    rightArm: COLORS_2016.NOOB_ARM,
    leftLeg: COLORS_2016.NOOB_LEG,
    rightLeg: COLORS_2016.NOOB_LEG,
  },
  headShape: 'classic',
  faceId: 'smile',
  hatId: 'none',
};

export const RUBIX_CATALOG: RubixItem[] = [
  // Heads
  {
    id: 'head_classic',
    name: 'Classic Head',
    slot: 'Head',
    description: 'The rounded R6 classic.',
    headShape: 'classic',
  },
  {
    id: 'head_blocky',
    name: 'Blocky Head',
    slot: 'Head',
    description: 'Crisp squared-off edges.',
    headShape: 'blocky',
  },
  {
    id: 'head_slim',
    name: 'Tall Head',
    slot: 'Head',
    description: 'Slightly slimmer silhouette.',
    headShape: 'slim',
  },

  // Faces
  {
    id: 'face_smile',
    name: 'Smile',
    slot: 'Face',
    description: 'The timeless Rubix smile.',
    faceId: 'smile',
  },
  {
    id: 'face_grin',
    name: 'Big Grin',
    slot: 'Face',
    description: 'Wide open cheerful grin.',
    faceId: 'grin',
  },
  {
    id: 'face_chill',
    name: 'Chill',
    slot: 'Face',
    description: 'Relaxed brows and smirk.',
    faceId: 'chill',
  },
  {
    id: 'face_determined',
    name: 'Determined',
    slot: 'Face',
    description: 'Ready for the baseplate.',
    faceId: 'determined',
  },

  // Hats
  {
    id: 'hat_red_cap',
    name: 'Classic Red Cap',
    slot: 'Hat',
    description: 'Everyday red baseball cap.',
    hatId: 'red_cap',
  },
  {
    id: 'hat_blue_visor',
    name: 'Blue Visor',
    slot: 'Hat',
    description: 'Sun-blocking cobalt visor.',
    hatId: 'blue_visor',
  },
  {
    id: 'hat_top_hat',
    name: 'Charcoal Top Hat',
    slot: 'Hat',
    description: 'Formal hat with red band.',
    hatId: 'top_hat',
  },
  {
    id: 'hat_crown',
    name: 'Golden Crown',
    slot: 'Hat',
    description: 'Classic five-point gold crown.',
    hatId: 'crown',
  },
];

export const ALL_STARTER_ITEM_IDS = RUBIX_CATALOG.map((item) => item.id);

export function getEquippedItems(avatar: AvatarConfig): RubixItem[] {
  return RUBIX_CATALOG.filter((item) => {
    if (item.slot === 'Head') return item.headShape === avatar.headShape;
    if (item.slot === 'Face') return item.faceId === avatar.faceId;
    if (item.slot === 'Hat') return item.hatId === avatar.hatId && avatar.hatId !== 'none';
    return false;
  });
}

export function cloneAvatar(avatar: AvatarConfig): AvatarConfig {
  return {
    colors: { ...avatar.colors },
    headShape: avatar.headShape,
    faceId: avatar.faceId,
    hatId: avatar.hatId,
  };
}
