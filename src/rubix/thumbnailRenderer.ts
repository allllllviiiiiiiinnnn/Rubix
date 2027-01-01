import * as THREE from 'three';
import { COLORS_2016, WORLD } from '../game/constants';
import { buildHatGroup, buildHeadAssembly, createR6Noob } from '../game/noobRig';
import {
  createSpawnDecalTexture,
  createStudTextures,
  createSunDiscTexture,
} from '../game/textures';
import { DEFAULT_AVATAR } from './catalog';
import type { AvatarConfig, RubixItem } from './types';

let sharedRenderer: THREE.WebGLRenderer | null = null;
let webglUnavailable = false;
const snapshotCache = new Map<string, string>();

function getSharedRenderer(): THREE.WebGLRenderer | null {
  if (webglUnavailable) return null;
  if (sharedRenderer) return sharedRenderer;

  try {
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'default',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setPixelRatio(1);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    sharedRenderer = renderer;
    return renderer;
  } catch {
    webglUnavailable = true;
    return null;
  }
}

export function getAvatarCacheKey(avatar: AvatarConfig, variant: 'headshot' | 'full'): string {
  return [
    'av',
    variant,
    avatar.headShape,
    avatar.faceId,
    avatar.hatId,
    avatar.colors.head,
    avatar.colors.torso,
    avatar.colors.leftArm,
    avatar.colors.rightArm,
    avatar.colors.leftLeg,
    avatar.colors.rightLeg,
  ].join('|');
}

function addStudioLights(scene: THREE.Scene) {
  const hemi = new THREE.HemisphereLight('#ffffff', '#8c96a2', 1.3);
  scene.add(hemi);

  const key = new THREE.DirectionalLight('#fff8ec', 1.35);
  key.position.set(5, 8, 7);
  scene.add(key);

  const rim = new THREE.DirectionalLight('#b9d8f7', 0.7);
  rim.position.set(-5, 5, -5);
  scene.add(rim);
}

/**
 * Renders a REAL 3D WebGL snapshot of the actual R6 avatar rig (headshot or full body).
 */
export function renderAvatarThumbnail(
  avatar: AvatarConfig,
  variant: 'headshot' | 'full',
): string | null {
  const key = getAvatarCacheKey(avatar, variant);
  const cached = snapshotCache.get(key);
  if (cached) return cached;

  const renderer = getSharedRenderer();
  if (!renderer) return null;

  const w = variant === 'headshot' ? 256 : 320;
  const h = variant === 'headshot' ? 256 : 400;
  renderer.setSize(w, h, false);

  const prevShadow = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#eaeef2');
  addStudioLights(scene);

  const rig = createR6Noob(avatar);
  rig.root.rotation.y = Math.PI;
  scene.add(rig.root);

  const camera = new THREE.PerspectiveCamera(variant === 'headshot' ? 32 : 34, w / h, 0.2, 50);

  if (variant === 'headshot') {
    const hatOffset =
      avatar.hatId === 'top_hat' ? 0.42 : avatar.hatId === 'crown' ? 0.28 : 0.14;
    const targetY = 4.65 + hatOffset * 0.65;
    camera.position.set(1.55, targetY + 0.42, 4.9 + hatOffset * 0.65);
    camera.lookAt(0, targetY, 0);
  } else {
    // Classic slightly-angled 3D portrait showing limbs, face, and hat cleanly
    rig.leftShoulder.rotation.z = -0.06;
    rig.rightShoulder.rotation.z = 0.06;
    rig.leftShoulder.rotation.x = 0.08;
    rig.rightShoulder.rotation.x = -0.08;
    const extraH = avatar.hatId === 'top_hat' ? 0.4 : 0;
    camera.position.set(2.85, 4.25 + extraH * 0.3, 9.8 + extraH * 0.5);
    camera.lookAt(0, 2.75 + extraH * 0.3, 0);
  }

  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');

  rig.dispose();
  renderer.shadowMap.enabled = prevShadow;
  snapshotCache.set(key, url);
  return url;
}

/**
 * Renders a REAL 3D WebGL catalog thumbnail of an actual head shape, face, or hat mesh.
 */
