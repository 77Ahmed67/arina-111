import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  ARENA_RADIUS,
  MAX_PLAYERS_PER_ROOM,
  MAX_TEAM_SIZE,
  TARGET_TEAM_KILLS_DM,
  TEAMS,
  WEAPONS,
  angleDiffDeg,
  bearingBetween,
  distanceBetween,
  gpsToLocalMeters,
  normalizeAngleDeg,
} from './src/shared/types.ts';
import type {
  ArenaTheme,
  ClientMessage,
  GameMode,
  KillFeedItem,
  LootCrate,
  LootKind,
  PlayerState,
  RoomSnapshot,
  ServerMessage,
  TeamId,
  TrainingDrone,
  WeaponId,
  ZoneState,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface InternalRoom {
  id: string;
  mode: GameMode;
  arenaTheme: ArenaTheme;
  phase: 'lobby' | 'countdown' | 'playing' | 'ended';
  hostId: string;
  countdownEndsAt: number;
  matchStartedAt: number;
  matchEndsAt: number;
  winnerId: string | null;
  winnerName: string | null;
  winnerTeam: TeamId | null;
  teamScores: Record<TeamId, number>;
  players: Map<string, PlayerState>;
  playerSessions: Map<string, string>;
  drones: TrainingDrone[];
  crates: LootCrate[];
  zone: ZoneState;
  killFeed: KillFeedItem[];
  useGpsPositions: boolean;
  gpsOrigin: { lat: number; lng: number } | null;
  lastCrateDropAt: number;
  lastBroadcastAt: number;
  dirty: boolean;
  createdAt: number;
}

interface ClientConn {
  ws: WebSocket;
  roomId: string | null;
  playerId: string | null;
  sessionId: string | null;
}

const rooms = new Map<string, InternalRoom>();
const clients = new Set<ClientConn>();

function randomRoomCode(): string {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return rooms.has(code) ? randomRoomCode() : code;
}

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
}

function teamCount(room: InternalRoom, team: TeamId): number {
  let count = 0;
  for (const p of room.players.values()) {
    if (p.team === team) count += 1;
  }
  return count;
}

function pickTeamForJoin(room: InternalRoom, preferred?: TeamId): TeamId | null {
  const alphaCount = teamCount(room, 'alpha');
  const bravoCount = teamCount(room, 'bravo');
  if (preferred === 'alpha' && alphaCount < MAX_TEAM_SIZE) return 'alpha';
  if (preferred === 'bravo' && bravoCount < MAX_TEAM_SIZE) return 'bravo';
  if (alphaCount <= bravoCount && alphaCount < MAX_TEAM_SIZE) return 'alpha';
  if (bravoCount < MAX_TEAM_SIZE) return 'bravo';
  if (alphaCount < MAX_TEAM_SIZE) return 'alpha';
  return null;
}

function createInitialAmmo(): Record<WeaponId, number> {
  return {
    m416: WEAPONS.m416.magSize,
    akm: WEAPONS.akm.magSize,
    ump45: WEAPONS.ump45.magSize,
    awm: WEAPONS.awm.magSize,
  };
}

function createInitialReserve(): Record<WeaponId, number> {
  return {
    m416: 120,
    akm: 90,
    ump45: 100,
    awm: 10,
  };
}

function teamSpawnPosition(team: TeamId, slotIndex: number): { x: number; z: number; yaw: number } {
  // Alpha spawns on the west side facing east; Bravo spawns on the east side facing west
  const sideX = team === 'alpha' ? -22 : 22;
  const spreadZ = (slotIndex - 1.5) * 6.5;
  const x = sideX + (Math.random() - 0.5) * 3;
  const z = spreadZ + (Math.random() - 0.5) * 2.5;
  const yaw = bearingBetween(x, z, 0, 0);
  return { x, z, yaw };
}

function createInitialZone(): ZoneState {
  const now = Date.now();
  const offsetAngle = Math.random() * Math.PI * 2;
  const offsetDist = 6 + Math.random() * 8;
  return {
    x: 0,
    z: 0,
    radius: ARENA_RADIUS,
    targetX: Math.cos(offsetAngle) * offsetDist,
    targetZ: Math.sin(offsetAngle) * offsetDist,
    targetRadius: 34,
    phase: 1,
    shrinking: false,
    nextShrinkAt: now + 22000,
    damagePerSec: 3.5,
  };
}

function createPlayer(id: string, name: string, team: TeamId, isHost: boolean, slotIndex: number): PlayerState {
  const spawn = teamSpawnPosition(team, slotIndex);
  return {
    id,
    name: sanitizeName(name),
    team,
    color: TEAMS[team].color,
    isHost,
    ready: isHost,
    connected: true,
    alive: true,
    hp: 100,
    maxHp: 100,
    armor: 40,
    maxArmor: 100,
    medkits: 2,
    kills: 0,
    deaths: 0,
    damageDealt: 0,
    x: spawn.x,
    z: spawn.z,
    yaw: spawn.yaw,
    pitch: 0,
    weaponId: 'm416',
    unlockedWeapons: ['m416', 'akm', 'ump45'],
    ammo: createInitialAmmo(),
    reserve: createInitialReserve(),
    reloadingUntil: 0,
    lastShotAt: 0,
    hitFlashUntil: 0,
    respawnAt: 0,
    gpsEnabled: false,
    lat: null,
    lng: null,
    survivedSec: 0,
  };
}

