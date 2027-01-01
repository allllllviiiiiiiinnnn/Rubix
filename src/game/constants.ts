export const WORLD = {
  // Authentic 2016-feel baseplate (1 unit = 1 stud)
  BASEPLATE_SIZE: 160,
  BASEPLATE_THICKNESS: 16,
  BASEPLATE_TOP_Y: 0,

  // Classic 2016 SpawnLocation centered on the baseplate
  SPAWN_SIZE: 12,
  SPAWN_HEIGHT: 1,
  SPAWN_TOP_Y: 1,

  // Classic Roblox Workspace.FallenPartsDestroyHeight
  VOID_DESTROY_Y: -500,
} as const;

export const PHYSICS_2016 = {
  WALK_SPEED: 16, // studs/sec
  GRAVITY: 196.2, // studs/sec^2
  JUMP_POWER: 50, // studs/sec (peak ~6.37 studs)
  GROUND_ACCEL: 28, // snappy 2016 responsiveness
  GROUND_DECEL: 30,
  AIR_ACCEL: 14,
  AIR_DECEL: 2.5,
  TURN_SPEED: 16, // Humanoid.AutoRotate snappiness
  STEP_UP_HEIGHT: 1.05, // smooth step onto the 1-stud SpawnLocation
  CHARACTER_RADIUS: 1.0,
  RESPAWN_DELAY: 0.45,
} as const;

export const CAMERA_2016 = {
  DEFAULT_DISTANCE: 12.5,
  MIN_DISTANCE: 0.5, // first-person threshold
  MAX_DISTANCE: 128,
  FIRST_PERSON_HIDE_DIST: 1.6,
  DEFAULT_YAW: 0, // looking toward -Z (facing noob's back)
  DEFAULT_PITCH: 0.3, // slight downward angle (~17 deg)
  MIN_PITCH: -1.35, // ~ -77 deg
  MAX_PITCH: 1.42, // ~ +81 deg
  LOOK_OFFSET_Y: 4.5, // R6 Head/upper torso focal point above feet
  ORBIT_SENSITIVITY: 0.0055,
  ZOOM_SENSITIVITY: 0.08,
  KEY_ZOOM_SPEED: 22,
  SHIFT_LOCK_OFFSET_X: 1.75, // Roblox MouseLockCameraController right-shoulder offset
} as const;

export const COLORS_2016 = {
  BASEPLATE: '#635f62', // Dark stone grey (2016 Baseplate template)
  BASEPLATE_UNDERSIDE: '#545053',
  SPAWN_LOCATION: '#a3a2a5', // Medium stone grey
  NOOB_HEAD: '#f5cd30', // Bright yellow
  NOOB_TORSO: '#0d69ac', // Bright blue
  NOOB_ARM: '#f5cd30', // Bright yellow
  NOOB_LEG: '#a4bd47', // Br. yellowish green
  SKY_FLAT: '#79b7f0',
  SUN_LIGHT: '#fff5e0',
  SKY_HEMI: '#a6d4ff',
  GROUND_HEMI: '#6c6a6d',
} as const;
