import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { COLORS_2016 } from './constants';
import { createNoobFaceTexture } from './textures';
import type { AvatarConfig, FaceId, HatId, HeadShapeId } from '../rubix/types';

export interface NoobRig {
  root: THREE.Group;
  hips: THREE.Group;
  neckPivot: THREE.Group;
  leftShoulder: THREE.Group;
  rightShoulder: THREE.Group;
  leftHip: THREE.Group;
  rightHip: THREE.Group;
  idleTime: number;
  walkPhase: number;
  fallTime: number;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

export interface NoobAnimResult {
  changed: boolean;
  stepped: boolean;
}

export type NoobAnimState = 'idle' | 'run' | 'jump' | 'fall';

export interface DisposableGroup {
  group: THREE.Group;
  dispose: () => void;
}

function createPlasticMat(hex: string, materials: THREE.Material[], opts?: {
  shininess?: number;
  specular?: number;
  side?: THREE.Side;
}) {
  const mat =
    opts?.shininess !== undefined
      ? new THREE.MeshPhongMaterial({
          color: hex,
          shininess: opts.shininess,
          specular: opts.specular ?? 0x444444,
          side: opts.side ?? THREE.FrontSide,
        })
      : new THREE.MeshLambertMaterial({
          color: hex,
          side: opts?.side ?? THREE.FrontSide,
        });
  materials.push(mat);
  return mat;
}

/**
 * Builds a cleanly curved curved-brim visor/cap bill along -Z.
 */
function buildCurvedBrimGeometry(
  width: number,
  length: number,
  thickness: number,
  archDrop: number,
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(width, thickness, length, 10, 1, 6);
  const pos = geo.attributes.position;
  const hw = width * 0.5;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // Normalize z: 0 at back (attached to head), 1 at front tip
    const t = Math.max(0, Math.min(1, (-z + length * 0.5) / length));
    // Taper front corners into a rounded baseball-bill silhouette
    const widthScale = 1 - Math.pow(t, 2.2) * 0.34;
    x *= widthScale;
    const nx = Math.abs(x) / Math.max(0.001, hw * widthScale);
    // Slight forward curve rounding tip
    z += Math.pow(nx, 2.0) * t * 0.2;
    // Arch downwards on the left/right edges (stronger near front)
    y -= nx * nx * archDrop * (0.35 + t * 0.65);
    // Gentle downward tilt forward
    y -= t * 0.08;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sculpted classic Roblox-style hat group aligned for a head whose top sits at `hatBaseY`.
 */
export function buildHatGroup(
  hatId: HatId,
  hatBaseY = 1.18,
  castShadow = true,
): DisposableGroup {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  if (hatId === 'red_cap') {
    const capRed = createPlasticMat('#c02820', materials, { shininess: 22, specular: 0x3a2020 });
    const darkRed = createPlasticMat('#8c1b15', materials, { shininess: 18, specular: 0x2a1414 });
    const buttonMat = createPlasticMat('#e03b31', materials, { shininess: 30, specular: 0x442222 });

    // Proper low-profile 6-panel baseball cap dome hugging the upper head
    const domeGeo = new THREE.SphereGeometry(0.675, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
    domeGeo.scale(1.0, 0.84, 1.04);
    geometries.push(domeGeo);
    const dome = new THREE.Mesh(domeGeo, capRed);
    dome.position.set(0, hatBaseY - 0.34, 0.01);
    dome.castShadow = castShadow;
    dome.receiveShadow = castShadow;
    group.add(dome);

    // Subtle dark brim band around bottom of cap dome
    const rimGeo = new THREE.TorusGeometry(0.655, 0.045, 8, 24);
    rimGeo.rotateX(Math.PI * 0.5);
    rimGeo.scale(1.0, 1.0, 1.04);
    geometries.push(rimGeo);
    const rim = new THREE.Mesh(rimGeo, darkRed);
    rim.position.set(0, hatBaseY - 0.33, 0.01);
    group.add(rim);

    // Small top button
    const btnGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.06, 12);
    geometries.push(btnGeo);
    const btn = new THREE.Mesh(btnGeo, buttonMat);
    btn.position.set(0, hatBaseY + 0.22, 0.01);
    group.add(btn);

    // Curved arched front brim
    const brimGeo = buildCurvedBrimGeometry(1.24, 0.72, 0.055, 0.14);
    geometries.push(brimGeo);
    const brim = new THREE.Mesh(brimGeo, capRed);
    brim.position.set(0, hatBaseY - 0.31, -0.78);
    brim.rotation.x = 0.05;
    brim.castShadow = castShadow;
    brim.receiveShadow = castShadow;
    group.add(brim);

    // Subtle underside darker lining on brim
    const underGeo = buildCurvedBrimGeometry(1.18, 0.68, 0.025, 0.14);
    geometries.push(underGeo);
    const under = new THREE.Mesh(underGeo, darkRed);
    under.position.set(0, hatBaseY - 0.345, -0.77);
    under.rotation.x = 0.05;
    group.add(under);
  } else if (hatId === 'blue_visor') {
    const visorBlue = createPlasticMat('#1068b2', materials, { shininess: 40, specular: 0x4b7fa8 });
    const darkNavy = createPlasticMat('#0a4475', materials, { shininess: 24, specular: 0x263f54 });

    // Clean wraparound beveled headband
    const bandProfile = [
      new THREE.Vector2(0.625, 0.0),
      new THREE.Vector2(0.68, 0.0),
      new THREE.Vector2(0.688, 0.04),
      new THREE.Vector2(0.688, 0.19),
      new THREE.Vector2(0.68, 0.23),
      new THREE.Vector2(0.625, 0.23),
      new THREE.Vector2(0.625, 0.0),
    ];
    const bandGeo = new THREE.LatheGeometry(bandProfile, 24);
    geometries.push(bandGeo);
    const band = new THREE.Mesh(bandGeo, visorBlue);
    band.position.set(0, hatBaseY - 0.38, 0);
    band.castShadow = castShadow;
    band.receiveShadow = castShadow;
    group.add(band);

    // Inner white/navy accent trim stripe along bottom edge
    const trimGeo = new THREE.TorusGeometry(0.682, 0.018, 6, 24);
    trimGeo.rotateX(Math.PI * 0.5);
    geometries.push(trimGeo);
    const trim = new THREE.Mesh(trimGeo, darkNavy);
    trim.position.set(0, hatBaseY - 0.37, 0);
    group.add(trim);

    // Curved sporty visor bill projecting forward (-Z)
    const billGeo = buildCurvedBrimGeometry(1.28, 0.74, 0.055, 0.18);
    geometries.push(billGeo);
    const bill = new THREE.Mesh(billGeo, visorBlue);
    bill.position.set(0, hatBaseY - 0.33, -0.78);
    bill.rotation.x = 0.08;
    bill.castShadow = castShadow;
    bill.receiveShadow = castShadow;
    group.add(bill);

    const underBillGeo = buildCurvedBrimGeometry(1.22, 0.7, 0.024, 0.18);
    geometries.push(underBillGeo);
    const underBill = new THREE.Mesh(underBillGeo, darkNavy);
    underBill.position.set(0, hatBaseY - 0.365, -0.77);
    underBill.rotation.x = 0.08;
    group.add(underBill);
  } else if (hatId === 'top_hat') {
    const hatBlack = createPlasticMat('#202226', materials, { shininess: 32, specular: 0x3b3f47 });
    const bandRed = createPlasticMat('#b32424', materials, { shininess: 48, specular: 0x6b2828 });

    // Classic sculpted top hat built with a single clean lathe profile (curled brim + flared crown)
    const profile: THREE.Vector2[] = [
      new THREE.Vector2(0.0, 0.04),
      new THREE.Vector2(0.56, 0.04),
      new THREE.Vector2(0.78, 0.02),
      new THREE.Vector2(0.95, 0.06),
      new THREE.Vector2(1.01, 0.12),
      new THREE.Vector2(0.98, 0.16),
      new THREE.Vector2(0.84, 0.12),
      new THREE.Vector2(0.62, 0.12),
      new THREE.Vector2(0.61, 0.35),
      new THREE.Vector2(0.65, 0.92),
      new THREE.Vector2(0.66, 1.06),
      new THREE.Vector2(0.61, 1.12),
      new THREE.Vector2(0.0, 1.13),
    ];
    const hatGeo = new THREE.LatheGeometry(profile, 28);
    // Subtle oval front-to-back warp like a classic gentleman's top hat
    hatGeo.scale(0.96, 1.0, 1.04);
    geometries.push(hatGeo);
    const hatMesh = new THREE.Mesh(hatGeo, hatBlack);
    hatMesh.position.set(0, hatBaseY - 0.14, 0);
    hatMesh.castShadow = castShadow;
    hatMesh.receiveShadow = castShadow;
    group.add(hatMesh);

    // Satin red ribbon band hugged cleanly to the lower crown
    const ribbonProfile: THREE.Vector2[] = [
      new THREE.Vector2(0.618, 0.115),
      new THREE.Vector2(0.635, 0.115),
      new THREE.Vector2(0.636, 0.32),
      new THREE.Vector2(0.618, 0.32),
    ];
    const ribbonGeo = new THREE.LatheGeometry(ribbonProfile, 28);
    ribbonGeo.scale(0.96, 1.0, 1.04);
    geometries.push(ribbonGeo);
    const ribbonMesh = new THREE.Mesh(ribbonGeo, bandRed);
    ribbonMesh.position.set(0, hatBaseY - 0.14, 0);
    group.add(ribbonMesh);
  } else if (hatId === 'crown') {
    // Classic hollow sculpted gold crown with continuous curved 8-point crest + jeweled band
    const goldMat = createPlasticMat('#e8b824', materials, {
      shininess: 95,
      specular: 0xfff0a8,
      side: THREE.DoubleSide,
    });
    const goldTrimMat = createPlasticMat('#cfa019', materials, {
      shininess: 80,
      specular: 0xffe084,
    });

    // Build continuous curved crown ring with scalloped 6-point peaks around circumference
    const radialSegs = 48;
    const heightSegs = 1;
    const pointsCount = 6;
    const baseRadius = 0.61;
    const flare = 0.11;
    const baseY = 0;
    const troughY = 0.36;
    const peakY = 0.72;

    const ringGeo = new THREE.CylinderGeometry(1, 1, 1, radialSegs, heightSegs, true);
    const pos = ringGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const angle = Math.atan2(vz, vx);
      const isTop = vy > 0;
      const wave = Math.pow(Math.max(0, (Math.cos(angle * pointsCount) + 1) * 0.5), 1.45);
      const h = isTop ? troughY + wave * (peakY - troughY) : baseY;
      const r = baseRadius + (h / peakY) * flare;
      pos.setXYZ(i, Math.cos(angle) * r, h, Math.sin(angle) * r);
    }
    ringGeo.computeVertexNormals();
    geometries.push(ringGeo);

    // Outer shell
    const crownOuter = new THREE.Mesh(ringGeo, goldMat);
    crownOuter.position.set(0, hatBaseY - 0.1, 0);
    crownOuter.castShadow = castShadow;
    crownOuter.receiveShadow = castShadow;
    group.add(crownOuter);

    const goldInnerMat = createPlasticMat('#c49314', materials, {
      shininess: 65,
      specular: 0xffe084,
      side: THREE.BackSide,
    });

    // Inner slightly recessed shell facing inward so the crown reads as solid thick metal
    const innerGeo = ringGeo.clone();
    innerGeo.scale(0.92, 0.99, 0.92);
    geometries.push(innerGeo);
    const crownInner = new THREE.Mesh(innerGeo, goldInnerMat);
    crownInner.position.set(0, hatBaseY - 0.1, 0);
    group.add(crownInner);

    // Thick beveled base rim ring
    const rimGeo = new THREE.TorusGeometry(baseRadius + 0.015, 0.055, 10, 32);
    rimGeo.rotateX(Math.PI * 0.5);
    geometries.push(rimGeo);
    const rim = new THREE.Mesh(rimGeo, goldTrimMat);
    rim.position.set(0, hatBaseY - 0.08, 0);
    group.add(rim);

    // Rounded gold finial orbs on each of the 6 peaks + inset jewel band around base
    const orbGeo = new THREE.SphereGeometry(0.068, 10, 8);
    const gemGeo = new THREE.OctahedronGeometry(0.058, 0);
    geometries.push(orbGeo, gemGeo);

    const gemColors = ['#c9242e', '#1a75d1', '#1ca357'];
    const gemMats = gemColors.map((hex) =>
      createPlasticMat(hex, materials, { shininess: 110, specular: 0xffffff }),
    );

    for (let i = 0; i < pointsCount; i++) {
      const a = (i * Math.PI * 2) / pointsCount;
      const peakR = baseRadius + flare;
      const orb = new THREE.Mesh(orbGeo, goldMat);
      orb.position.set(
        Math.cos(a) * peakR,
        hatBaseY - 0.1 + peakY + 0.015,
        Math.sin(a) * peakR,
      );
      group.add(orb);

      const gem = new THREE.Mesh(gemGeo, gemMats[i % gemMats.length]);
      gem.scale.set(1, 1.1, 0.55);
      gem.position.set(
        Math.cos(a) * (baseRadius + 0.055),
        hatBaseY + 0.09,
        Math.sin(a) * (baseRadius + 0.055),
      );
      gem.lookAt(
        Math.cos(a) * 3,
        hatBaseY + 0.09,
        Math.sin(a) * 3,
      );
      group.add(gem);
    }

    // Inner crimson velvet cap lining at the bottom inside of the crown
    const velvetMat = createPlasticMat('#731218', materials);
    const linerGeo = new THREE.CylinderGeometry(baseRadius * 0.89, baseRadius * 0.89, 0.3, 20);
    geometries.push(linerGeo);
    const liner = new THREE.Mesh(linerGeo, velvetMat);
    liner.position.set(0, hatBaseY + 0.06, 0);
    group.add(liner);
  }

  return {
    group,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/**
 * Builds just the classic R6 Head + optional Face + optional Hat (reused by both
 * createR6Noob and the real 3D catalog item thumbnail renderer).
 */
export function buildHeadAssembly(
  headShape: HeadShapeId,
  headColor: string,
  faceId: FaceId | null,
  hatId: HatId = 'none',
  castShadow = true,
): DisposableGroup {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const subDisposables: (() => void)[] = [];

  const headMat = createPlasticMat(headColor, materials, {
    shininess: 28,
    specular: 0x333333,
  });

  let headGeo: THREE.BufferGeometry;
  let faceRadius = 0.642;
  let faceHeight = 0.88;
  let faceY = 0.61;
  let hatBaseY = 1.18;

  if (headShape === 'blocky') {
    headGeo = new RoundedBoxGeometry(1.22, 1.22, 1.22, 2, 0.08);
    const headMesh = new THREE.Mesh(headGeo, headMat);
    headMesh.position.set(0, 0.61, 0);
    headMesh.castShadow = castShadow;
    headMesh.receiveShadow = castShadow;
    group.add(headMesh);
    geometries.push(headGeo);
    faceRadius = 0.625;
  } else if (headShape === 'slim') {
    const slimProfile: THREE.Vector2[] = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.32, 0.0),
      new THREE.Vector2(0.42, 0.03),
      new THREE.Vector2(0.5, 0.09),
      new THREE.Vector2(0.55, 0.2),
      new THREE.Vector2(0.56, 0.34),
      new THREE.Vector2(0.56, 1.04),
      new THREE.Vector2(0.55, 1.16),
      new THREE.Vector2(0.49, 1.26),
      new THREE.Vector2(0.4, 1.32),
      new THREE.Vector2(0.3, 1.34),
      new THREE.Vector2(0.0, 1.34),
    ];
    headGeo = new THREE.LatheGeometry(slimProfile, 24);
    geometries.push(headGeo);
    const headMesh = new THREE.Mesh(headGeo, headMat);
    headMesh.castShadow = castShadow;
    headMesh.receiveShadow = castShadow;
    group.add(headMesh);
    faceRadius = 0.567;
    faceHeight = 0.92;
    faceY = 0.68;
    hatBaseY = 1.29;
  } else {
    const headProfile: THREE.Vector2[] = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.36, 0.0),
      new THREE.Vector2(0.46, 0.02),
      new THREE.Vector2(0.55, 0.07),
      new THREE.Vector2(0.61, 0.16),
      new THREE.Vector2(0.635, 0.28),
      new THREE.Vector2(0.635, 0.94),
      new THREE.Vector2(0.61, 1.06),
      new THREE.Vector2(0.55, 1.15),
      new THREE.Vector2(0.46, 1.2),
      new THREE.Vector2(0.36, 1.22),
      new THREE.Vector2(0.0, 1.22),
    ];
    headGeo = new THREE.LatheGeometry(headProfile, 24);
    geometries.push(headGeo);
    const headMesh = new THREE.Mesh(headGeo, headMat);
    headMesh.castShadow = castShadow;
    headMesh.receiveShadow = castShadow;
    group.add(headMesh);
  }

  if (faceId !== null) {
    const faceTex = createNoobFaceTexture(faceId);
    subDisposables.push(() => faceTex.dispose());

    let faceGeo: THREE.BufferGeometry;
    if (headShape === 'blocky') {
      faceGeo = new THREE.PlaneGeometry(0.95, 0.95);
    } else {
      const faceArc = Math.PI * 0.56;
      faceGeo = new THREE.CylinderGeometry(
        faceRadius,
        faceRadius,
        faceHeight,
        14,
        1,
        true,
        Math.PI - faceArc * 0.5,
        faceArc,
      );
      const uvAttr = faceGeo.attributes.uv;
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setX(i, 1 - uvAttr.getX(i));
      }
      uvAttr.needsUpdate = true;
    }
    geometries.push(faceGeo);

    const faceMat = new THREE.MeshBasicMaterial({
      map: faceTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    materials.push(faceMat);

    const faceMesh = new THREE.Mesh(faceGeo, faceMat);
    if (headShape === 'blocky') {
      faceMesh.rotation.y = Math.PI;
      faceMesh.position.set(0, faceY, -0.625);
    } else {
      faceMesh.position.set(0, faceY, 0);
    }
    group.add(faceMesh);
  }

  if (hatId !== 'none') {
    const hat = buildHatGroup(hatId, hatBaseY, castShadow);
    group.add(hat.group);
    subDisposables.push(hat.dispose);
  }

  return {
    group,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      subDisposables.forEach((fn) => fn());
    },
  };
}