export function renderItemThumbnail(item: RubixItem): string | null {
  const key = `item|${item.id}`;
  const cached = snapshotCache.get(key);
  if (cached) return cached;

  const renderer = getSharedRenderer();
  if (!renderer) return null;

  const size = 224;
  renderer.setSize(size, size, false);

  const prevShadow = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#eff2f4');
  addStudioLights(scene);

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 40);
  let disposeTarget: () => void = () => {};

  if (item.slot === 'Head') {
    const head = buildHeadAssembly(item.headShape ?? 'classic', '#a3a2a5', null, 'none', false);
    head.group.rotation.y = Math.PI - 0.38;
    scene.add(head.group);
    camera.position.set(0.35, 1.05, 3.6);
    camera.lookAt(0, 0.62, 0);
    disposeTarget = head.dispose;
  } else if (item.slot === 'Face') {
    const head = buildHeadAssembly('classic', '#f5cd30', item.faceId ?? 'smile', 'none', false);
    head.group.rotation.y = Math.PI;
    scene.add(head.group);
    camera.position.set(0, 0.66, 3.25);
    camera.lookAt(0, 0.61, 0);
    disposeTarget = head.dispose;
  } else if (item.slot === 'Hat' && item.hatId && item.hatId !== 'none') {
    const hat = buildHatGroup(item.hatId, 0, false);
    // Face front (-Z) toward camera (+Z) at classic Roblox 3/4 catalog angle
    hat.group.rotation.y = Math.PI - 0.45;
    scene.add(hat.group);

    // Frame tightly around bounding box so every hat fills the thumbnail neatly
    hat.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(hat.group);
    const center = new THREE.Vector3();
    const boxSize = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(boxSize);

    const maxDim = Math.max(boxSize.x, boxSize.y, boxSize.z, 0.6);
    const dist = (maxDim / (2 * Math.tan(THREE.MathUtils.degToRad(16)))) * 1.48;
    camera.position.set(center.x + dist * 0.14, center.y + dist * 0.36, center.z + dist * 0.92);
    camera.lookAt(center);
    disposeTarget = hat.dispose;
  }

  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');

  disposeTarget();
  renderer.shadowMap.enabled = prevShadow;
  snapshotCache.set(key, url);
  return url;
}

/**
 * Renders a REAL 3D WebGL thumbnail of the actual Baseplate game world (studs, spawn pad,
 * sun + real shadow, flat sky blue, and the user's real R6 character).
 */
