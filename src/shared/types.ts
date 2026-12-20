export type GameMode = 'elimination' | 'respawn';
export type DetectionMode = 'color' | 'free';
export type TeamId = 'alpha' | 'bravo';
export type RoomPhase = 'lobby' | 'countdown' | 'playing' | 'ended';
export type WeaponId = 'm416' | 'akm' | 'ump45' | 'awm';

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
  reloadMs: number;
  zoomScale: number;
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
    fireRateMs: 160,
    magSize: 30,
    reloadMs: 1700,
    zoomScale: 1.9,
    isAuto: true,
    isSniper: false,
  },
  akm: {
    id: 'akm',
    name: 'AKM',
    category: 'ضرر عالي',
    damage: 25,
    headshotMult: 1.8,
    fireRateMs: 210,
    magSize: 30,
    reloadMs: 1950,
    zoomScale: 1.8,
    isAuto: true,
    isSniper: false,
  },
  ump45: {
    id: 'ump45',
    name: 'UMP45',
    category: 'سريع جداً',
    damage: 14,
    headshotMult: 1.7,
    fireRateMs: 115,
    magSize: 25,
    reloadMs: 1400,
    zoomScale: 1.5,
    isAuto: true,
    isSniper: false,
  },
  awm: {
    id: 'awm',
    name: 'AWM',
    category: 'قناصة سكوب',
    damage: 55,
    headshotMult: 1.9,
    fireRateMs: 1150,
    magSize: 5,
    reloadMs: 2300,
    zoomScale: 3.4,
    isAuto: false,
    isSniper: true,
  },
};

export const WEAPON_ORDER: WeaponId[] = ['m416', 'akm', 'ump45', 'awm'];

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