function sanitizeName(raw: string): string {
  const trimmed = String(raw || '').trim().slice(0, 18);
  return trimmed.length > 0 ? trimmed : 'مقاتل';
}

function createTrainingDrones(count: number): TrainingDrone[] {
  const drones: TrainingDrone[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const dist = 16 + (i % 3) * 9;
    const baseX = Math.cos(angle) * dist;
    const baseZ = Math.sin(angle) * dist;
    const heavy = i % 3 === 0;
    drones.push({
      id: uid('drone'),
      label: heavy ? `مسيّرة ثقيلة ${i + 1}` : `هدف تدريبي ${i + 1}`,
      x: baseX,
      z: baseZ,
      y: heavy ? 1.8 : 1.2 + (i % 2) * 0.7,
      hp: heavy ? 130 : 75,
      maxHp: heavy ? 130 : 75,
      alive: true,
      patrolAngle: angle,
      patrolRadius: 5 + (i % 3) * 3,
      patrolSpeed: heavy ? 0.35 : 0.65,
      baseX,
      baseZ,
      hitFlashUntil: 0,
      lastShotAt: 0,
      respawnAt: 0,
      kind: heavy ? 'heavy' : 'scout',
    });
  }
  return drones;
}

function spawnLootCrate(room: InternalRoom, forcedKind?: LootKind): LootCrate {
  const kinds: LootKind[] = ['medkit', 'armor', 'awm', 'ammo'];
  const kind = forcedKind ?? kinds[Math.floor(Math.random() * kinds.length)];
  const angle = Math.random() * Math.PI * 2;
  const maxDist = Math.max(8, room.zone.radius * 0.58);
  const dist = 6 + Math.random() * maxDist;
  const x = room.zone.x + Math.cos(angle) * dist;
  const z = room.zone.z + Math.sin(angle) * dist;
  const crate: LootCrate = {
    id: uid('crate'),
    kind,
    x,
    z,
    y: 26,
    falling: true,
    hp: 40,
    maxHp: 40,
    spawnedAt: Date.now(),
  };
  room.crates.push(crate);
  if (room.crates.length > 6) {
    room.crates.shift();
  }
  room.lastCrateDropAt = Date.now();
  room.dirty = true;
  return crate;
}

function addKillFeed(room: InternalRoom, item: Omit<KillFeedItem, 'id' | 'timestamp'>): void {
  room.killFeed.unshift({
    id: uid('kf'),
    timestamp: Date.now(),
    ...item,
  });
  if (room.killFeed.length > 5) {
    room.killFeed.pop();
  }
}

function buildSnapshot(room: InternalRoom): RoomSnapshot {
  return {
    id: room.id,
    mode: room.mode,
    arenaTheme: room.arenaTheme,
    phase: room.phase,
    hostId: room.hostId,
    countdownEndsAt: room.countdownEndsAt,
    matchStartedAt: room.matchStartedAt,
    matchEndsAt: room.matchEndsAt,
    winnerId: room.winnerId,
    winnerName: room.winnerName,
    winnerTeam: room.winnerTeam,
    teamScores: { ...room.teamScores },
    targetTeamKills: TARGET_TEAM_KILLS_DM,
    serverTime: Date.now(),
    players: Array.from(room.players.values()),
    drones: room.drones,
    crates: room.crates,
    zone: room.zone,
    killFeed: room.killFeed,
    useGpsPositions: room.useGpsPositions,
  };
}

