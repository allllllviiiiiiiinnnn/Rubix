import { CAMERA_2016, PHYSICS_2016, WORLD } from './constants';
import type { NoobAnimState } from './noobRig';

export interface InputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  jump: boolean;
  zoomIn: boolean;
  zoomOut: boolean;
  shiftLock: boolean;
}

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  facingYaw: number; // local -Z forward
  grounded: boolean;
  groundY: number | null; // top surface directly below player (null over void)
  animState: NoobAnimState;
  respawning: boolean;
  respawnTimer: number;
  camYaw: number;
  camPitch: number;
  camDistance: number;
}

export interface PhysicsEvents {
  justJumped: boolean;
  justLanded: boolean;
  landImpactSpeed: number;
}

export function createInitialPlayerState(): PlayerState {
  return {
    x: 0,
    y: WORLD.SPAWN_TOP_Y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    // Start facing toward camera (+Z) so the noob's classic smile is visible on load
    facingYaw: Math.PI,
    grounded: true,
    groundY: WORLD.SPAWN_TOP_Y,
    animState: 'idle',
    respawning: false,
    respawnTimer: 0,
    camYaw: CAMERA_2016.DEFAULT_YAW,
    camPitch: CAMERA_2016.DEFAULT_PITCH,
    camDistance: CAMERA_2016.DEFAULT_DISTANCE,
  };
}

/**
 * Computes the highest solid surface directly beneath horizontal position (x, z),
 * accounting for character footprint radius so edges feel fair and authentic.
 */
function sampleSurfaceHeight(x: number, z: number, currentY: number): number | null {
  const halfBase = WORLD.BASEPLATE_SIZE * 0.5;
  const halfSpawn = WORLD.SPAWN_SIZE * 0.5;
  const r = PHYSICS_2016.CHARACTER_RADIUS * 0.55;

  let highest: number | null = null;

  // Baseplate slab top (y = 0)
  if (Math.abs(x) <= halfBase + r && Math.abs(z) <= halfBase + r) {
    // Only collide with top if not already well below the top slab surface
    if (currentY >= WORLD.BASEPLATE_TOP_Y - 1.25) {
      highest = WORLD.BASEPLATE_TOP_Y;
    }
  }

  // SpawnLocation top (y = 1)
  if (Math.abs(x) <= halfSpawn + r && Math.abs(z) <= halfSpawn + r) {
    if (currentY >= WORLD.SPAWN_TOP_Y - PHYSICS_2016.STEP_UP_HEIGHT) {
      highest = WORLD.SPAWN_TOP_Y;
    }
  }

  return highest;
}

/**
 * Computes the raw shadow ground height directly below (x, z) for the contact shadow decal.
 */
