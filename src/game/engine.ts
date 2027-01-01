import * as THREE from 'three';
import { CAMERA_2016, COLORS_2016, WORLD } from './constants';
import { createR6Noob, updateNoobAnimation, type NoobAnimState, type NoobRig } from './noobRig';
import {
  createInitialPlayerState,
  stepPlayerPhysics,
  type InputState,
  type PhysicsEvents,
} from './physics';
import { createRobloxSounds } from './sound';
import type { AvatarConfig } from '../rubix/types';
import {
  createInletTexture,
  createSpawnDecalTexture,
  createStudTextures,
  createSunDiscTexture,
} from './textures';

export type FpsMode = 'vsync' | '120' | '200' | 'uncapped';

const FPS_MODE_STORAGE_KEY = 'rubix_fps_mode_v3';

export function loadSavedFpsMode(): FpsMode {
  try {
    const raw = window.localStorage.getItem(FPS_MODE_STORAGE_KEY);
    if (raw === '120' || raw === '200' || raw === 'uncapped' || raw === 'vsync') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'vsync';
}

export function getNextFpsMode(current: FpsMode): FpsMode {
  switch (current) {
    case 'vsync':
      return '120';
    case '120':
      return '200';
    case '200':
      return 'uncapped';
    case 'uncapped':
      return 'vsync';
  }
}

export function getFpsModeSuffix(mode: FpsMode): string {
  switch (mode) {
    case 'vsync':
      return '';
    case '120':
      return ' (120)';
    case '200':
      return ' (200)';
    case 'uncapped':
      return ' (MAX)';
  }
}

export interface RemotePlayerData {
  id: number;
  username: string;
  avatar: AvatarConfig;
  x: number;
  y: number;
  z: number;
  facingYaw: number;
  animState: NoobAnimState;
}

export interface GameEngineCallbacks {
  onToggleTablist: () => void;
  onFocusChat: () => void;
  onWebGLUnavailable: () => void;
  onShiftLockChange?: (enabled: boolean) => void;
  onToggleMenu?: () => void;
  onLocalTransform?: (
    x: number,
    y: number,
    z: number,
    facingYaw: number,
    animState: NoobAnimState,
  ) => void;
  bubbleAnchorRef?: { current: HTMLDivElement | null };
  fpsRef?: { current: HTMLElement | null };
  fpsModeRef?: { current: FpsMode };
  avatar?: AvatarConfig;
}

export interface GameEngineHandle {
  setFpsMode: (mode: FpsMode) => void;
  setMenuOpen: (open: boolean) => void;
  resetAvatar: () => void;
  upsertRemotePlayer: (data: RemotePlayerData) => void;
  updateRemotePlayer: (
    id: number,
    x: number,
    y: number,
    z: number,
    facingYaw: number,
    animState: NoobAnimState,
  ) => void;
  removeRemotePlayer: (id: number) => void;
  showRemoteBubble: (id: number, text: string) => void;
  dispose: () => void;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function mountRobloxEngine(
  container: HTMLElement,
  callbacks: GameEngineCallbacks,
): GameEngineHandle {
  const isSoftwareGl = detectSoftwareWebGL();
  const sounds = createRobloxSounds();

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      // Zero MSAA, no alpha compositor blend, no stencil buffer = lowest GPU cost
      antialias: false,
      alpha: false,
      stencil: false,
      powerPreference: 'default',
    });
  } catch {
    callbacks.onWebGLUnavailable();
    return {
      setFpsMode: () => {},
      setMenuOpen: () => {},
      resetAvatar: () => {},
      upsertRemotePlayer: () => {},
      updateRemotePlayer: () => {},
      removeRemotePlayer: () => {},
      showRemoteBubble: () => {},
      dispose: () => {
        sounds.dispose();
      },
    };
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setPixelRatio(1);
  renderer.setSize(
    container.clientWidth || window.innerWidth,
    container.clientHeight || window.innerHeight,
  );
  // Lightweight real-time shadows using tight player-following 512x512 PCF shadow map
  // Disable autoUpdate so shadows only refresh when the player moves/animates (max 60 Hz)
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.tabIndex = 0;

  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  // Solid flat sky color with visible sun disc & directional shadows
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS_2016.SKY_FLAT);

  const camera = new THREE.PerspectiveCamera(
    70,
    (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
    0.2,
    950,
  );

  // Balanced hemisphere + directional sun light
  const hemiLight = new THREE.HemisphereLight(
    COLORS_2016.SKY_HEMI,
    COLORS_2016.GROUND_HEMI,
    1.05,
  );
  hemiLight.matrixAutoUpdate = false;
  hemiLight.updateMatrix();
  scene.add(hemiLight);

  // Crisp 1024x1024 light-space texel-snapped directional shadow map
  // Covers local player + nearby multiplayer players with zero diagonal shimmer or acne
  const SHADOW_MAP_SIZE = 1024;
  const SHADOW_HALF_EXTENT = 24;
  const SHADOW_TEXEL_SIZE = (SHADOW_HALF_EXTENT * 2) / SHADOW_MAP_SIZE;
  const _sunOffset = new THREE.Vector3(36, 68, 42);
  const _sunDir = _sunOffset.clone().normalize();
  const _sunRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), _sunDir).normalize();
  const _sunUp = new THREE.Vector3().crossVectors(_sunDir, _sunRight).normalize();
  const _snapVec = new THREE.Vector3();

  const snapShadowToLightSpace = (tx: number, ty: number, tz: number) => {
    _snapVec.set(tx, ty, tz);
    const rx = Math.round(_snapVec.dot(_sunRight) / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;
    const ry = Math.round(_snapVec.dot(_sunUp) / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;
    const rz = _snapVec.dot(_sunDir);
    sunLight.target.position
      .set(0, 0, 0)
      .addScaledVector(_sunRight, rx)
      .addScaledVector(_sunUp, ry)
      .addScaledVector(_sunDir, rz);
    sunLight.position.copy(sunLight.target.position).add(_sunOffset);
    sunLight.target.updateMatrixWorld();
  };

  const sunLight = new THREE.DirectionalLight(COLORS_2016.SUN_LIGHT, 1.45);
  sunLight.position.copy(_sunOffset);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  sunLight.shadow.camera.near = 15;
  sunLight.shadow.camera.far = 160;
  sunLight.shadow.camera.left = -SHADOW_HALF_EXTENT;
  sunLight.shadow.camera.right = SHADOW_HALF_EXTENT;
  sunLight.shadow.camera.top = SHADOW_HALF_EXTENT;
  sunLight.shadow.camera.bottom = -SHADOW_HALF_EXTENT;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);
  scene.add(sunLight.target);
  snapShadowToLightSpace(0, WORLD.SPAWN_TOP_Y, 0);

  // Visible sun disc floating at sky infinity along the exact directional light vector
  const sunTex = createSunDiscTexture();
  const sunMat = new THREE.SpriteMaterial({
    map: sunTex,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const sunSprite = new THREE.Sprite(sunMat);
  sunSprite.scale.set(145, 145, 1);
  sunSprite.renderOrder = -1;
  scene.add(sunSprite);

  // Baseplate (160 x 16 x 160) — MeshLambertMaterial so it receives sunlight & shadows
  const baseTopStuds = createStudTextures(
    COLORS_2016.BASEPLATE,
    WORLD.BASEPLATE_SIZE,
    WORLD.BASEPLATE_SIZE,
  );
  const baseSideStuds = createStudTextures(
    COLORS_2016.BASEPLATE,
    WORLD.BASEPLATE_SIZE,
    WORLD.BASEPLATE_THICKNESS,
  );
  const baseInletTex = createInletTexture(
    COLORS_2016.BASEPLATE_UNDERSIDE,
    WORLD.BASEPLATE_SIZE,
    WORLD.BASEPLATE_SIZE,
  );

  const baseTopMat = new THREE.MeshLambertMaterial({ map: baseTopStuds.map });
  const baseSideMat = new THREE.MeshLambertMaterial({ map: baseSideStuds.map });
  const baseBottomMat = new THREE.MeshLambertMaterial({ map: baseInletTex });

  const baseGeo = new THREE.BoxGeometry(
    WORLD.BASEPLATE_SIZE,
    WORLD.BASEPLATE_THICKNESS,
    WORLD.BASEPLATE_SIZE,
  );
  const baseplate = new THREE.Mesh(baseGeo, [
    baseSideMat,
    baseSideMat,
    baseTopMat,
    baseBottomMat,
    baseSideMat,
    baseSideMat,
  ]);
  baseplate.position.set(0, -WORLD.BASEPLATE_THICKNESS * 0.5, 0);
  baseplate.receiveShadow = true;
  baseplate.matrixAutoUpdate = false;
  baseplate.updateMatrix();
  scene.add(baseplate);

  // SpawnLocation (12 x 1 x 12) centered on top of Baseplate
  const spawnTopStuds = createStudTextures(
    COLORS_2016.SPAWN_LOCATION,
    WORLD.SPAWN_SIZE,
    WORLD.SPAWN_SIZE,
  );
  const spawnSideStuds = createStudTextures(
    COLORS_2016.SPAWN_LOCATION,
    WORLD.SPAWN_SIZE,
    WORLD.SPAWN_HEIGHT,
  );
  const spawnTopMat = new THREE.MeshLambertMaterial({ map: spawnTopStuds.map });
  const spawnSideMat = new THREE.MeshLambertMaterial({ map: spawnSideStuds.map });

  const spawnGeo = new THREE.BoxGeometry(
    WORLD.SPAWN_SIZE,
    WORLD.SPAWN_HEIGHT,
    WORLD.SPAWN_SIZE,
  );
  const spawnMesh = new THREE.Mesh(spawnGeo, [
    spawnSideMat,
    spawnSideMat,
    spawnTopMat,
    spawnSideMat,
    spawnSideMat,
    spawnSideMat,
  ]);
  spawnMesh.position.set(0, WORLD.SPAWN_HEIGHT * 0.5, 0);
  spawnMesh.castShadow = true;
  spawnMesh.receiveShadow = true;
  spawnMesh.matrixAutoUpdate = false;
  spawnMesh.updateMatrix();
  scene.add(spawnMesh);

  // Classic SpawnLocation decal on top face (receives shadows, polygonOffset prevents z-fighting)
  const spawnDecalTex = createSpawnDecalTexture();
  const spawnDecalGeo = new THREE.PlaneGeometry(WORLD.SPAWN_SIZE - 0.8, WORLD.SPAWN_SIZE - 0.8);
  const spawnDecalMat = new THREE.MeshLambertMaterial({
    map: spawnDecalTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const spawnDecal = new THREE.Mesh(spawnDecalGeo, spawnDecalMat);
  spawnDecal.rotation.x = -Math.PI * 0.5;
  spawnDecal.position.set(0, WORLD.SPAWN_TOP_Y + 0.02, 0);
  spawnDecal.receiveShadow = true;
  spawnDecal.matrixAutoUpdate = false;
  spawnDecal.updateMatrix();
  scene.add(spawnDecal);

  // Classic R6 character rig customized from user's Rubix avatar
  const noob = createR6Noob(callbacks.avatar);
  scene.add(noob.root);

  const player = createInitialPlayerState();
  const input: InputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    jump: false,
    zoomIn: false,
    zoomOut: false,
    shiftLock: false,
  };
  const physicsEvents: PhysicsEvents = {
    justJumped: false,
    justLanded: false,
    landImpactSpeed: 0,
  };

  // Pre-allocated math helpers for zero GC in loop
  const _lookTarget = new THREE.Vector3();
  const _camPos = new THREE.Vector3();
  const _headProj = new THREE.Vector3();
  let viewW = container.clientWidth || window.innerWidth;
  let viewH = container.clientHeight || window.innerHeight;

  let dragging = false;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let contextLost = false;
  let tabHidden = document.hidden;

  // AFK / dirty-frame tracking prevents overheating & thermal throttling on MacBook Air 2015
  const AFK_SETTLE_SECONDS = 3.0;
  let lastActivityAt = performance.now();
  let forceRender = true;
  let prevX = NaN;
  let prevY = NaN;
  let prevZ = NaN;
  let prevFacing = NaN;
  let prevCamYaw = NaN;
  let prevCamPitch = NaN;
  let prevCamDist = NaN;
  let prevRespawning = false;

  const markActive = () => {
    lastActivityAt = performance.now();
    forceRender = true;
  };

  let prevBubbleTransform = '';
  let prevBubbleVisible = false;

  const updateBubbleAnchor = () => {
    const el = callbacks.bubbleAnchorRef?.current;
    if (!el) return;

    // Skip all projection math and DOM writes when no chat bubbles are active
    if (el.childElementCount === 0 || player.respawning || player.camDistance < CAMERA_2016.FIRST_PERSON_HIDE_DIST) {
      if (prevBubbleVisible) {
        el.style.visibility = 'hidden';
        prevBubbleVisible = false;
      }
      return;
    }

    _headProj.set(player.x, player.y + 5.75, player.z);
    _headProj.project(camera);

    if (_headProj.z < -1 || _headProj.z > 1) {
      if (prevBubbleVisible) {
        el.style.visibility = 'hidden';
        prevBubbleVisible = false;
      }
      return;
    }

    const px = Math.round((_headProj.x * 0.5 + 0.5) * viewW);
    const py = Math.round((-_headProj.y * 0.5 + 0.5) * viewH);
    const nextTransform = `translate3d(${px}px, ${py}px, 0) translate(-50%, -100%)`;

    if (!prevBubbleVisible) {
      el.style.visibility = 'visible';
      prevBubbleVisible = true;
    }
    if (nextTransform !== prevBubbleTransform) {
      el.style.transform = nextTransform;
      prevBubbleTransform = nextTransform;
    }
  };

  let prevShiftLock = false;

  const updateCameraFromState = () => {
    const cosP = Math.cos(player.camPitch);
    const sinP = Math.sin(player.camPitch);
    const sinY = Math.sin(player.camYaw);
    const cosY = Math.cos(player.camYaw);

    // Classic Roblox Shift Lock right-shoulder offset (+1.75 studs in third-person, 0 in first-person)
    let offsetRight = 0;
    if (input.shiftLock && player.camDistance >= CAMERA_2016.FIRST_PERSON_HIDE_DIST) {
      const blend = Math.min(1, (player.camDistance - CAMERA_2016.FIRST_PERSON_HIDE_DIST) / 1.5);
      offsetRight = CAMERA_2016.SHIFT_LOCK_OFFSET_X * blend;
    }

    _lookTarget.set(
      player.x + cosY * offsetRight,
      player.y + CAMERA_2016.LOOK_OFFSET_Y,
      player.z - sinY * offsetRight,
    );

    _camPos.set(
      _lookTarget.x + sinY * cosP * player.camDistance,
      _lookTarget.y + sinP * player.camDistance,
      _lookTarget.z + cosY * cosP * player.camDistance,
    );

    camera.position.copy(_camPos);
    camera.lookAt(_lookTarget);
    sunSprite.position.set(
      _camPos.x + _sunDir.x * 620,
      _camPos.y + _sunDir.y * 620,
      _camPos.z + _sunDir.z * 620,
    );

    noob.setVisible(!player.respawning && player.camDistance >= CAMERA_2016.FIRST_PERSON_HIDE_DIST);
    if (callbacks.bubbleAnchorRef?.current?.childElementCount) {
      camera.updateMatrixWorld();
      updateBubbleAnchor();
    } else if (prevBubbleVisible) {
      updateBubbleAnchor();
    }
  };

  // Remote multiplayer players (smooth interpolation + overhead nameplate + 3D chat bubble)
  interface RemoteEntry {
    id: number;
    rig: NoobRig;
    nameSprite: THREE.Sprite;
    nameTex: THREE.CanvasTexture;
    nameMat: THREE.SpriteMaterial;
    bubbleSprite: THREE.Sprite | null;
    bubbleTex: THREE.CanvasTexture | null;
    bubbleMat: THREE.SpriteMaterial | null;
    bubbleExpiresAt: number;
    x: number;
    y: number;
    z: number;
    facingYaw: number;
    targetX: number;
    targetY: number;
    targetZ: number;
    targetYaw: number;
    animState: NoobAnimState;
  }

  const remotePlayers = new Map<number, RemoteEntry>();
  let shadowDirty = true;

  const makeTextSprite = (
    text: string,
    opts: { bg: string; fg: string; font: string; padX: number; padY: number; heightWorld: number; maxChars?: number },
  ) => {
    const label = opts.maxChars && text.length > opts.maxChars ? `${text.slice(0, opts.maxChars)}…` : text;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    ctx.font = opts.font;
    const measured = Math.ceil(ctx.measureText(label).width);
    const hPx = 38;
    const wPx = Math.max(64, measured + opts.padX * 2);
    canvas.width = wPx;
    canvas.height = hPx;
    ctx.font = opts.font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (opts.bg !== 'transparent') {
      ctx.fillStyle = opts.bg;
      const r = 8;
      ctx.beginPath();
      ctx.moveTo(r, 2);
      ctx.lineTo(wPx - r, 2);
      ctx.quadraticCurveTo(wPx - 2, 2, wPx - 2, r);
      ctx.lineTo(wPx - 2, hPx - r);
      ctx.quadraticCurveTo(wPx - 2, hPx - 2, wPx - r, hPx - 2);
      ctx.lineTo(r, hPx - 2);
      ctx.quadraticCurveTo(2, hPx - 2, 2, hPx - r);
      ctx.lineTo(2, r);
      ctx.quadraticCurveTo(2, 2, r, 2);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 1;
    }

    ctx.fillStyle = opts.fg;
    ctx.fillText(label, wPx * 0.5, hPx * 0.5 + 1);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    const aspect = wPx / hPx;
    sprite.scale.set(opts.heightWorld * aspect, opts.heightWorld, 1);
    return { sprite, tex, mat };
  };

  const clearRemoteBubble = (entry: RemoteEntry) => {
    if (entry.bubbleSprite) {
      entry.rig.root.remove(entry.bubbleSprite);
      entry.bubbleSprite = null;
    }
    if (entry.bubbleMat) {
      entry.bubbleMat.dispose();
      entry.bubbleMat = null;
    }
    if (entry.bubbleTex) {
      entry.bubbleTex.dispose();
      entry.bubbleTex = null;
    }
    entry.bubbleExpiresAt = 0;
  };

  const disposeRemoteEntry = (entry: RemoteEntry) => {
    clearRemoteBubble(entry);
    entry.rig.root.remove(entry.nameSprite);
    entry.nameMat.dispose();
    entry.nameTex.dispose();
    scene.remove(entry.rig.root);
    entry.rig.dispose();
  };

  const upsertRemotePlayer = (data: RemotePlayerData) => {
    const existing = remotePlayers.get(data.id);
    if (existing) {
      existing.targetX = data.x;
      existing.targetY = data.y;
      existing.targetZ = data.z;
      existing.targetYaw = data.facingYaw;
      existing.animState = data.animState;
      return;
    }
    const rig = createR6Noob(data.avatar);
    rig.root.position.set(data.x, data.y, data.z);
    rig.root.rotation.y = data.facingYaw;
    const name = makeTextSprite(data.username, {
      bg: 'transparent',
      fg: '#ffffff',
      font: '700 21px "Plus Jakarta Sans", sans-serif',
      padX: 12,
      padY: 4,
      heightWorld: 0.65,
      maxChars: 20,
    });
    name.sprite.position.set(0, 6.25, 0);
    rig.root.add(name.sprite);
    scene.add(rig.root);

    remotePlayers.set(data.id, {
      id: data.id,
      rig,
      nameSprite: name.sprite,
      nameTex: name.tex,
      nameMat: name.mat,
      bubbleSprite: null,
      bubbleTex: null,
      bubbleMat: null,
      bubbleExpiresAt: 0,
      x: data.x,
      y: data.y,
      z: data.z,
      facingYaw: data.facingYaw,
      targetX: data.x,
      targetY: data.y,
      targetZ: data.z,
      targetYaw: data.facingYaw,
      animState: data.animState,
    });
    shadowDirty = true;
    forceRender = true;
  };

  const updateRemotePlayer = (
    id: number,
    x: number,
    y: number,
    z: number,
    facingYaw: number,
    animState: NoobAnimState,
  ) => {
    const entry = remotePlayers.get(id);
    if (!entry) return;
    entry.targetX = x;
    entry.targetY = y;
    entry.targetZ = z;
    entry.targetYaw = facingYaw;
    entry.animState = animState;
  };

  const removeRemotePlayer = (id: number) => {
    const entry = remotePlayers.get(id);
    if (!entry) return;
    disposeRemoteEntry(entry);
    remotePlayers.delete(id);
    shadowDirty = true;
    forceRender = true;
  };

  const showRemoteBubble = (id: number, text: string) => {
    const entry = remotePlayers.get(id);
    if (!entry) return;
    clearRemoteBubble(entry);
    const bubble = makeTextSprite(text, {
      bg: 'rgba(255,255,255,0.96)',
      fg: '#191b1d',
      font: '600 18px "DM Sans", sans-serif',
      padX: 16,
      padY: 6,
      heightWorld: 0.78,
      maxChars: 38,
    });
    bubble.sprite.position.set(0, 7.15, 0);
    entry.rig.root.add(bubble.sprite);
    entry.bubbleSprite = bubble.sprite;
    entry.bubbleTex = bubble.tex;
    entry.bubbleMat = bubble.mat;
    entry.bubbleExpiresAt = performance.now() + 6000;
    forceRender = true;
  };

  const shortestAngleDelta = (from: number, to: number): number => {
    let diff = (to - from) % (Math.PI * 2);
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  };

  const syncVisuals = (dt: number, afkRest: boolean, nowMs: number): boolean => {
    const posChanged =
      player.x !== prevX ||
      player.y !== prevY ||
      player.z !== prevZ ||
      player.facingYaw !== prevFacing ||
      player.respawning !== prevRespawning;

    const camChanged =
      posChanged ||
      player.camYaw !== prevCamYaw ||
      player.camPitch !== prevCamPitch ||
      player.camDistance !== prevCamDist ||
      input.shiftLock !== prevShiftLock;

    if (posChanged) {
      noob.root.position.set(player.x, player.y, player.z);
      noob.root.rotation.y = player.facingYaw;
      snapShadowToLightSpace(player.x, player.y, player.z);

      prevX = player.x;
      prevY = player.y;
      prevZ = player.z;
      prevFacing = player.facingYaw;
      prevRespawning = player.respawning;
    }

    const anim = updateNoobAnimation(
      noob,
      player.animState,
      Math.hypot(player.vx, player.vz),
      dt,
      afkRest,
    );

    let remoteChanged = false;
    const interp = 1 - Math.exp(-14 * dt);
    for (const entry of remotePlayers.values()) {
      const dx = entry.targetX - entry.x;
      const dy = entry.targetY - entry.y;
      const dz = entry.targetZ - entry.z;
      const dyaw = shortestAngleDelta(entry.facingYaw, entry.targetYaw);
      const moved =
        Math.abs(dx) > 0.004 ||
        Math.abs(dy) > 0.004 ||
        Math.abs(dz) > 0.004 ||
        Math.abs(dyaw) > 0.004;

      if (moved) {
        entry.x += dx * interp;
        entry.y += dy * interp;
        entry.z += dz * interp;
        entry.facingYaw += dyaw * interp;
        entry.rig.root.position.set(entry.x, entry.y, entry.z);
        entry.rig.root.rotation.y = entry.facingYaw;
        remoteChanged = true;
      }

      const speed = entry.animState === 'run' ? 16 : 0;
      const rAnim = updateNoobAnimation(entry.rig, entry.animState, speed, dt, entry.animState === 'idle');
      if (rAnim.changed) remoteChanged = true;

      if (entry.bubbleSprite && nowMs >= entry.bubbleExpiresAt) {
        clearRemoteBubble(entry);
        remoteChanged = true;
      }
    }

    if (posChanged || anim.changed || remoteChanged || shadowDirty) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }

    if (anim.stepped && player.grounded && !player.respawning) {
      const onSpawn = player.groundY === WORLD.SPAWN_TOP_Y;
      sounds.playStep(onSpawn);
    }

    if (camChanged) {
      updateCameraFromState();
      prevCamYaw = player.camYaw;
      prevCamPitch = player.camPitch;
      prevCamDist = player.camDistance;
      prevShiftLock = input.shiftLock;
    }

    callbacks.onLocalTransform?.(
      player.x,
      player.y,
      player.z,
      player.facingYaw,
      player.animState,
    );

    return posChanged || camChanged || anim.changed || remoteChanged;
  };

  let hasFallbackPointer = false;
  let menuOpen = false;

  const tryRequestPointerLock = () => {
    try {
      const req = renderer.domElement.requestPointerLock as
        | (() => Promise<void> | void)
        | undefined;
      const result = req?.call(renderer.domElement);
      if (result && typeof (result as Promise<void>).catch === 'function') {
        (result as Promise<void>).catch(() => {
          // Graceful fallback when pointer lock is blocked (e.g., sandboxed iframe)
        });
      }
    } catch {
      // Ignore pointer lock rejection; hover mouse-look fallback stays active
    }
  };

  const releasePointerLock = () => {
    try {
      if (document.pointerLockElement === renderer.domElement) {
        document.exitPointerLock?.();
      }
    } catch {
      // Ignore
    }
  };

  const setShiftLock = (enabled: boolean) => {
    if (input.shiftLock === enabled) return;
    input.shiftLock = enabled;
    hasFallbackPointer = false;
    markActive();
    if (enabled) {
      player.facingYaw = player.camYaw;
      if (!menuOpen) tryRequestPointerLock();
    } else {
      releasePointerLock();
    }
    callbacks.onShiftLockChange?.(enabled);
  };

  const onPointerLockChange = () => {
    hasFallbackPointer = false;
    if (document.pointerLockElement === renderer.domElement) {
      markActive();
    }
  };

  const onPointerLockError = () => {
    hasFallbackPointer = false;
  };

  const isTypingInInput = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    sounds.unlock();
    if (isTypingInInput(e.target)) {
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!e.repeat) callbacks.onToggleMenu?.();
      return;
    }
    if (menuOpen) {
      return;
    }
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      onWindowBlur();
      releasePointerLock();
      callbacks.onFocusChat();
      return;
    }
    markActive();
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      if (!e.repeat) {
        setShiftLock(!input.shiftLock);
      }
      return;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      if (!e.repeat) callbacks.onToggleTablist();
      return;
    }
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        input.forward = true;
        break;
      case 'KeyS':
      case 'ArrowDown':
        input.backward = true;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        input.left = true;
        break;
      case 'KeyD':
      case 'ArrowRight':
        input.right = true;
        break;
      case 'Space':
        e.preventDefault();
        input.jump = true;
        break;
      case 'KeyI':
        input.zoomIn = true;
        break;
      case 'KeyO':
        input.zoomOut = true;
        break;
      default:
        break;
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        input.forward = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        input.backward = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        input.left = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        input.right = false;
        break;
      case 'Space':
        input.jump = false;
        break;
      case 'KeyI':
        input.zoomIn = false;
        break;
      case 'KeyO':
        input.zoomOut = false;
        break;
      default:
        break;
    }
  };

  const onWindowBlur = () => {
    input.forward = false;
    input.backward = false;
    input.left = false;
    input.right = false;
    input.jump = false;
    input.zoomIn = false;
    input.zoomOut = false;
    dragging = false;
    hasFallbackPointer = false;
    sounds.updateFall(0, false);
  };

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  const onPointerDown = (e: PointerEvent) => {
    if (menuOpen) return;
    sounds.unlock();
    markActive();
    if (input.shiftLock && document.pointerLockElement !== renderer.domElement && e.pointerType !== 'touch') {
      tryRequestPointerLock();
    }
    if (e.button === 2 || e.button === 1 || e.pointerType === 'touch') {
      dragging = true;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      renderer.domElement.setPointerCapture?.(e.pointerId);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (menuOpen) {
      hasFallbackPointer = false;
      return;
    }
    if (document.pointerLockElement === renderer.domElement) {
      const dx = THREE.MathUtils.clamp(e.movementX, -120, 120);
      const dy = THREE.MathUtils.clamp(e.movementY, -120, 120);
      if (dx === 0 && dy === 0) return;
      markActive();
      player.camYaw -= dx * CAMERA_2016.ORBIT_SENSITIVITY;
      player.camPitch = THREE.MathUtils.clamp(
        player.camPitch + dy * CAMERA_2016.ORBIT_SENSITIVITY,
        CAMERA_2016.MIN_PITCH,
        CAMERA_2016.MAX_PITCH,
      );
      return;
    }

    if (input.shiftLock && e.pointerType !== 'touch') {
      if (isTypingInInput(document.activeElement)) {
        hasFallbackPointer = false;
        return;
      }
      if (!hasFallbackPointer) {
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        hasFallbackPointer = true;
        return;
      }
      const dx = THREE.MathUtils.clamp(e.clientX - lastPointerX, -120, 120);
      const dy = THREE.MathUtils.clamp(e.clientY - lastPointerY, -120, 120);
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      if (dx === 0 && dy === 0) return;
      markActive();
      player.camYaw -= dx * CAMERA_2016.ORBIT_SENSITIVITY;
      player.camPitch = THREE.MathUtils.clamp(
        player.camPitch + dy * CAMERA_2016.ORBIT_SENSITIVITY,
        CAMERA_2016.MIN_PITCH,
        CAMERA_2016.MAX_PITCH,
      );
      return;
    }

    if (!dragging) return;
    markActive();
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;

    player.camYaw -= dx * CAMERA_2016.ORBIT_SENSITIVITY;
    player.camPitch = THREE.MathUtils.clamp(
      player.camPitch + dy * CAMERA_2016.ORBIT_SENSITIVITY,
      CAMERA_2016.MIN_PITCH,
      CAMERA_2016.MAX_PITCH,
    );
  };

  const onPointerUp = (e: PointerEvent) => {
    if (dragging) {
      dragging = false;
      renderer.domElement.releasePointerCapture?.(e.pointerId);
    }
  };

  const onWheel = (e: WheelEvent) => {
    if (menuOpen) return;
    e.preventDefault();
    markActive();
    const step = e.deltaY * 0.015 * Math.max(0.8, player.camDistance * CAMERA_2016.ZOOM_SENSITIVITY);
    player.camDistance = THREE.MathUtils.clamp(
      player.camDistance + step,
      CAMERA_2016.MIN_DISTANCE,
      CAMERA_2016.MAX_DISTANCE,
    );
  };

  const onResize = () => {
    viewW = container.clientWidth || window.innerWidth;
    viewH = container.clientHeight || window.innerHeight;
    camera.aspect = viewW / viewH;
    camera.updateProjectionMatrix();
    renderer.setSize(viewW, viewH);
    renderer.setPixelRatio(1);
    updateBubbleAnchor();
    forceRender = true;
  };

  const onContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
  };
  const onContextRestored = () => {
    contextLost = false;
    forceRender = true;
  };

  const dom = renderer.domElement;
  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('resize', onResize);
  dom.addEventListener('contextmenu', onContextMenu);
  dom.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  document.addEventListener('pointerlockerror', onPointerLockError);
  dom.addEventListener('wheel', onWheel, { passive: false });
  dom.addEventListener('webglcontextlost', onContextLost);
  dom.addEventListener('webglcontextrestored', onContextRestored);

  let frameId = 0;
  let disposed = false;
  let lastTime = 0;
  let loopRunning = false;
  let loopGen = 0;
  let nextFrameAt = 0;
  const FIXED_DT = 1 / 60;
  let fpsFrames = 0;
  let fpsLastAt = 0;
  let lastDisplayedFps = -1;
  let lastDisplayedMode: FpsMode = callbacks.fpsModeRef?.current ?? 'vsync';
  let fpsMode: FpsMode = lastDisplayedMode;
  let smoothedDt = FIXED_DT;

  // Yielding high-FPS scheduler (prevents MessageChannel starvation of browser paint & input)
  const getTargetIntervalMs = (mode: FpsMode): number => {
    if (mode === '120') return 1000 / 120;
    if (mode === '200') return 1000 / 200;
    // Gentle floor (~240 FPS ceiling) avoids flooding Intel HD 6000 / WindowServer command queue
    return 1000 / 240;
  };

  const renderFpsLabel = (fps: number, mode: FpsMode) => {
    const fpsEl = callbacks.fpsRef?.current;
    if (!fpsEl) return;
    fpsEl.textContent = `${fps >= 0 ? fps : '--'} FPS${getFpsModeSuffix(mode)}`;
  };

  const hasHeldInput = () =>
    input.forward ||
    input.backward ||
    input.left ||
    input.right ||
    input.jump ||
    input.zoomIn ||
    input.zoomOut ||
    dragging;

  const cancelScheduled = () => {
    loopGen += 1;
    cancelAnimationFrame(frameId);
    window.clearTimeout(frameId);
  };

  const scheduleFast = () => {
    if (disposed || tabHidden) {
      loopRunning = false;
      return;
    }
    const gen = loopGen;
    const intervalMs = getTargetIntervalMs(fpsMode);
    const now = performance.now();
    const waitMs = Math.max(1, Math.floor(Math.max(0, nextFrameAt - now)));
    frameId = window.setTimeout(() => {
      if (disposed || tabHidden || gen !== loopGen || fpsMode === 'vsync') {
        return;
      }
      const wakeNow = performance.now();
      // Keep steady cadence without runaway catch-up bursts
      nextFrameAt = wakeNow + intervalMs;
      tick(wakeNow);
    }, waitMs);
  };

  const scheduleNext = () => {
    if (disposed || tabHidden) {
      loopRunning = false;
      return;
    }
    loopRunning = true;
    if (isSoftwareGl) {
      afterDraw(tick);
    } else if (fpsMode === 'vsync') {
      frameId = requestAnimationFrame(tick);
    } else {
      scheduleFast();
    }
  };

  const startLoop = () => {
    if (disposed || tabHidden || loopRunning) return;
    lastTime = 0;
    fpsLastAt = 0;
    fpsFrames = 0;
    smoothedDt = FIXED_DT;
    nextFrameAt = performance.now();
    loopRunning = true;
    if (isSoftwareGl) {
      afterDraw(tick);
    } else if (fpsMode === 'vsync') {
      frameId = requestAnimationFrame(tick);
    } else {
      scheduleFast();
    }
  };

  const setFpsMode = (nextMode: FpsMode) => {
    if (fpsMode === nextMode) return;
    fpsMode = nextMode;
    try {
      window.localStorage.setItem(FPS_MODE_STORAGE_KEY, nextMode);
    } catch {
      // ignore storage errors
    }
    lastDisplayedMode = nextMode;
    renderFpsLabel(lastDisplayedFps, nextMode);
    lastTime = 0;
    fpsFrames = 0;
    fpsLastAt = 0;
    nextFrameAt = performance.now();
    forceRender = true;
    lastActivityAt = performance.now();
    if (!disposed && !tabHidden) {
      cancelScheduled();
      loopRunning = false;
      startLoop();
    }
  };

  const onVisibilityChange = () => {
    tabHidden = document.hidden;
    if (tabHidden) {
      cancelScheduled();
      loopRunning = false;
      onWindowBlur();
    } else {
      forceRender = true;
      startLoop();
    }
  };

  const onWindowFocus = () => {
    lastTime = 0;
    markActive();
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('focus', onWindowFocus);

  syncVisuals(FIXED_DT, false, performance.now());
  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  forceRender = false;
  renderFpsLabel(-1, fpsMode);

  const afterDraw = (cb: (frameTime: number) => void) => {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed || tabHidden) {
        if (sync) gl.deleteSync(sync);
        loopRunning = false;
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(() => cb(performance.now()), 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  };

  const tick = (frameTime: number) => {
    if (disposed || tabHidden) {
      loopRunning = false;
      return;
    }
    const now = frameTime || performance.now();
    if (lastTime === 0) {
      lastTime = now;
      fpsLastAt = now;
    }
    const rawDt = (now - lastTime) * 0.001;
    lastTime = now;
    const clampedDt = rawDt > 0 ? Math.min(rawDt, 1 / 30) : FIXED_DT;
    let dt: number;
    if (fpsMode === 'vsync' && Math.abs(clampedDt - FIXED_DT) < 0.002) {
      dt = FIXED_DT;
      smoothedDt = FIXED_DT;
    } else {
      // Exponential smoothing prevents micro-hitch jumps when running uncapped
      smoothedDt = smoothedDt * 0.78 + clampedDt * 0.22;
      dt = smoothedDt;
    }

    fpsFrames += 1;
    const fpsElapsed = now - fpsLastAt;
    if (fpsElapsed >= 800) {
      const fps = Math.round((fpsFrames * 1000) / fpsElapsed);
      if (fps !== lastDisplayedFps || fpsMode !== lastDisplayedMode) {
        renderFpsLabel(fps, fpsMode);
        lastDisplayedFps = fps;
        lastDisplayedMode = fpsMode;
      }
      fpsFrames = 0;
      fpsLastAt = now;
    }

    if (hasHeldInput()) {
      lastActivityAt = now;
    }

    if (!contextLost) {
      if (!menuOpen) {
        stepPlayerPhysics(player, input, dt, physicsEvents);

        if (physicsEvents.justJumped) sounds.playJump();
        if (physicsEvents.justLanded) sounds.playLand(physicsEvents.landImpactSpeed);
        const fallingFast = !player.grounded && !player.respawning && player.vy < -52;
        sounds.updateFall(fallingFast ? -player.vy : 0, fallingFast);
      }

      const isAfkRest =
        menuOpen ||
        (!hasHeldInput() &&
          player.grounded &&
          !player.respawning &&
          player.animState === 'idle' &&
          (now - lastActivityAt) * 0.001 >= AFK_SETTLE_SECONDS);

      const dirty = syncVisuals(dt, isAfkRest, now);
      if (callbacks.bubbleAnchorRef?.current?.childElementCount && !prevBubbleVisible) {
        camera.updateMatrixWorld();
        updateBubbleAnchor();
      } else if (!callbacks.bubbleAnchorRef?.current?.childElementCount && prevBubbleVisible) {
        updateBubbleAnchor();
      }
      if (dirty || forceRender) {
        renderer.render(scene, camera);
        forceRender = false;
      }
    }

    scheduleNext();
  };

  startLoop();

  const setMenuOpen = (open: boolean) => {
    menuOpen = open;
    if (open) {
      onWindowBlur();
      releasePointerLock();
    } else {
      hasFallbackPointer = false;
      lastTime = 0;
      markActive();
      if (input.shiftLock) {
        tryRequestPointerLock();
      }
    }
  };

  const resetAvatar = () => {
    const initial = createInitialPlayerState();
    player.x = initial.x;
    player.y = initial.y;
    player.z = initial.z;
    player.vx = 0;
    player.vy = 0;
    player.vz = 0;
    player.facingYaw = input.shiftLock ? player.camYaw : initial.facingYaw;
    player.grounded = true;
    player.groundY = WORLD.SPAWN_TOP_Y;
    player.animState = 'idle';
    player.respawning = false;
    player.respawnTimer = 0;
    sounds.updateFall(0, false);
    noob.setVisible(player.camDistance >= CAMERA_2016.FIRST_PERSON_HIDE_DIST);
    shadowDirty = true;
    forceRender = true;
    markActive();
  };

  return {
    setFpsMode,
    setMenuOpen,
    resetAvatar,
    upsertRemotePlayer,
    updateRemotePlayer,
    removeRemotePlayer,
    showRemoteBubble,
    dispose: () => {
      disposed = true;
      loopRunning = false;
      cancelScheduled();

      releasePointerLock();
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      document.removeEventListener('pointerlockerror', onPointerLockError);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('resize', onResize);
      dom.removeEventListener('contextmenu', onContextMenu);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('webglcontextlost', onContextLost);
      dom.removeEventListener('webglcontextrestored', onContextRestored);

      for (const entry of remotePlayers.values()) {
        disposeRemoteEntry(entry);
      }
      remotePlayers.clear();

      sounds.dispose();
      noob.dispose();
      baseGeo.dispose();
      baseTopMat.dispose();
      baseSideMat.dispose();
      baseBottomMat.dispose();
      baseTopStuds.dispose();
      baseSideStuds.dispose();
      baseInletTex.dispose();
      spawnGeo.dispose();
      spawnTopMat.dispose();
      spawnSideMat.dispose();
      spawnTopStuds.dispose();
      spawnSideStuds.dispose();
      spawnDecalGeo.dispose();
      spawnDecalMat.dispose();
      spawnDecalTex.dispose();
      sunMat.dispose();
      sunTex.dispose();
      renderer.dispose();
    },
  };
}