/**
 * Authentic 2016 Roblox/Rubix R6 character rig supporting customized body-part colors,
 * head shapes, classic faces, and sculpted 3D hats.
 */
export function createR6Noob(avatar?: AvatarConfig): NoobRig {
  const root = new THREE.Group();
  root.name = 'RubixR6';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const headColor = avatar?.colors.head ?? COLORS_2016.NOOB_HEAD;
  const torsoColor = avatar?.colors.torso ?? COLORS_2016.NOOB_TORSO;
  const leftArmColor = avatar?.colors.leftArm ?? COLORS_2016.NOOB_ARM;
  const rightArmColor = avatar?.colors.rightArm ?? COLORS_2016.NOOB_ARM;
  const leftLegColor = avatar?.colors.leftLeg ?? COLORS_2016.NOOB_LEG;
  const rightLegColor = avatar?.colors.rightLeg ?? COLORS_2016.NOOB_LEG;
  const headShape = avatar?.headShape ?? 'classic';
  const faceId = avatar?.faceId ?? 'smile';
  const hatId = avatar?.hatId ?? 'none';

  const torsoMat = createPlasticMat(torsoColor, materials);
  const leftArmMat = createPlasticMat(leftArmColor, materials);
  const rightArmMat = createPlasticMat(rightArmColor, materials);
  const leftLegMat = createPlasticMat(leftLegColor, materials);
  const rightLegMat = createPlasticMat(rightLegColor, materials);

  const hips = new THREE.Group();
  hips.position.set(0, 2.0, 0);
  root.add(hips);

  // Torso (2 x 2 x 1)
  const torsoGeo = new RoundedBoxGeometry(2.0, 2.0, 1.0, 1, 0.05);
  geometries.push(torsoGeo);
  const torsoMesh = new THREE.Mesh(torsoGeo, torsoMat);
  torsoMesh.position.set(0, 1.0, 0);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  hips.add(torsoMesh);

  // Neck Pivot + Head + Face + Hat
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 2.0, 0);
  hips.add(neckPivot);

  const headAssembly = buildHeadAssembly(headShape, headColor, faceId, hatId, true);
  neckPivot.add(headAssembly.group);

  // Arms (1 x 2 x 1)
  const armGeo = new RoundedBoxGeometry(1.0, 2.0, 1.0, 1, 0.05);
  geometries.push(armGeo);

  const leftShoulder = new THREE.Group();
  leftShoulder.position.set(-1.5, 1.6, 0);
  hips.add(leftShoulder);
  const leftArmMesh = new THREE.Mesh(armGeo, leftArmMat);
  leftArmMesh.position.set(0, -0.6, 0);
  leftArmMesh.castShadow = true;
  leftArmMesh.receiveShadow = true;
  leftShoulder.add(leftArmMesh);

  const rightShoulder = new THREE.Group();
  rightShoulder.position.set(1.5, 1.6, 0);
  hips.add(rightShoulder);
  const rightArmMesh = new THREE.Mesh(armGeo, rightArmMat);
  rightArmMesh.position.set(0, -0.6, 0);
  rightArmMesh.castShadow = true;
  rightArmMesh.receiveShadow = true;
  rightShoulder.add(rightArmMesh);

  // Legs (1 x 2 x 1)
  const legGeo = new RoundedBoxGeometry(1.0, 2.0, 1.0, 1, 0.05);
  geometries.push(legGeo);

  const leftHip = new THREE.Group();
  leftHip.position.set(-0.5, 0.0, 0);
  hips.add(leftHip);
  const leftLegMesh = new THREE.Mesh(legGeo, leftLegMat);
  leftLegMesh.position.set(0, -1.0, 0);
  leftLegMesh.castShadow = true;
  leftLegMesh.receiveShadow = true;
  leftHip.add(leftLegMesh);

  const rightHip = new THREE.Group();
  rightHip.position.set(0.5, 0.0, 0);
  hips.add(rightHip);
  const rightLegMesh = new THREE.Mesh(legGeo, rightLegMat);
  rightLegMesh.position.set(0, -1.0, 0);
  rightLegMesh.castShadow = true;
  rightLegMesh.receiveShadow = true;
  rightHip.add(rightLegMesh);

  return {
    root,
    hips,
    neckPivot,
    leftShoulder,
    rightShoulder,
    leftHip,
    rightHip,
    idleTime: 0,
    walkPhase: 0,
    fallTime: 0,
    setVisible: (visible: boolean) => {
      root.visible = visible;
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      headAssembly.dispose();
    },
  };
}

