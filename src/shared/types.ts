export type GameMode = 'br' | 'dm' | 'training';
export type TeamId = 'alpha' | 'bravo';
export type ArenaTheme = 'desert' | 'urban';
export type RoomPhase = 'lobby' | 'countdown' | 'playing' | 'ended';
export type WeaponId = 'm416' | 'akm' | 'awm' | 'ump45';
export type LootKind = 'medkit' | 'armor' | 'awm' | 'ammo';

export interface TeamDef {
  id: TeamId;
  name: string;
  shortName: string;
  color: string;
}

export const TEAMS: Record<TeamId, TeamDef> = {
  alpha: {
    id: 'alpha',
    name: 'الفريق الأزرق',
    shortName: 'الأزرق',
    color: '#38bdf8',
  },
  bravo: {
    id: 'bravo',
    name: 'الفريق الأحمر',
    shortName: 'الأحمر',
    color: '#ef4444',
  },
};

export interface WeaponDef {
  id: WeaponId;
  name: string;
  category: string;
  damage: number;
  headshotMult: number;
  fireRateMs: number;
  magSize: number;
  reloadMs: number;
  range: number;
  spreadDeg: number;
  recoilDeg: number;
  zoomFov: number;
  isAuto: boolean;
  isSniper: boolean;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  m416: {
    id: 'm416',
    name: 'M416',
    category: 'رشاش هجومي',
    damage: 24,
    headshotMult: 2.1,
    fireRateMs: 115,
    magSize: 30,
    reloadMs: 1750,
    range: 95,
    spreadDeg: 1.4,
    recoilDeg: 1.1,
    zoomFov: 46,
    isAuto: true,
    isSniper: false,
  },
  akm: {
    id: 'akm',
    name: 'AKM',
    category: 'رشاش ثقيل',
    damage: 32,
    headshotMult: 2.0,
    fireRateMs: 145,
    magSize: 30,
    reloadMs: 1950,
    range: 88,
    spreadDeg: 2.0,
    recoilDeg: 1.8,
    zoomFov: 46,
    isAuto: true,
    isSniper: false,
  },
  ump45: {
    id: 'ump45',
    name: 'UMP45',
    category: 'رشاش قريب',
    damage: 19,
    headshotMult: 1.85,
    fireRateMs: 88,
    magSize: 25,
    reloadMs: 1400,
    range: 55,
    spreadDeg: 2.4,
    recoilDeg: 0.85,
    zoomFov: 52,
    isAuto: true,
    isSniper: false,
  },
  awm: {
    id: 'awm',
    name: 'AWM',
    category: 'قناصة دروب',
    damage: 85,
    headshotMult: 2.35,
    fireRateMs: 1150,
    magSize: 5,
    reloadMs: 2400,
    range: 140,
    spreadDeg: 0.15,
    recoilDeg: 3.4,
    zoomFov: 18,
    isAuto: false,
    isSniper: true,
  },
};

export const WEAPON_ORDER: WeaponId[] = ['m416', 'akm', 'ump45', 'awm'];

export const ARENA_RADIUS = 58;
export const MAX_TEAM_SIZE = 4;
export const MAX_PLAYERS_PER_ROOM = MAX_TEAM_SIZE * 2;
export const TARGET_TEAM_KILLS_DM = 20;
export const INITIAL_FOV_DEG = 64;

export interface PlayerState {
  id: string;
  name: string;
  team: TeamId;
  color: string;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  alive: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  medkits: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  weaponId: WeaponId;
  unlockedWeapons: WeaponId[];
  ammo: Record<WeaponId, number>;
  reserve: Record<WeaponId, number>;
  reloadingUntil: number;
  lastShotAt: number;
  hitFlashUntil: number;
  respawnAt: number;
  gpsEnabled: boolean;
  lat: number | null;
  lng: number | null;
  survivedSec: number;
}

export interface TrainingDrone {
  id: string;
  label: string;
  x: number;
  z: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  patrolAngle: number;
  patrolRadius: number;
  patrolSpeed: number;
  baseX: number;
  baseZ: number;
  hitFlashUntil: number;
  lastShotAt: number;
  respawnAt: number;
  kind: 'scout' | 'heavy';
}

export interface LootCrate {
  id: string;
  kind: LootKind;
  x: number;
  z: number;
  y: number;
  falling: boolean;
  hp: number;
  maxHp: number;
  spawnedAt: number;
}

export interface ZoneState {
  x: number;
  z: number;
  radius: number;
  targetX: number;
  targetZ: number;
  targetRadius: number;
  phase: number;
  shrinking: boolean;
  nextShrinkAt: number;
  damagePerSec: number;
}