function sendJson(ws: WebSocket, payload: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(roomId: string, payload: ServerMessage, excludeConn?: ClientConn): void {
  const encoded = JSON.stringify(payload);
  for (const conn of clients) {
    if (conn.roomId === roomId && conn !== excludeConn && conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(encoded);
    }
  }
}

function sendToPlayer(roomId: string, playerId: string, payload: ServerMessage): void {
  for (const conn of clients) {
    if (conn.roomId === roomId && conn.playerId === playerId && conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(JSON.stringify(payload));
    }
  }
}

function resetPlayersForMatch(room: InternalRoom): void {
  const slotCounters: Record<TeamId, number> = { alpha: 0, bravo: 0 };
  for (const p of room.players.values()) {
    const slot = slotCounters[p.team];
    slotCounters[p.team] += 1;
    const spawn = teamSpawnPosition(p.team, slot);
    p.color = TEAMS[p.team].color;
    p.alive = true;
    p.hp = 100;
    p.maxHp = 100;
    p.armor = room.mode === 'training' ? 100 : 40;
    p.maxArmor = 100;
    p.medkits = 2;
    p.kills = 0;
    p.deaths = 0;
    p.damageDealt = 0;
    if (!room.useGpsPositions) {
      p.x = spawn.x;
      p.z = spawn.z;
      p.yaw = spawn.yaw;
    }
    p.pitch = 0;
    p.weaponId = 'm416';
    p.unlockedWeapons = room.mode === 'training' ? ['m416', 'akm', 'ump45', 'awm'] : ['m416', 'akm', 'ump45'];
    p.ammo = createInitialAmmo();
    p.reserve = createInitialReserve();
    p.reloadingUntil = 0;
    p.lastShotAt = 0;
    p.hitFlashUntil = 0;
    p.respawnAt = 0;
    p.survivedSec = 0;
  }
}

function startMatch(room: InternalRoom): void {
  const now = Date.now();
  room.phase = 'countdown';
  room.countdownEndsAt = now + 3000;
  room.matchStartedAt = now + 3000;
  room.matchEndsAt = room.mode === 'dm' ? now + 3000 + 180000 : now + 3000 + 360000;
  room.winnerId = null;
  room.winnerName = null;
  room.winnerTeam = null;
  room.teamScores = { alpha: 0, bravo: 0 };
  room.killFeed = [];
  room.crates = [];
  room.zone = createInitialZone();
  room.lastCrateDropAt = now;
  resetPlayersForMatch(room);
  room.drones = room.mode === 'training' ? createTrainingDrones(6) : [];
  spawnLootCrate(room, 'awm');
  spawnLootCrate(room, 'medkit');
  spawnLootCrate(room, 'armor');
  room.dirty = true;
}

function grantLoot(room: InternalRoom, player: PlayerState, crate: LootCrate): void {
  let label = '';
  if (crate.kind === 'medkit') {
    player.medkits = Math.min(5, player.medkits + 2);
    player.hp = Math.min(player.maxHp, player.hp + 25);
    label = 'حقيبة إسعاف (+2)';
  } else if (crate.kind === 'armor') {
    player.armor = player.maxArmor;
    label = 'درع تكتيكي كامل';
  } else if (crate.kind === 'awm') {
    if (!player.unlockedWeapons.includes('awm')) {
      player.unlockedWeapons.push('awm');
    }
    player.weaponId = 'awm';
    player.ammo.awm = WEAPONS.awm.magSize;
    player.reserve.awm = Math.min(20, player.reserve.awm + 8);
    label = 'قناصة AWM + ذخيرة';
  } else {
    player.reserve.m416 += 60;
    player.reserve.akm += 60;
    player.reserve.ump45 += 50;
    player.reserve.awm += 5;
    label = 'صندوق ذخيرة كاملة';
  }
  sendToPlayer(room.id, player.id, {
    type: 'loot:picked',
    kind: crate.kind,
    label,
  });
  addKillFeed(room, {
    killerName: player.name,
    victimName: label,
    weaponName: 'دروب',
    headshot: false,
    isZone: false,
    isCrate: true,
  });
  room.dirty = true;
}

function applyDamageToPlayer(
  room: InternalRoom,
  victim: PlayerState,
  damage: number,
  attacker: PlayerState | null,
  weaponName: string,
  headshot: boolean,
  isZone: boolean,
): void {
  if (!victim.alive || room.phase !== 'playing') return;
  // No friendly fire between teammates!
  if (attacker && attacker.team === victim.team && attacker.id !== victim.id) return;

  let remaining = damage;
  if (!isZone && victim.armor > 0) {
    const absorbed = Math.min(victim.armor, Math.round(damage * 0.45));
    victim.armor = Math.max(0, victim.armor - absorbed);
    remaining = Math.max(1, Math.round(damage - absorbed * 0.7));
  }

  victim.hp = Math.max(0, victim.hp - remaining);
  victim.hitFlashUntil = Date.now() + 260;

  if (attacker && attacker.id !== victim.id) {
    attacker.damageDealt += remaining;
  }

  sendToPlayer(room.id, victim.id, {
    type: 'damage:received',
    event: {
      attackerId: attacker ? attacker.id : 'zone',
      attackerName: attacker ? attacker.name : 'المنطقة الزرقاء',
      attackerX: attacker ? attacker.x : room.zone.x,
      attackerZ: attacker ? attacker.z : room.zone.z,
      damage: remaining,
      headshot,
      isZone,
      timestamp: Date.now(),
    },
  });

  if (victim.hp <= 0) {
    victim.alive = false;
    victim.deaths += 1;
    victim.survivedSec = Math.max(0, Math.floor((Date.now() - room.matchStartedAt) / 1000));
    if (attacker && attacker.id !== victim.id) {
      attacker.kills += 1;
      room.teamScores[attacker.team] += 1;
    } else if (!attacker && !isZone && room.mode !== 'training') {
      const otherTeam: TeamId = victim.team === 'alpha' ? 'bravo' : 'alpha';
      room.teamScores[otherTeam] += 1;
    }
    addKillFeed(room, {
      killerName: attacker ? attacker.name : 'المنطقة الزرقاء',
      victimName: victim.name,
      weaponName,
      headshot,
      isZone,
      isCrate: false,
    });

    if (room.mode === 'dm' || room.mode === 'training') {
      victim.respawnAt = Date.now() + 3000;
      checkMatchEnd(room);
    } else {
      checkMatchEnd(room);
    }
  }
  room.dirty = true;
}

function checkMatchEnd(room: InternalRoom): void {
  if (room.phase !== 'playing') return;
  const players = Array.from(room.players.values());
  const now = Date.now();

  if (room.mode === 'br') {
    const hasAlpha = players.some((p) => p.team === 'alpha');
    const hasBravo = players.some((p) => p.team === 'bravo');
    const aliveAlpha = players.filter((p) => p.team === 'alpha' && p.alive);
    const aliveBravo = players.filter((p) => p.team === 'bravo' && p.alive);

    if (hasAlpha && hasBravo) {
      if (aliveAlpha.length === 0 && aliveBravo.length > 0) {
        room.phase = 'ended';
        room.winnerTeam = 'bravo';
        room.winnerId = aliveBravo[0].id;
        room.winnerName = TEAMS.bravo.name;
        room.dirty = true;
      } else if (aliveBravo.length === 0 && aliveAlpha.length > 0) {
        room.phase = 'ended';
        room.winnerTeam = 'alpha';
        room.winnerId = aliveAlpha[0].id;
        room.winnerName = TEAMS.alpha.name;
        room.dirty = true;
      } else if (aliveAlpha.length === 0 && aliveBravo.length === 0) {
        room.phase = 'ended';
        room.winnerTeam = null;
        room.winnerId = null;
        room.winnerName = 'تعادل';
        room.dirty = true;
      }
    } else if (aliveAlpha.length === 0 && aliveBravo.length === 0) {
      room.phase = 'ended';
      room.winnerTeam = null;
      room.winnerId = null;
      room.winnerName = null;
      room.dirty = true;
    }
  } else if (room.mode === 'dm') {
    const alphaReached = room.teamScores.alpha >= TARGET_TEAM_KILLS_DM;
    const bravoReached = room.teamScores.bravo >= TARGET_TEAM_KILLS_DM;
    if (alphaReached || bravoReached || now >= room.matchEndsAt) {
      let winTeam: TeamId | null = null;
      if (room.teamScores.alpha > room.teamScores.bravo) winTeam = 'alpha';
      else if (room.teamScores.bravo > room.teamScores.alpha) winTeam = 'bravo';
      room.phase = 'ended';
      room.winnerTeam = winTeam;
      room.winnerName = winTeam ? TEAMS[winTeam].name : 'تعادل';
      room.winnerId = winTeam ? players.find((p) => p.team === winTeam)?.id ?? null : null;
      room.dirty = true;
    }
  }
}

function handlePlayerFire(room: InternalRoom, shooter: PlayerState, msg: { yaw: number; pitch: number; weaponId: WeaponId; ads: boolean }): void {
  const now = Date.now();
  if (room.phase !== 'playing' || !shooter.alive) return;
  if (shooter.reloadingUntil > now) return;

  const weaponId = shooter.unlockedWeapons.includes(msg.weaponId) ? msg.weaponId : shooter.weaponId;
  shooter.weaponId = weaponId;
  const weapon = WEAPONS[weaponId];

  if (now - shooter.lastShotAt < weapon.fireRateMs * 0.85) return;
  if ((shooter.ammo[weaponId] ?? 0) <= 0) return;

  shooter.ammo[weaponId] -= 1;
  shooter.lastShotAt = now;
  shooter.yaw = normalizeAngleDeg(msg.yaw);
  shooter.pitch = Math.max(-45, Math.min(45, msg.pitch));

  const spreadFactor = msg.ads ? 0.35 : 1.0;
  const aimYaw = shooter.yaw;
  const aimPitch = shooter.pitch;

  // Only target players on the OPPOSING team (no friendly fire)
  let hitPlayer: { player: PlayerState; dist: number; headshot: boolean } | null = null;
  for (const target of room.players.values()) {
    if (target.id === shooter.id || target.team === shooter.team || !target.alive) continue;
    const dist = distanceBetween(shooter.x, shooter.z, target.x, target.z);
    if (dist > weapon.range || dist < 0.2) continue;

    const targetBearing = bearingBetween(shooter.x, shooter.z, target.x, target.z);
    const yawDelta = Math.abs(angleDiffDeg(targetBearing, aimYaw));
    const halfWidthDeg = Math.min(24, Math.max(2.6, ((0.85 * 180) / Math.PI) / dist * 1.6)) + weapon.spreadDeg * spreadFactor * 0.4;

    if (yawDelta <= halfWidthDeg) {
      const headHit = Math.abs(aimPitch - 4.5) <= Math.max(3.2, 8.5 / Math.sqrt(dist)) && yawDelta <= halfWidthDeg * 0.72;
      const bodyHit = aimPitch >= -16 && aimPitch <= 14;
      if (headHit || bodyHit) {
        if (!hitPlayer || dist < hitPlayer.dist) {
          hitPlayer = { player: target, dist, headshot: headHit };
        }
      }
    }
  }

  let hitDrone: { drone: TrainingDrone; dist: number; headshot: boolean } | null = null;
  for (const drone of room.drones) {
    if (!drone.alive) continue;
    const dist = distanceBetween(shooter.x, shooter.z, drone.x, drone.z);
    if (dist > weapon.range) continue;
    const targetBearing = bearingBetween(shooter.x, shooter.z, drone.x, drone.z);
    const yawDelta = Math.abs(angleDiffDeg(targetBearing, aimYaw));
    const halfWidthDeg = Math.min(22, Math.max(3.2, ((1.15 * 180) / Math.PI) / dist * 1.5));
    const elevDeg = (Math.atan2(drone.y - 1.5, dist) * 180) / Math.PI;
    const pitchDelta = Math.abs(aimPitch - elevDeg);

    if (yawDelta <= halfWidthDeg && pitchDelta <= Math.max(9, halfWidthDeg * 1.35)) {
      if (!hitDrone || dist < hitDrone.dist) {
        hitDrone = { drone, dist, headshot: pitchDelta <= halfWidthDeg * 0.5 && yawDelta <= halfWidthDeg * 0.6 };
      }
    }
  }

  let hitCrate: { crate: LootCrate; dist: number } | null = null;
  for (const crate of room.crates) {
    const dist = distanceBetween(shooter.x, shooter.z, crate.x, crate.z);
    if (dist > weapon.range) continue;
    const targetBearing = bearingBetween(shooter.x, shooter.z, crate.x, crate.z);
    const yawDelta = Math.abs(angleDiffDeg(targetBearing, aimYaw));
    const halfWidthDeg = Math.min(20, Math.max(3.2, ((1.3 * 180) / Math.PI) / dist * 1.4));
    const elevDeg = (Math.atan2(crate.y - 1.4, dist) * 180) / Math.PI;
    if (yawDelta <= halfWidthDeg && Math.abs(aimPitch - elevDeg) <= Math.max(10, halfWidthDeg * 1.5)) {
      if (!hitCrate || dist < hitCrate.dist) {
        hitCrate = { crate, dist };
      }
    }
  }

  let shotEvent = {
    shooterId: shooter.id,
    shooterName: shooter.name,
    shooterX: shooter.x,
    shooterZ: shooter.z,
    weaponId,
    targetHit: false,
    headshot: false,
    victimId: null as string | null,
    victimX: null as number | null,
    victimZ: null as number | null,
    damage: 0,
    crateId: null as string | null,
    droneId: null as string | null,
    timestamp: now,
  };

  if (hitPlayer && (!hitDrone || hitPlayer.dist <= hitDrone.dist)) {
    const dmg = Math.round(weapon.damage * (hitPlayer.headshot ? weapon.headshotMult : 1));
    applyDamageToPlayer(room, hitPlayer.player, dmg, shooter, weapon.name, hitPlayer.headshot, false);
    shotEvent = {
      ...shotEvent,
      targetHit: true,
      headshot: hitPlayer.headshot,
      victimId: hitPlayer.player.id,
      victimX: hitPlayer.player.x,
      victimZ: hitPlayer.player.z,
      damage: dmg,
    };
  } else if (hitDrone) {
    const dmg = Math.round(weapon.damage * (hitDrone.headshot ? weapon.headshotMult : 1));
    hitDrone.drone.hp = Math.max(0, hitDrone.drone.hp - dmg);
    hitDrone.drone.hitFlashUntil = now + 220;
    shooter.damageDealt += dmg;
    if (hitDrone.drone.hp <= 0) {
      hitDrone.drone.alive = false;
      hitDrone.drone.respawnAt = now + 5000;
      shooter.kills += 1;
      room.teamScores[shooter.team] += 1;
      addKillFeed(room, {
        killerName: shooter.name,
        victimName: hitDrone.drone.label,
        weaponName: weapon.name,
        headshot: hitDrone.headshot,
        isZone: false,
        isCrate: false,
      });
    }
    shotEvent = {
      ...shotEvent,
      targetHit: true,
      headshot: hitDrone.headshot,
      droneId: hitDrone.drone.id,
      victimX: hitDrone.drone.x,
      victimZ: hitDrone.drone.z,
      damage: dmg,
    };
  } else if (hitCrate) {
    hitCrate.crate.hp -= weapon.damage;
    shotEvent = {
      ...shotEvent,
      targetHit: true,
      crateId: hitCrate.crate.id,
      victimX: hitCrate.crate.x,
      victimZ: hitCrate.crate.z,
      damage: weapon.damage,
    };
    if (hitCrate.crate.hp <= 0) {
      const crate = hitCrate.crate;
      room.crates = room.crates.filter((c) => c.id !== crate.id);
      grantLoot(room, shooter, crate);
    }
  }

  broadcastToRoom(room.id, { type: 'shot:event', event: shotEvent });
  room.dirty = true;
}

function handleDisconnect(conn: ClientConn): void {
  clients.delete(conn);
  if (!conn.roomId || !conn.playerId) return;
  const room = rooms.get(conn.roomId);
  if (!room) return;
  const player = room.players.get(conn.playerId);
  if (player) {
    player.connected = false;
    room.dirty = true;
    if (room.phase === 'lobby' && room.hostId === player.id) {
      const nextHost = Array.from(room.players.values()).find((p) => p.connected && p.id !== player.id);
      if (nextHost) {
        player.isHost = false;
        nextHost.isHost = true;
        room.hostId = nextHost.id;
      }
    }
  }
}

function leaveCurrentRoom(conn: ClientConn): void {
  if (!conn.roomId || !conn.playerId) return;
  const room = rooms.get(conn.roomId);
  if (room) {
    const leaving = room.players.get(conn.playerId);
    if (leaving) {
      room.players.delete(conn.playerId);
      if (conn.sessionId) room.playerSessions.delete(conn.sessionId);
      if (room.hostId === leaving.id) {
        const nextHost = Array.from(room.players.values())[0];
        if (nextHost) {
          nextHost.isHost = true;
          room.hostId = nextHost.id;
        }
      }
      if (room.players.size === 0) {
        rooms.delete(room.id);
      } else {
        checkMatchEnd(room);
        room.dirty = true;
      }
    }
  }
  conn.roomId = null;
  conn.playerId = null;
}

let lastTickAt = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.15, (now - lastTickAt) / 1000);
  lastTickAt = now;

  for (const room of rooms.values()) {
    if (room.players.size === 0 && now - room.createdAt > 600000) {
      rooms.delete(room.id);
      continue;
    }

    if (room.phase === 'countdown' && now >= room.countdownEndsAt) {
      room.phase = 'playing';
      room.matchStartedAt = now;
      room.dirty = true;
    }

    if (room.phase === 'playing') {
      for (const p of room.players.values()) {
        if (p.reloadingUntil > 0 && now >= p.reloadingUntil) {
          const w = WEAPONS[p.weaponId];
          const need = w.magSize - p.ammo[p.weaponId];
          const take = Math.min(need, p.reserve[p.weaponId]);
          p.ammo[p.weaponId] += take;
          p.reserve[p.weaponId] -= take;
          p.reloadingUntil = 0;
          room.dirty = true;
        }
        if (!p.alive && p.respawnAt > 0 && now >= p.respawnAt) {
          const spawn = teamSpawnPosition(p.team, Math.floor(Math.random() * 4));
          p.alive = true;
          p.hp = 100;
          p.armor = 50;
          p.medkits = Math.max(p.medkits, 1);
          p.ammo = createInitialAmmo();
          p.respawnAt = 0;
          if (!room.useGpsPositions) {
            p.x = spawn.x;
            p.z = spawn.z;
            p.yaw = spawn.yaw;
          }
          room.dirty = true;
        }
      }

      for (let i = room.crates.length - 1; i >= 0; i--) {
        const c = room.crates[i];
        if (c.falling) {
          c.y -= 4.2 * dt;
          if (c.y <= 0.8) {
            c.y = 0.8;
            c.falling = false;
          }
          room.dirty = true;
        } else {
          for (const p of room.players.values()) {
            if (!p.alive) continue;
            if (distanceBetween(p.x, p.z, c.x, c.z) <= 3.6) {
              room.crates.splice(i, 1);
              grantLoot(room, p, c);
              break;
            }
          }
        }
      }

      if (now - room.lastCrateDropAt > 26000 && room.crates.length < 4) {
        spawnLootCrate(room);
      }

      for (const d of room.drones) {
        if (!d.alive) {
          if (now >= d.respawnAt) {
            d.alive = true;
            d.hp = d.maxHp;
            room.dirty = true;
          }
          continue;
        }
        d.patrolAngle += d.patrolSpeed * dt;
        d.x = d.baseX + Math.cos(d.patrolAngle) * d.patrolRadius;
        d.z = d.baseZ + Math.sin(d.patrolAngle) * d.patrolRadius;
        d.y = (d.kind === 'heavy' ? 1.8 : 1.3) + Math.sin(now * 0.002 + d.patrolAngle) * 0.25;
        if (room.players.size > 0 && now - d.lastShotAt > (d.kind === 'heavy' ? 4200 : 5400)) {
          const target = Array.from(room.players.values()).find((p) => p.alive);
          if (target && distanceBetween(d.x, d.z, target.x, target.z) < 38) {
            d.lastShotAt = now;
            if (Math.random() < 0.35) {
              applyDamageToPlayer(room, target, d.kind === 'heavy' ? 7 : 4, null, d.label, false, false);
            }
          }
        }
      }

      if (room.mode === 'br') {
        const z = room.zone;
        if (!z.shrinking && now >= z.nextShrinkAt) {
          z.shrinking = true;
        }
        if (z.shrinking) {
          const shrinkRate = 2.6 * dt;
          if (z.radius > z.targetRadius) {
            z.radius = Math.max(z.targetRadius, z.radius - shrinkRate);
            z.x += (z.targetX - z.x) * Math.min(1, dt * 0.22);
            z.z += (z.targetZ - z.z) * Math.min(1, dt * 0.22);
          } else {
            z.shrinking = false;
            z.phase += 1;
            z.damagePerSec = Math.min(18, 3.5 + z.phase * 2.5);
            const nextRadius = Math.max(6, z.radius * 0.56);
            const angle = Math.random() * Math.PI * 2;
            const maxShift = Math.max(0, (z.radius - nextRadius) * 0.5);
            z.targetX = z.x + Math.cos(angle) * maxShift;
            z.targetZ = z.z + Math.sin(angle) * maxShift;
            z.targetRadius = nextRadius;
            z.nextShrinkAt = now + 18000;
          }
        }

        if (Math.floor(now / 1000) !== Math.floor((now - dt * 1000) / 1000)) {
          for (const p of room.players.values()) {
            if (!p.alive) continue;
            const dist = distanceBetween(p.x, p.z, z.x, z.z);
            if (dist > z.radius) {
              applyDamageToPlayer(room, p, Math.round(z.damagePerSec), null, 'المنطقة الزرقاء', false, true);
            }
          }
        }
      }

      if (room.mode === 'dm' && now >= room.matchEndsAt) {
        checkMatchEnd(room);
      }
    }

    const interval = room.phase === 'playing' ? 95 : 350;
    if ((room.dirty || room.phase === 'playing') && now - room.lastBroadcastAt >= interval) {
      room.lastBroadcastAt = now;
      room.dirty = false;
      broadcastToRoom(room.id, { type: 'room:state', snapshot: buildSnapshot(room) });
    }
  }
}, 50);