export function sampleShadowHeight(x: number, z: number): number | null {
  const halfBase = WORLD.BASEPLATE_SIZE * 0.5;
  const halfSpawn = WORLD.SPAWN_SIZE * 0.5;

  if (Math.abs(x) <= halfSpawn && Math.abs(z) <= halfSpawn) {
    return WORLD.SPAWN_TOP_Y;
  }
  if (Math.abs(x) <= halfBase && Math.abs(z) <= halfBase) {
    return WORLD.BASEPLATE_TOP_Y;
  }
  return null;
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Steps classic 2016 Roblox character physics (WalkSpeed 16, Gravity 196.2, JumpPower 50,
 * FallenPartsDestroyHeight -500, camera-relative movement, auto-rotate).
 */
export function stepPlayerPhysics(
  state: PlayerState,
  input: InputState,
  rawDt: number,
  events?: PhysicsEvents,
): void {
  const dt = Math.min(rawDt, 0.05);
  if (events) {
    events.justJumped = false;
    events.justLanded = false;
    events.landImpactSpeed = 0;
  }

  // Classic Roblox I / O keyboard zoom
  if (input.zoomIn) {
    state.camDistance = Math.max(
      CAMERA_2016.MIN_DISTANCE,
      state.camDistance - CAMERA_2016.KEY_ZOOM_SPEED * dt,
    );
  }
  if (input.zoomOut) {
    state.camDistance = Math.min(
      CAMERA_2016.MAX_DISTANCE,
      state.camDistance + CAMERA_2016.KEY_ZOOM_SPEED * dt,
    );
  }

  // Handle brief classic void respawn pause
  if (state.respawning) {
    state.respawnTimer -= dt;
    if (state.respawnTimer <= 0) {
      state.respawning = false;
      state.x = 0;
      state.y = WORLD.SPAWN_TOP_Y;
      state.z = 0;
      state.vx = 0;
      state.vy = 0;
      state.vz = 0;
      state.facingYaw = input.shiftLock ? state.camYaw : Math.PI;
      state.grounded = true;
      state.groundY = WORLD.SPAWN_TOP_Y;
      state.animState = 'idle';
      state.camYaw = CAMERA_2016.DEFAULT_YAW;
      state.camPitch = CAMERA_2016.DEFAULT_PITCH;
    }
    return;
  }

  // Camera-relative horizontal input vector
  let inZ = 0;
  let inX = 0;
  if (input.forward) inZ += 1;
  if (input.backward) inZ -= 1;
  if (input.left) inX -= 1;
  if (input.right) inX += 1;

  const hasInput = inX !== 0 || inZ !== 0;
  let targetVx = 0;
  let targetVz = 0;

  if (hasInput) {
    const invLen = 1 / Math.hypot(inX, inZ);
    const nx = inX * invLen;
    const nz = inZ * invLen;

    // Camera forward projected onto XZ plane: (-sin(camYaw), -cos(camYaw))
    const sinY = Math.sin(state.camYaw);
    const cosY = Math.cos(state.camYaw);
    const fwdX = -sinY;
    const fwdZ = -cosY;
    // Camera right projected onto XZ plane: (cos(camYaw), -sin(camYaw))
    const rightX = cosY;
    const rightZ = -sinY;

    const moveX = fwdX * nz + rightX * nx;
    const moveZ = fwdZ * nz + rightZ * nx;

    targetVx = moveX * PHYSICS_2016.WALK_SPEED;
    targetVz = moveZ * PHYSICS_2016.WALK_SPEED;

    if (!input.shiftLock) {
      // Authentic 2016 Humanoid.AutoRotate toward movement vector (local -Z front)
      const targetYaw = Math.atan2(-moveX, -moveZ);
      const diff = shortestAngleDiff(state.facingYaw, targetYaw);
      state.facingYaw += diff * (1 - Math.exp(-PHYSICS_2016.TURN_SPEED * dt));
    }
  }

  // Authentic Roblox Shift Lock: character body locks directly to camera forward yaw
  if (input.shiftLock) {
    state.facingYaw = state.camYaw;
  }

  // Horizontal acceleration / friction (snappy on ground, slightly floaty in air like 2016)
  const accelRate = state.grounded
    ? hasInput
      ? PHYSICS_2016.GROUND_ACCEL
      : PHYSICS_2016.GROUND_DECEL
    : hasInput
      ? PHYSICS_2016.AIR_ACCEL
      : PHYSICS_2016.AIR_DECEL;
  const hFactor = 1 - Math.exp(-accelRate * dt);
  state.vx += (targetVx - state.vx) * hFactor;
  state.vz += (targetVz - state.vz) * hFactor;

  if (!hasInput && Math.hypot(state.vx, state.vz) < 0.08) {
    state.vx = 0;
    state.vz = 0;
  }

  // Classic 2016 Roblox jump: pressing OR holding Space jumps immediately when grounded
  if (state.grounded && input.jump) {
    state.vy = PHYSICS_2016.JUMP_POWER;
    state.grounded = false;
    if (events) {
      events.justJumped = true;
    }
  }

  // Apply Roblox gravity (196.2 studs/sec^2)
  if (!state.grounded) {
    state.vy -= PHYSICS_2016.GRAVITY * dt;
  }

  const prevY = state.y;
  const nextX = state.x + state.vx * dt;
  const nextZ = state.z + state.vz * dt;
  const nextY = state.y + state.vy * dt;

  // Prevent walking *through* the side of the baseplate slab after falling off into the void
  const halfBase = WORLD.BASEPLATE_SIZE * 0.5;
  const r = PHYSICS_2016.CHARACTER_RADIUS * 0.65;
  let finalX = nextX;
  let finalZ = nextZ;

  if (prevY < WORLD.BASEPLATE_TOP_Y - 0.1 && prevY > -WORLD.BASEPLATE_THICKNESS) {
    const insideBaseX = Math.abs(finalX) < halfBase + r;
    const insideBaseZ = Math.abs(finalZ) < halfBase + r;
    if (insideBaseX && insideBaseZ) {
      const penX = halfBase + r - Math.abs(finalX);
      const penZ = halfBase + r - Math.abs(finalZ);
      if (penX < penZ) {
        finalX = Math.sign(state.x || 1) * (halfBase + r);
        state.vx = 0;
      } else {
        finalZ = Math.sign(state.z || 1) * (halfBase + r);
        state.vz = 0;
      }
    }
  }

  state.x = finalX;
  state.z = finalZ;

  const surfaceY = sampleSurfaceHeight(state.x, state.z, prevY);
  state.groundY = surfaceY;

  if (surfaceY !== null) {
    if (state.grounded) {
      // Smooth 2016 step up onto the 1-stud SpawnLocation or down onto baseplate
      const deltaY = surfaceY - state.y;
      if (deltaY > -0.25 && deltaY <= PHYSICS_2016.STEP_UP_HEIGHT) {
        state.y = surfaceY;
        state.vy = 0;
      } else if (deltaY <= -0.25) {
        // Walked off the 1-stud edge of the SpawnLocation -> brief authentic drop
        state.grounded = false;
        state.y = nextY;
      }
    } else if (state.vy <= 0 && nextY <= surfaceY && prevY >= surfaceY - PHYSICS_2016.STEP_UP_HEIGHT) {
      // Land cleanly on surface
      if (events && Math.abs(state.vy) > 12) {
        events.justLanded = true;
        events.landImpactSpeed = Math.abs(state.vy);
      }
      state.y = surfaceY;
      state.vy = 0;
      state.grounded = true;
    } else {
      state.y = nextY;
    }
  } else {
    // Over the void — immediate freefall
    state.grounded = false;
    state.y = nextY;
  }

  // Trigger FallenPartsDestroyHeight (-500 studs) void respawn
  if (state.y < WORLD.VOID_DESTROY_Y) {
    state.respawning = true;
    state.respawnTimer = PHYSICS_2016.RESPAWN_DELAY;
    state.animState = 'fall';
    return;
  }

  // Animation state selection
  const horizSpeed = Math.hypot(state.vx, state.vz);
  if (!state.grounded) {
    state.animState = state.vy > 4 ? 'jump' : 'fall';
  } else if (horizSpeed > 0.45) {
    state.animState = 'run';
  } else {
    state.animState = 'idle';
  }
}