export interface KillFeedItem {
  id: string;
  killerName: string;
  victimName: string;
  weaponName: string;
  headshot: boolean;
  isZone: boolean;
  isCrate: boolean;
  timestamp: number;
}

export interface RoomSnapshot {
  id: string;
  mode: GameMode;
  arenaTheme: ArenaTheme;
  phase: RoomPhase;
  hostId: string;
  countdownEndsAt: number;
  matchStartedAt: number;
  matchEndsAt: number;
  winnerId: string | null;
  winnerName: string | null;
  winnerTeam: TeamId | null;
  teamScores: Record<TeamId, number>;
  targetTeamKills: number;
  serverTime: number;
  players: PlayerState[];
  drones: TrainingDrone[];
  crates: LootCrate[];
  zone: ZoneState;
  killFeed: KillFeedItem[];
  useGpsPositions: boolean;
}

export interface ShotVisualEvent {
  shooterId: string;
  shooterName: string;
  shooterX: number;
  shooterZ: number;
  weaponId: WeaponId;
  targetHit: boolean;
  headshot: boolean;
  victimId: string | null;
  victimX: number | null;
  victimZ: number | null;
  damage: number;
  crateId: string | null;
  droneId: string | null;
  timestamp: number;
}

export interface DamageEvent {
  attackerId: string;
  attackerName: string;
  attackerX: number;
  attackerZ: number;
  damage: number;
  headshot: boolean;
  isZone: boolean;
  timestamp: number;
}

export type ClientMessage =
  | { type: 'room:create'; name: string; mode: GameMode; arenaTheme: ArenaTheme; team?: TeamId; sessionId: string }
  | { type: 'room:join'; roomId: string; name: string; team?: TeamId; sessionId: string }
  | { type: 'room:leave' }
  | { type: 'room:ready'; ready: boolean }
  | { type: 'room:team'; team: TeamId }
  | { type: 'room:settings'; mode?: GameMode; arenaTheme?: ArenaTheme; useGpsPositions?: boolean }
  | { type: 'room:start' }
  | { type: 'room:rematch' }
  | { type: 'player:state'; x: number; z: number; yaw: number; pitch: number; gpsEnabled?: boolean; lat?: number | null; lng?: number | null }
  | { type: 'player:weapon'; weaponId: WeaponId }
  | { type: 'player:reload' }
  | { type: 'player:heal' }
  | { type: 'player:fire'; yaw: number; pitch: number; weaponId: WeaponId; ads: boolean }
  | { type: 'ping'; ts: number };

export type ServerMessage =
  | { type: 'room:joined'; roomId: string; playerId: string; sessionId: string; snapshot: RoomSnapshot }
  | { type: 'room:state'; snapshot: RoomSnapshot }
  | { type: 'room:error'; message: string }
  | { type: 'shot:event'; event: ShotVisualEvent }
  | { type: 'damage:received'; event: DamageEvent }
  | { type: 'heal:done'; hp: number; medkits: number }
  | { type: 'loot:picked'; kind: LootKind; label: string }
  | { type: 'pong'; ts: number; serverTime: number };

export function normalizeAngleDeg(angle: number): number {
  let a = angle % 360;
  if (a < 0) a += 360;
  return a;
}

export function angleDiffDeg(target: number, source: number): number {
  let diff = normalizeAngleDeg(target) - normalizeAngleDeg(source);
  while (diff > 180) diff -= 360;
  while (diff < -180) diff += 360;
  return diff;
}

/**
 * Bearing in degrees (0 = North / -Z, 90 = East / +X, 180 = South / +Z, 270 = West / -X)
 */
export function bearingBetween(fromX: number, fromZ: number, toX: number, toZ: number): number {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  return normalizeAngleDeg((Math.atan2(dx, -dz) * 180) / Math.PI);
}

export function distanceBetween(ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  return Math.sqrt(dx * dx + dz * dz);
}

/**
 * Converts a player's GPS coordinates into local arena meters relative to origin.
 */
export function gpsToLocalMeters(
  originLat: number,
  originLng: number,
  lat: number,
  lng: number,
): { x: number; z: number } {
  const earthRadius = 6371000;
  const dLat = ((lat - originLat) * Math.PI) / 180;
  const dLng = ((lng - originLng) * Math.PI) / 180;
  const avgLat = (((originLat + lat) / 2) * Math.PI) / 180;
  const x = dLng * Math.cos(avgLat) * earthRadius;
  const z = -dLat * earthRadius;
  return { x, z };
}
