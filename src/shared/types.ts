export type GameMode = 'elimination' | 'respawn';
export type DetectionMode = 'color' | 'free';
export type TeamId = 'alpha' | 'bravo';
export type RoomPhase = 'lobby' | 'countdown' | 'playing' | 'ended';
export type WeaponId =
  | 'm416'
  | 'akm'
  | 'groza'
  | 'aug'
  | 'ump45'
  | 'vector'
  | 'dp28'
  | 's12k'
  | 'kar98k'
  | 'm24'
  | 'awm'
  | 'p92';

export interface HsvColor {
  h: number; // 0..360
  s: number; // 0..1
  v: number; // 0..1
  hex: string;
}

export interface TeamDef {
  id: TeamId;
  name: string;
  shortName: string;
  color: string;
  defaultHsv: HsvColor;
}

export const TEAMS: Record<TeamId, TeamDef> = {
  alpha: {
    id: 'alpha',
    name: 'الفريق الأزرق',
    shortName: 'الأزرق',
    color: '#38bdf8',
    defaultHsv: { h: 210, s: 0.72, v: 0.75, hex: '#2563eb' },
  },
  bravo: {
    id: 'bravo',
    name: 'الفريق الأحمر',
    shortName: 'الأحمر',
    color: '#ef4444',
    defaultHsv: { h: 4, s: 0.78, v: 0.8, hex: '#dc2626' },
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
  reserve: number;
  reloadMs: number;
  zoomScale: number;
  scopeLabel?: string;
  isAuto: boolean;
  isSniper: boolean;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  m416: {
    id: 'm416',
    name: 'M416',
    category: 'رشاش متوازن',
    damage: 18,
    headshotMult: 1.8,
    fireRateMs: 145,
    magSize: 30,
    reserve: 120,
    reloadMs: 1700,
    zoomScale: 1.9,
    isAuto: true,
    isSniper: false,
  },
  akm: {
    id: 'akm',
    name: 'AKM',
    category: 'رشاش تقيل',
    damage: 25,
    headshotMult: 1.8,
    fireRateMs: 195,
    magSize: 30,
    reserve: 90,
    reloadMs: 1950,
    zoomScale: 1.8,
    isAuto: true,
    isSniper: false,
  },
  groza: {
    id: 'groza',
    name: 'GROZA',
    category: 'رشاش دروب',
    damage: 26,
    headshotMult: 1.8,
    fireRateMs: 125,
    magSize: 30,
    reserve: 120,
    reloadMs: 1850,
    zoomScale: 1.8,
    isAuto: true,
    isSniper: false,
  },
  aug: {
    id: 'aug',
    name: 'AUG',
    category: 'رشاش سريع',
    damage: 19,
    headshotMult: 1.8,
    fireRateMs: 135,
    magSize: 30,
    reserve: 120,
    reloadMs: 1800,
    zoomScale: 2.0,
    isAuto: true,
    isSniper: false,
  },
  ump45: {
    id: 'ump45',
    name: 'UMP45',
    category: 'رشاش خفيف',
    damage: 15,
    headshotMult: 1.7,
    fireRateMs: 115,
    magSize: 25,
    reserve: 100,
    reloadMs: 1400,
    zoomScale: 1.5,
    isAuto: true,
    isSniper: false,
  },
  vector: {
    id: 'vector',
    name: 'Vector',
    category: 'طلقة صاروخ',
    damage: 12,
    headshotMult: 1.65,
    fireRateMs: 75,
    magSize: 25,
    reserve: 125,
    reloadMs: 1350,
    zoomScale: 1.45,
    isAuto: true,
    isSniper: false,
  },
  dp28: {
    id: 'dp28',
    name: 'DP-28',
    category: 'رشاش ثقيل',
    damage: 24,
    headshotMult: 1.75,
    fireRateMs: 180,
    magSize: 47,
    reserve: 141,
    reloadMs: 2600,
    zoomScale: 2.2,
    isAuto: true,
    isSniper: false,
  },
  s12k: {
    id: 's12k',
    name: 'S12K',
    category: 'شوتجن قريب',
    damage: 42,
    headshotMult: 1.5,
    fireRateMs: 420,
    magSize: 8,
    reserve: 32,
    reloadMs: 2100,
    zoomScale: 1.3,
    isAuto: false,
    isSniper: false,
  },
  kar98k: {
    id: 'kar98k',
    name: 'Kar98k',
    category: 'قناصة 4x',
    damage: 45,
    headshotMult: 1.9,
    fireRateMs: 1100,
    magSize: 5,
    reserve: 25,
    reloadMs: 2250,
    zoomScale: 2.8,
    scopeLabel: '4x',
    isAuto: false,
    isSniper: true,
  },
  m24: {
    id: 'm24',
    name: 'M24',
    category: 'قناصة 6x',
    damage: 48,
    headshotMult: 1.95,
    fireRateMs: 1080,
    magSize: 5,
    reserve: 25,
    reloadMs: 2200,
    zoomScale: 3.1,
    scopeLabel: '6x',
    isAuto: false,
    isSniper: true,
  },
  awm: {
    id: 'awm',
    name: 'AWM',
    category: 'قناصة 8x',
    damage: 58,
    headshotMult: 2.0,
    fireRateMs: 1200,
    magSize: 5,
    reserve: 20,
    reloadMs: 2400,
    zoomScale: 3.5,
    scopeLabel: '8x',
    isAuto: false,
    isSniper: true,
  },
  p92: {
    id: 'p92',
    name: 'P92',
    category: 'مسدس خفيف',
    damage: 14,
    headshotMult: 1.75,
    fireRateMs: 240,
    magSize: 15,
    reserve: 60,
    reloadMs: 1250,
    zoomScale: 1.35,
    isAuto: false,
    isSniper: false,
  },
};

export const WEAPON_ORDER: WeaponId[] = [
  'm416',
  'akm',
  'groza',
  'aug',
  'ump45',
  'vector',
  'dp28',
  's12k',
  'kar98k',
  'm24',
  'awm',
  'p92',
];

export function createInitialAmmoMap(): Record<WeaponId, number> {
  const out = {} as Record<WeaponId, number>;
  for (const id of WEAPON_ORDER) out[id] = WEAPONS[id].magSize;
  return out;
}

export function createInitialReserveMap(): Record<WeaponId, number> {
  const out = {} as Record<WeaponId, number>;
  for (const id of WEAPON_ORDER) out[id] = WEAPONS[id].reserve;
  return out;
}

export const MAX_TEAM_SIZE = 4;
export const MAX_PLAYERS_PER_ROOM = MAX_TEAM_SIZE * 2;
export const PLAYER_MAX_HP = 100;
export const TARGET_TEAM_KILLS = 10;

export interface PlayerState {
  id: string;
  name: string;
  team: TeamId;
  color: string;
  shirtColor: HsvColor | null;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  alive: boolean;
  hp: number;
  maxHp: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  weaponId: WeaponId;
  ammo: Record<WeaponId, number>;
  reserve: Record<WeaponId, number>;
  reloadingUntil: number;
  lastShotAt: number;
  hitFlashUntil: number;
  respawnAt: number;
}

export interface KillFeedItem {
  id: string;
  killerName: string;
  victimName: string;
  weaponName: string;
  headshot: boolean;
  timestamp: number;
}

export interface RoomSnapshot {
  id: string;
  mode: GameMode;
  detectionMode: DetectionMode;
  phase: RoomPhase;
  hostId: string;
  countdownEndsAt: number;
  matchStartedAt: number;
  matchEndsAt: number;
  winnerTeam: TeamId | null;
  winnerName: string | null;
  teamScores: Record<TeamId, number>;
  targetKills: number;
  serverTime: number;
  players: PlayerState[];
  killFeed: KillFeedItem[];
}

export interface ShotVisualEvent {
  shooterId: string;
  shooterName: string;
  weaponId: WeaponId;
  targetHit: boolean;
  headshot: boolean;
  victimId: string | null;
  victimName: string | null;
  damage: number;
  timestamp: number;
}

export interface DamageEvent {
  attackerId: string;
  attackerName: string;
  weaponName: string;
  damage: number;
  headshot: boolean;
  proofDataUrl: string | null;
  timestamp: number;
}

export type ClientMessage =
  | { type: 'room:create'; name: string; mode: GameMode; detectionMode: DetectionMode; team?: TeamId; sessionId: string }
  | { type: 'room:join'; roomId: string; name: string; team?: TeamId; sessionId: string }
  | { type: 'room:leave' }
  | { type: 'room:ready'; ready: boolean }
  | { type: 'room:team'; team: TeamId }
  | { type: 'room:shirtColor'; shirtColor: HsvColor | null }
  | { type: 'room:settings'; mode?: GameMode; detectionMode?: DetectionMode }
  | { type: 'room:start' }
  | { type: 'room:rematch' }
  | { type: 'player:weapon'; weaponId: WeaponId }
  | { type: 'player:reload' }
  | {
      type: 'player:fire';
      weaponId: WeaponId;
      targetId: string | null;
      headshot: boolean;
      confidence: number;
      proofDataUrl?: string | null;
    }
  | { type: 'ping'; ts: number };

export type ServerMessage =
  | { type: 'room:joined'; roomId: string; playerId: string; sessionId: string; snapshot: RoomSnapshot }
  | { type: 'room:state'; snapshot: RoomSnapshot }
  | { type: 'room:error'; message: string }
  | { type: 'shot:event'; event: ShotVisualEvent }
  | { type: 'damage:received'; event: DamageEvent }
  | { type: 'pong'; ts: number; serverTime: number };
