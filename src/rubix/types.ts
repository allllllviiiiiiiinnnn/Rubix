export type BodyPartKey =
  | 'head'
  | 'torso'
  | 'leftArm'
  | 'rightArm'
  | 'leftLeg'
  | 'rightLeg';

export type HeadShapeId = 'classic' | 'blocky' | 'slim';
export type FaceId = 'smile' | 'grin' | 'chill' | 'determined';
export type HatId = 'none' | 'red_cap' | 'blue_visor' | 'top_hat' | 'crown';

export interface AvatarColors {
  head: string;
  torso: string;
  leftArm: string;
  rightArm: string;
  leftLeg: string;
  rightLeg: string;
}

export interface AvatarConfig {
  colors: AvatarColors;
  headShape: HeadShapeId;
  faceId: FaceId;
  hatId: HatId;
}

export interface RubixItem {
  id: string;
  name: string;
  slot: 'Head' | 'Face' | 'Hat';
  description: string;
  headShape?: HeadShapeId;
  faceId?: FaceId;
  hatId?: HatId;
}

export interface RubixUser {
  id: number;
  username: string;
  joinedAt: string;
  avatar: AvatarConfig;
  friendIds: number[];
  ownedItemIds: string[];
}