async function bootstrap(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size, connectedPlayers: clients.size });
  });

  app.get('/api/room/:code', (req, res) => {
    const code = String(req.params.code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ exists: false, message: 'الغرفة غير موجودة' });
      return;
    }
    res.json({
      exists: true,
      id: room.id,
      mode: room.mode,
      phase: room.phase,
      alphaCount: teamCount(room, 'alpha'),
      bravoCount: teamCount(room, 'bravo'),
      maxTeamSize: MAX_TEAM_SIZE,
      playerCount: room.players.size,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const conn: ClientConn = { ws, roomId: null, playerId: null, sessionId: null };
    clients.add(conn);

    ws.on('message', (rawData) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(rawData)) as ClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        sendJson(ws, { type: 'pong', ts: msg.ts, serverTime: Date.now() });
        return;
      }

      if (msg.type === 'room:create') {
        leaveCurrentRoom(conn);
        const id = randomRoomCode();
        const playerId = uid('p');
        const sessionId = msg.sessionId || uid('s');
        const team: TeamId = msg.team === 'bravo' ? 'bravo' : 'alpha';
        const host = createPlayer(playerId, msg.name, team, true, 0);
        const room: InternalRoom = {
          id,
          mode: msg.mode,
          arenaTheme: msg.arenaTheme,
          phase: 'lobby',
          hostId: playerId,
          countdownEndsAt: 0,
          matchStartedAt: 0,
          matchEndsAt: 0,
          winnerId: null,
          winnerName: null,
          winnerTeam: null,
          teamScores: { alpha: 0, bravo: 0 },
          players: new Map([[playerId, host]]),
          playerSessions: new Map([[sessionId, playerId]]),
          drones: [],
          crates: [],
          zone: createInitialZone(),
          killFeed: [],
          useGpsPositions: false,
          gpsOrigin: null,
          lastCrateDropAt: Date.now(),
          lastBroadcastAt: 0,
          dirty: true,
          createdAt: Date.now(),
        };
        rooms.set(id, room);
        conn.roomId = id;
        conn.playerId = playerId;
        conn.sessionId = sessionId;

        if (msg.mode === 'training') {
          startMatch(room);
        }

        sendJson(ws, { type: 'room:joined', roomId: id, playerId, sessionId, snapshot: buildSnapshot(room) });
        return;
      }

      if (msg.type === 'room:join') {
        const roomId = String(msg.roomId || '').toUpperCase().trim();
        const room = rooms.get(roomId);
        if (!room) {
          sendJson(ws, { type: 'room:error', message: 'رمز الغرفة غير صحيح أو انتهت الغرفة' });
          return;
        }
        if (room.players.size >= MAX_PLAYERS_PER_ROOM) {
          sendJson(ws, { type: 'room:error', message: 'الغرفة ممتلئة (4 ضد 4 الحد الأقصى)' });
          return;
        }

        leaveCurrentRoom(conn);
        const sessionId = msg.sessionId || uid('s');
        const existingPlayerId = room.playerSessions.get(sessionId);
        let player: PlayerState;

        if (existingPlayerId && room.players.has(existingPlayerId)) {
          player = room.players.get(existingPlayerId)!;
          player.connected = true;
          player.name = sanitizeName(msg.name);
        } else {
          const team = pickTeamForJoin(room, msg.team);
          if (!team) {
            sendJson(ws, { type: 'room:error', message: 'الفريقين ممتلئين (4 لاعبين لكل فريق)' });
            return;
          }
          const playerId = uid('p');
          player = createPlayer(playerId, msg.name, team, false, teamCount(room, team));
          room.players.set(playerId, player);
          room.playerSessions.set(sessionId, playerId);
        }

        conn.roomId = room.id;
        conn.playerId = player.id;
        conn.sessionId = sessionId;
        room.dirty = true;

        sendJson(ws, { type: 'room:joined', roomId: room.id, playerId: player.id, sessionId, snapshot: buildSnapshot(room) });
        broadcastToRoom(room.id, { type: 'room:state', snapshot: buildSnapshot(room) }, conn);
        return;
      }

      if (msg.type === 'room:leave') {
        leaveCurrentRoom(conn);
        return;
      }

      if (!conn.roomId || !conn.playerId) return;
      const room = rooms.get(conn.roomId);
      if (!room) return;
      const player = room.players.get(conn.playerId);
      if (!player) return;

      switch (msg.type) {
        case 'room:ready': {
          player.ready = Boolean(msg.ready);
          room.dirty = true;
          break;
        }
        case 'room:team': {
          if (room.phase !== 'lobby') return;
          const targetTeam: TeamId = msg.team === 'bravo' ? 'bravo' : 'alpha';
          if (player.team === targetTeam) return;
          if (teamCount(room, targetTeam) >= MAX_TEAM_SIZE) {
            sendJson(ws, { type: 'room:error', message: `${TEAMS[targetTeam].name} مكتمل (4 لاعبين)` });
            return;
          }
          player.team = targetTeam;
          player.color = TEAMS[targetTeam].color;
          const spawn = teamSpawnPosition(targetTeam, teamCount(room, targetTeam) - 1);
          player.x = spawn.x;
          player.z = spawn.z;
          player.yaw = spawn.yaw;
          room.dirty = true;
          broadcastToRoom(room.id, { type: 'room:state', snapshot: buildSnapshot(room) });
          break;
        }
        case 'room:settings': {
          if (room.hostId !== player.id || room.phase !== 'lobby') return;
          if (msg.mode) room.mode = msg.mode;
          if (msg.arenaTheme) room.arenaTheme = msg.arenaTheme;
          if (typeof msg.useGpsPositions === 'boolean') room.useGpsPositions = msg.useGpsPositions;
          room.dirty = true;
          break;
        }
        case 'room:start': {
          if (room.hostId !== player.id) return;
          startMatch(room);
          broadcastToRoom(room.id, { type: 'room:state', snapshot: buildSnapshot(room) });
          break;
        }
        case 'room:rematch': {
          if (room.hostId !== player.id) return;
          startMatch(room);
          broadcastToRoom(room.id, { type: 'room:state', snapshot: buildSnapshot(room) });
          break;
        }
        case 'player:state': {
          if (room.useGpsPositions && typeof msg.lat === 'number' && typeof msg.lng === 'number') {
            if (!room.gpsOrigin) {
              room.gpsOrigin = { lat: msg.lat, lng: msg.lng };
            }
            const local = gpsToLocalMeters(room.gpsOrigin.lat, room.gpsOrigin.lng, msg.lat, msg.lng);
            player.x = Math.max(-ARENA_RADIUS, Math.min(ARENA_RADIUS, local.x));
            player.z = Math.max(-ARENA_RADIUS, Math.min(ARENA_RADIUS, local.z));
            player.gpsEnabled = true;
            player.lat = msg.lat;
            player.lng = msg.lng;
          } else if (typeof msg.x === 'number' && typeof msg.z === 'number') {
            const distFromOrigin = Math.sqrt(msg.x * msg.x + msg.z * msg.z);
            const limit = ARENA_RADIUS + 8;
            if (distFromOrigin > limit) {
              const s = limit / distFromOrigin;
              player.x = msg.x * s;
              player.z = msg.z * s;
            } else {
              player.x = msg.x;
              player.z = msg.z;
            }
          }
          if (typeof msg.yaw === 'number') player.yaw = normalizeAngleDeg(msg.yaw);
          if (typeof msg.pitch === 'number') player.pitch = Math.max(-45, Math.min(45, msg.pitch));
          break;
        }
        case 'player:weapon': {
          if (player.unlockedWeapons.includes(msg.weaponId)) {
            player.weaponId = msg.weaponId;
            player.reloadingUntil = 0;
            room.dirty = true;
          }
          break;
        }
        case 'player:reload': {
          const w = WEAPONS[player.weaponId];
          if (player.reloadingUntil === 0 && player.ammo[player.weaponId] < w.magSize && player.reserve[player.weaponId] > 0) {
            player.reloadingUntil = Date.now() + w.reloadMs;
            room.dirty = true;
          }
          break;
        }
        case 'player:heal': {
          if (player.alive && player.medkits > 0 && player.hp < player.maxHp) {
            player.medkits -= 1;
            player.hp = Math.min(player.maxHp, player.hp + 60);
            sendToPlayer(room.id, player.id, { type: 'heal:done', hp: player.hp, medkits: player.medkits });
            room.dirty = true;
          }
          break;
        }
        case 'player:fire': {
          handlePlayerFire(room, player, msg);
          break;
        }
      }
    });

    ws.on('close', () => handleDisconnect(conn));
    ws.on('error', () => handleDisconnect(conn));
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AR Arena server listening on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