export function renderBaseplateThumbnail(avatar?: AvatarConfig): string | null {
  const effectiveAvatar = avatar ?? DEFAULT_AVATAR;
  const key = `baseplate_thumb|${getAvatarCacheKey(effectiveAvatar, 'full')}`;
  const cached = snapshotCache.get(key);
  if (cached) return cached;

  const renderer = getSharedRenderer();
  if (!renderer) return null;

  const w = 640;
  const h = 360;
  renderer.setSize(w, h, false);

  const prevShadow = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS_2016.SKY_FLAT);

  const hemi = new THREE.HemisphereLight(COLORS_2016.SKY_HEMI, COLORS_2016.GROUND_HEMI, 1.05);
  scene.add(hemi);

  const sunOffset = new THREE.Vector3(36, 68, 42);
  const sunLight = new THREE.DirectionalLight(COLORS_2016.SUN_LIGHT, 1.45);
  sunLight.position.copy(sunOffset);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(512, 512);
  sunLight.shadow.camera.near = 25;
  sunLight.shadow.camera.far = 140;
  sunLight.shadow.camera.left = -20;
  sunLight.shadow.camera.right = 20;
  sunLight.shadow.camera.top = 20;
  sunLight.shadow.camera.bottom = -20;
  sunLight.shadow.bias = -0.0012;
  scene.add(sunLight);

  const sunTex = createSunDiscTexture();
  const sunMat = new THREE.SpriteMaterial({ map: sunTex, transparent: true, depthWrite: false });
  const sunSprite = new THREE.Sprite(sunMat);
  sunSprite.scale.set(90, 90, 1);
  sunSprite.position.set(160, 120, -240);
  scene.add(sunSprite);

  const baseTopStuds = createStudTextures(COLORS_2016.BASEPLATE, WORLD.BASEPLATE_SIZE, WORLD.BASEPLATE_SIZE);
  const baseSideStuds = createStudTextures(COLORS_2016.BASEPLATE, WORLD.BASEPLATE_SIZE, WORLD.BASEPLATE_THICKNESS);
  const baseTopMat = new THREE.MeshLambertMaterial({ map: baseTopStuds.map });
  const baseSideMat = new THREE.MeshLambertMaterial({ map: baseSideStuds.map });
  const baseGeo = new THREE.BoxGeometry(WORLD.BASEPLATE_SIZE, WORLD.BASEPLATE_THICKNESS, WORLD.BASEPLATE_SIZE);
  const baseplate = new THREE.Mesh(baseGeo, [
    baseSideMat, baseSideMat, baseTopMat, baseSideMat, baseSideMat, baseSideMat,
  ]);
  baseplate.position.set(0, -WORLD.BASEPLATE_THICKNESS * 0.5, 0);
  baseplate.receiveShadow = true;
  scene.add(baseplate);

  const spawnTopStuds = createStudTextures(COLORS_2016.SPAWN_LOCATION, WORLD.SPAWN_SIZE, WORLD.SPAWN_SIZE);
  const spawnSideStuds = createStudTextures(COLORS_2016.SPAWN_LOCATION, WORLD.SPAWN_SIZE, WORLD.SPAWN_HEIGHT);
  const spawnTopMat = new THREE.MeshLambertMaterial({ map: spawnTopStuds.map });
  const spawnSideMat = new THREE.MeshLambertMaterial({ map: spawnSideStuds.map });
  const spawnGeo = new THREE.BoxGeometry(WORLD.SPAWN_SIZE, WORLD.SPAWN_HEIGHT, WORLD.SPAWN_SIZE);
  const spawnMesh = new THREE.Mesh(spawnGeo, [
    spawnSideMat, spawnSideMat, spawnTopMat, spawnSideMat, spawnSideMat, spawnSideMat,
  ]);
  spawnMesh.position.set(0, WORLD.SPAWN_HEIGHT * 0.5, 0);
  spawnMesh.castShadow = true;
  spawnMesh.receiveShadow = true;
  scene.add(spawnMesh);

  const decalTex = createSpawnDecalTexture();
  const decalGeo = new THREE.PlaneGeometry(WORLD.SPAWN_SIZE - 0.8, WORLD.SPAWN_SIZE - 0.8);
  const decalMat = new THREE.MeshLambertMaterial({
    map: decalTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const decal = new THREE.Mesh(decalGeo, decalMat);
  decal.rotation.x = -Math.PI * 0.5;
  decal.position.set(0, WORLD.SPAWN_TOP_Y + 0.02, 0);
  decal.receiveShadow = true;
  scene.add(decal);

  const rig = createR6Noob(effectiveAvatar);
  rig.root.position.set(0, WORLD.SPAWN_TOP_Y, 0);
  rig.root.rotation.y = Math.PI - 0.25;
  rig.leftShoulder.rotation.z = -0.06;
  rig.rightShoulder.rotation.z = 0.06;
  scene.add(rig.root);

  const camera = new THREE.PerspectiveCamera(48, w / h, 0.2, 600);
  camera.position.set(11.5, 9.2, 16.5);
  camera.lookAt(0, 2.2, 0);

  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');

  rig.dispose();
  baseGeo.dispose();
  baseTopMat.dispose();
  baseSideMat.dispose();
  baseTopStuds.dispose();
  baseSideStuds.dispose();
  spawnGeo.dispose();
  spawnTopMat.dispose();
  spawnSideMat.dispose();
  spawnTopStuds.dispose();
  spawnSideStuds.dispose();
  decalGeo.dispose();
  decalMat.dispose();
  decalTex.dispose();
  sunMat.dispose();
  sunTex.dispose();

  renderer.shadowMap.enabled = prevShadow;
  snapshotCache.set(key, url);
  return url;
}