const TWO_PI = Math.PI * 2;
const IDLE_PERIOD = TWO_PI / 1.4;
const FALL_PERIOD = TWO_PI / 7.5;

const _animResult: NoobAnimResult = { changed: false, stepped: false };

/**
 * Updates classic 2016 R6 animations using phase accumulation.
 * Signals `stepped = true` exactly when a foot crosses the bottom of the walk stride.
 */
export function updateNoobAnimation(
  rig: NoobRig,
  state: NoobAnimState,
  horizontalSpeed: number,
  dt: number,
  afkRest = false,
): NoobAnimResult {
  const k = 1 - Math.exp(-12 * dt);

  let targetLArmX = 0;
  let targetRArmX = 0;
  let targetLArmZ = 0;
  let targetRArmZ = 0;
  let targetLLegX = 0;
  let targetRLegX = 0;
  let targetLLegZ = 0;
  let targetRLegZ = 0;
  let targetHipsY = 2.0;
  let targetHipsRotX = 0;
  let targetNeckX = 0;
  let stepped = false;

  if (state === 'idle') {
    rig.fallTime = 0;
    if (afkRest) {
      targetLArmZ = -0.05;
      targetRArmZ = 0.05;
    } else {
      rig.idleTime = (rig.idleTime + dt) % IDLE_PERIOD;
      const sway = Math.sin(rig.idleTime * 1.4) * 0.035;
      targetLArmZ = -0.05 - sway * 0.4;
      targetRArmZ = 0.05 + sway * 0.4;
      targetLArmX = sway * 0.5;
      targetRArmX = -sway * 0.5;
    }
  } else if (state === 'run') {
    rig.fallTime = 0;
    const speedRatio = Math.min(1.0, Math.max(0.25, horizontalSpeed / 16));
    const prevPhase = rig.walkPhase;
    const rawNext = prevPhase + dt * 8.4 * speedRatio;
    const prevStep = Math.floor(prevPhase / Math.PI);
    const nextStep = Math.floor(rawNext / Math.PI);
    if (nextStep > prevStep && speedRatio > 0.35) {
      stepped = true;
    }
    rig.walkPhase = rawNext % TWO_PI;

    const swing = Math.sin(rig.walkPhase) * 0.85 * speedRatio;
    targetLArmX = swing;
    targetRArmX = -swing;
    targetLArmZ = -0.06;
    targetRArmZ = 0.06;
    targetLLegX = -swing;
    targetRLegX = swing;
    targetHipsY = 2.0 + Math.abs(Math.cos(rig.walkPhase)) * 0.07 * speedRatio;
    targetHipsRotX = -0.04 * speedRatio;
    targetNeckX = 0.03 * speedRatio;
  } else if (state === 'jump') {
    rig.fallTime = 0;
    targetLArmX = Math.PI * 0.85;
    targetRArmX = Math.PI * 0.85;
    targetLArmZ = -0.12;
    targetRArmZ = 0.12;
    targetLLegX = 0.06;
    targetRLegX = -0.06;
  } else if (state === 'fall') {
    rig.fallTime = (rig.fallTime + dt) % FALL_PERIOD;
    const flail = Math.sin(rig.fallTime * 7.5) * 0.07;
    targetLArmX = Math.PI * 0.9 + flail;
    targetRArmX = Math.PI * 0.9 - flail;
    targetLArmZ = -0.2;
    targetRArmZ = 0.2;
    targetLLegX = -0.05;
    targetRLegX = 0.05;
    targetLLegZ = -0.04;
    targetRLegZ = 0.04;
  }

  let changed = false;
  const eps = 0.0005;

  const stepVal = (current: number, target: number): number => {
    const diff = target - current;
    if (Math.abs(diff) <= eps) return target;
    changed = true;
    return current + diff * k;
  };

  rig.leftShoulder.rotation.x = stepVal(rig.leftShoulder.rotation.x, targetLArmX);
  rig.rightShoulder.rotation.x = stepVal(rig.rightShoulder.rotation.x, targetRArmX);
  rig.leftShoulder.rotation.z = stepVal(rig.leftShoulder.rotation.z, targetLArmZ);
  rig.rightShoulder.rotation.z = stepVal(rig.rightShoulder.rotation.z, targetRArmZ);

  rig.leftHip.rotation.x = stepVal(rig.leftHip.rotation.x, targetLLegX);
  rig.rightHip.rotation.x = stepVal(rig.rightHip.rotation.x, targetRLegX);
  rig.leftHip.rotation.z = stepVal(rig.leftHip.rotation.z, targetLLegZ);
  rig.rightHip.rotation.z = stepVal(rig.rightHip.rotation.z, targetRLegZ);

  rig.hips.position.y = stepVal(rig.hips.position.y, targetHipsY);
  rig.hips.rotation.x = stepVal(rig.hips.rotation.x, targetHipsRotX);
  rig.neckPivot.rotation.x = stepVal(rig.neckPivot.rotation.x, targetNeckX);

  _animResult.changed = changed;
  _animResult.stepped = stepped;
  return _animResult;
}
