import {
  MAX_TEAM_SIZE,
  PLAYER_MAX_HP,
  TARGET_TEAM_KILLS,
  TEAMS,
  WEAPONS,
} from '../shared/types';
import type {
  ClientMessage,
  DetectionMode,
  GameMode,
  HsvColor,
  KillFeedItem,
  PlayerState,
  RoomSnapshot,
  ServerMessage,
  TeamId,
  WeaponId,
} from '../shared/types';

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;
}

function randomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function sanitizeName(raw: string): string {
  const s = String(raw || '').trim().slice(0, 18);
  return s.length > 0 ? s : 'مقاتل';
}

function createAmmo(): Record<WeaponId, number> {
  return {
    m416: WEAPONS.m416.magSize,
    akm: WEAPONS.akm.magSize,
    ump45: WEAPONS.ump45.magSize,
    awm: WEAPONS.awm.magSize,
  };
}

function createReserve(): Record<WeaponId, number> {
  return {
    m416: 120,
    akm: 90,
    ump45: 100,
    awm: 15,
  };
}

function createPlayer(id: string, name: string, team: TeamId, isHost: boolean): PlayerState {
  return {
    id,
    name: sanitizeName(name),
    team,
    color: TEAMS[team].color,
    shirtColor: null,
    isHost,
    ready: isHost,
    connected: true,
    alive: true,
    hp: PLAYER_MAX_HP,
    maxHp: PLAYER_MAX_HP,
    kills: 0,
    deaths: 0,
    damageDealt: 0,
    weaponId: 'm416',
    ammo: createAmmo(),
    reserve: createReserve(),
    reloadingUntil: 0,
    lastShotAt: 0,
    hitFlashUntil: 0,
    respawnAt: 0,
  };
}

/**
 * Pure client-side authoritative room engine that runs directly on the Host's phone
 * when playing Serverless P2P (zero backend server required).
 */
export class P2PHostEngine {
  public readonly id: string;
  public readonly hostId: string;
  public mode: GameMode;
  public detectionMode: DetectionMode;
  public phase: 'lobby' | 'countdown' | 'playing' | 'ended' = 'lobby';
  public countdownEndsAt = 0;
  public matchStartedAt = 0;
  public matchEndsAt = 0;
  public winnerTeam: TeamId | null = null;
  public winnerName: string | null = null;
  public teamScores: Record<TeamId, number> = { alpha: 0, bravo: 0 };
  public players = new Map<string, PlayerState>();
  public killFeed: KillFeedItem[] = [];
  private emitAll: (msg: ServerMessage) => void;
  private emitOne: (playerId: string, msg: ServerMessage) => void;

  constructor(
    hostName: string,
    mode: GameMode,
    detectionMode: DetectionMode,
    hostTeam: TeamId,
    emitAll: (msg: ServerMessage) => void,
    emitOne: (playerId: string, msg: ServerMessage) => void,
  ) {
    this.id = randomCode();
    this.hostId = uid('h');
    this.mode = mode;
    this.detectionMode = detectionMode;
    this.emitAll = emitAll;
    this.emitOne = emitOne;
    const host = createPlayer(this.hostId, hostName, hostTeam, true);
    this.players.set(this.hostId, host);
  }

  public teamCount(team: TeamId): number {
    let c = 0;
    for (const p of this.players.values()) if (p.team === team) c += 1;
    return c;
  }

  public pickTeam(preferred?: TeamId): TeamId | null {
    const a = this.teamCount('alpha');
    const b = this.teamCount('bravo');
    if (preferred === 'alpha' && a < MAX_TEAM_SIZE) return 'alpha';
    if (preferred === 'bravo' && b < MAX_TEAM_SIZE) return 'bravo';
    if (a <= b && a < MAX_TEAM_SIZE) return 'alpha';
    if (b < MAX_TEAM_SIZE) return 'bravo';
    if (a < MAX_TEAM_SIZE) return 'alpha';
    return null;
  }

  public addGuest(name: string, preferredTeam?: TeamId): PlayerState | null {
    const team = this.pickTeam(preferredTeam);
    if (!team) return null;
    const id = uid('g');
    const guest = createPlayer(id, name, team, false);
    this.players.set(id, guest);
    this.broadcastState();
    return guest;
  }

  public markDisconnected(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.connected = false;
    this.broadcastState();
  }

  public getSnapshot(): RoomSnapshot {
    return {
      id: this.id,
      mode: this.mode,
      detectionMode: this.detectionMode,
      phase: this.phase,
      hostId: this.hostId,
      countdownEndsAt: this.countdownEndsAt,
      matchStartedAt: this.matchStartedAt,
      matchEndsAt: this.matchEndsAt,
      winnerTeam: this.winnerTeam,
      winnerName: this.winnerName,
      teamScores: { ...this.teamScores },
      targetKills: TARGET_TEAM_KILLS,
      serverTime: Date.now(),
      players: Array.from(this.players.values()),
      killFeed: [...this.killFeed],
    };
  }

  public broadcastState(): void {
    this.emitAll({ type: 'room:state', snapshot: this.getSnapshot() });
  }

  public tick(now = Date.now()): void {
    let changed = false;

    if (this.phase === 'countdown' && now >= this.countdownEndsAt) {
      this.phase = 'playing';
      this.matchStartedAt = now;
      changed = true;
    }

    if (this.phase === 'playing') {
      for (const p of this.players.values()) {
        if (p.reloadingUntil > 0 && now >= p.reloadingUntil) {
          const w = WEAPONS[p.weaponId];
          const take = Math.min(w.magSize - p.ammo[p.weaponId], p.reserve[p.weaponId]);
          p.ammo[p.weaponId] += take;
          p.reserve[p.weaponId] -= take;
          p.reloadingUntil = 0;
          changed = true;
        }
        if (!p.alive && p.respawnAt > 0 && now >= p.respawnAt) {
          p.alive = true;
          p.hp = PLAYER_MAX_HP;
          p.ammo = createAmmo();
          p.respawnAt = 0;
          changed = true;
        }
      }
      if (this.mode === 'respawn' && now >= this.matchEndsAt) {
        this.checkMatchEnd();
        changed = true;
      }
    }

    if (changed) this.broadcastState();
  }

  public handleMessage(playerId: string, msg: ClientMessage): void {
    const player = this.players.get(playerId);
    if (!player) return;

    switch (msg.type) {
      case 'ping':
        this.emitOne(playerId, { type: 'pong', ts: msg.ts, serverTime: Date.now() });
        break;
      case 'room:ready':
        player.ready = Boolean(msg.ready);
        this.broadcastState();
        break;
      case 'room:team': {
        if (this.phase !== 'lobby') return;
        const target: TeamId = msg.team === 'bravo' ? 'bravo' : 'alpha';
        if (player.team === target) return;
        if (this.teamCount(target) >= MAX_TEAM_SIZE) {
          this.emitOne(playerId, { type: 'room:error', message: `${TEAMS[target].name} مكتمل (4 لاعبين)` });
          return;
        }
        player.team = target;
        player.color = TEAMS[target].color;
        this.broadcastState();
        break;
      }
      case 'room:shirtColor': {
        player.shirtColor = msg.shirtColor ? { ...msg.shirtColor } : null;
        this.broadcastState();
        break;
      }
      case 'room:settings': {
        if (playerId !== this.hostId || this.phase !== 'lobby') return;
        if (msg.mode === 'elimination' || msg.mode === 'respawn') this.mode = msg.mode;
        if (msg.detectionMode === 'color' || msg.detectionMode === 'free') this.detectionMode = msg.detectionMode;
        this.broadcastState();
        break;
      }
      case 'room:start':
      case 'room:rematch': {
        if (playerId !== this.hostId) return;
        this.startMatch();
        break;
      }
      case 'player:weapon': {
        if (WEAPONS[msg.weaponId]) {
          player.weaponId = msg.weaponId;
          player.reloadingUntil = 0;
          this.broadcastState();
        }
        break;
      }
      case 'player:reload': {
        const w = WEAPONS[player.weaponId];
        if (player.reloadingUntil === 0 && player.ammo[player.weaponId] < w.magSize && player.reserve[player.weaponId] > 0) {
          player.reloadingUntil = Date.now() + w.reloadMs;
          this.broadcastState();
        }
        break;
      }
      case 'player:fire':
        this.handleFire(player, msg);
        break;
    }
  }

  public startMatch(): void {
    const now = Date.now();
    this.phase = 'countdown';
    this.countdownEndsAt = now + 3000;
    this.matchStartedAt = now + 3000;
    this.matchEndsAt = this.mode === 'respawn' ? now + 3000 + 240000 : now + 3000 + 600000;
    this.winnerTeam = null;
    this.winnerName = null;
    this.teamScores = { alpha: 0, bravo: 0 };
    this.killFeed = [];
    for (const p of this.players.values()) {
      p.alive = true;
      p.hp = PLAYER_MAX_HP;
      p.maxHp = PLAYER_MAX_HP;
      p.kills = 0;
      p.deaths = 0;
      p.damageDealt = 0;
      p.weaponId = 'm416';
      p.ammo = createAmmo();
      p.reserve = createReserve();
      p.reloadingUntil = 0;
      p.lastShotAt = 0;
      p.hitFlashUntil = 0;
      p.respawnAt = 0;
    }
    this.broadcastState();
  }

  private handleFire(
    shooter: PlayerState,
    msg: { weaponId: WeaponId; targetId: string | null; headshot: boolean; confidence: number; proofDataUrl?: string | null },
  ): void {
    const now = Date.now();
    if (this.phase !== 'playing' || !shooter.alive || shooter.reloadingUntil > now) return;
    const weaponId = WEAPONS[msg.weaponId] ? msg.weaponId : shooter.weaponId;
    shooter.weaponId = weaponId;
    const weapon = WEAPONS[weaponId];
    if (now - shooter.lastShotAt < weapon.fireRateMs * 0.8) return;
    if ((shooter.ammo[weaponId] ?? 0) <= 0) return;

    shooter.ammo[weaponId] -= 1;
    shooter.lastShotAt = now;

    let hitTarget: PlayerState | null = null;
    let headshot = false;
    let damage = 0;

    if (msg.targetId) {
      const target = this.players.get(msg.targetId);
      const minConf = this.detectionMode === 'free' ? 0 : 0.12;
      if (target && target.id !== shooter.id && target.team !== shooter.team && target.alive && msg.confidence >= minConf) {
        hitTarget = target;
        headshot = Boolean(msg.headshot);
        damage = Math.round(weapon.damage * (headshot ? weapon.headshotMult : 1));
        target.hp = Math.max(0, target.hp - damage);
        target.hitFlashUntil = now + 260;
        shooter.damageDealt += damage;

        const safeProof =
          typeof msg.proofDataUrl === 'string' &&
          msg.proofDataUrl.startsWith('data:image/jpeg;base64,') &&
          msg.proofDataUrl.length <= 48000
            ? msg.proofDataUrl
            : null;

        this.emitOne(target.id, {
          type: 'damage:received',
          event: {
            attackerId: shooter.id,
            attackerName: shooter.name,
            weaponName: weapon.name,
            damage,
            headshot,
            proofDataUrl: safeProof,
            timestamp: now,
          },
        });

        if (target.hp <= 0) {
          target.alive = false;
          target.deaths += 1;
          shooter.kills += 1;
          this.teamScores[shooter.team] += 1;
          this.killFeed.unshift({
            id: uid('kf'),
            killerName: shooter.name,
            victimName: target.name,
            weaponName: weapon.name,
            headshot,
            timestamp: now,
          });
          if (this.killFeed.length > 5) this.killFeed.pop();
          if (this.mode === 'respawn') target.respawnAt = now + 5000;
          this.checkMatchEnd();
        }
      }
    }

    this.emitAll({
      type: 'shot:event',
      event: {
        shooterId: shooter.id,
        shooterName: shooter.name,
        weaponId,
        targetHit: Boolean(hitTarget),
        headshot,
        victimId: hitTarget ? hitTarget.id : null,
        victimName: hitTarget ? hitTarget.name : null,
        damage,
        timestamp: now,
      },
    });
    this.broadcastState();
  }

  private checkMatchEnd(): void {
    if (this.phase !== 'playing') return;
    const list = Array.from(this.players.values());
    const now = Date.now();
    if (this.mode === 'elimination') {
      const hasA = list.some((p) => p.team === 'alpha');
      const hasB = list.some((p) => p.team === 'bravo');
      const aliveA = list.filter((p) => p.team === 'alpha' && p.alive);
      const aliveB = list.filter((p) => p.team === 'bravo' && p.alive);
      if (hasA && hasB) {
        if (aliveA.length === 0 && aliveB.length > 0) {
          this.phase = 'ended';
          this.winnerTeam = 'bravo';
          this.winnerName = TEAMS.bravo.name;
        } else if (aliveB.length === 0 && aliveA.length > 0) {
          this.phase = 'ended';
          this.winnerTeam = 'alpha';
          this.winnerName = TEAMS.alpha.name;
        } else if (aliveA.length === 0 && aliveB.length === 0) {
          this.phase = 'ended';
          this.winnerTeam = null;
          this.winnerName = 'تعادل';
        }
      }
    } else if (
      this.teamScores.alpha >= TARGET_TEAM_KILLS ||
      this.teamScores.bravo >= TARGET_TEAM_KILLS ||
      now >= this.matchEndsAt
    ) {
      let win: TeamId | null = null;
      if (this.teamScores.alpha > this.teamScores.bravo) win = 'alpha';
      else if (this.teamScores.bravo > this.teamScores.alpha) win = 'bravo';
      this.phase = 'ended';
      this.winnerTeam = win;
      this.winnerName = win ? TEAMS[win].name : 'تعادل';
    }
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  // Strip ALL whitespace/newlines inserted by chat apps or copy/paste
  const clean = str.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  const binary = atob(clean + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

interface CompactSdpPayload {
  t: 'o' | 'a';
  u: string;
  p: string;
  f: string;
  m: string;
  x: string;
  c: string[];
}

function packDataChannelSdp(desc: RTCSessionDescriptionInit): CompactSdpPayload | null {
  const sdp = desc.sdp || '';
  const uMatch = sdp.match(/a=ice-ufrag:(\S+)/);
  const pMatch = sdp.match(/a=ice-pwd:(\S+)/);
  const fMatch = sdp.match(/a=fingerprint:sha-256\s+([0-9A-Fa-f:]+)/);
  if (!uMatch || !pMatch || !fMatch) return null;

  const mMatch = sdp.match(/a=mid:(\S+)/);
  const xMatch = sdp.match(/a=setup:(\S+)/);
  const fpHex = fMatch[1].replace(/:/g, '').toLowerCase();

  // Keep unique UDP candidates only (prioritizing srflx and host IPv4) to keep QR codes crisp & tiny
  const rawCands = Array.from(sdp.matchAll(/^a=candidate:(.+)$/gm)).map((m) => m[1].trim());
  const udpCands = rawCands.filter((line) => /\budp\b/i.test(line));
  const prioritized = [
    ...udpCands.filter((c) => /\btyp srflx\b/i.test(c)),
    ...udpCands.filter((c) => /\btyp host\b/i.test(c) && !/\.local\b/i.test(c)),
    ...udpCands.filter((c) => /\btyp host\b/i.test(c) && /\.local\b/i.test(c)),
    ...udpCands.filter((c) => /\btyp relay\b/i.test(c)),
  ];
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const c of prioritized) {
    const key = c.split(/\s+/).slice(2, 8).join(' ');
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(c);
    if (unique.length >= 6) break;
  }

  return {
    t: desc.type === 'offer' ? 'o' : 'a',
    u: uMatch[1],
    p: pMatch[1],
    f: fpHex,
    m: mMatch?.[1] || '0',
    x: xMatch?.[1] || (desc.type === 'offer' ? 'actpass' : 'active'),
    c: unique.length > 0 ? unique : rawCands.slice(0, 4),
  };
}

function unpackDataChannelSdp(payload: CompactSdpPayload): RTCSessionDescriptionInit | null {
  if (!payload.u || !payload.p || !payload.f || !/^[0-9a-fA-F]{64}$/.test(payload.f)) {
    return null;
  }
  const isOffer = payload.t === 'o';
  const fpPairs = payload.f.match(/.{2}/g);
  if (!fpPairs) return null;
  const fpFormatted = fpPairs.join(':').toUpperCase();
  const midVal = payload.m || '0';
  const setupVal = payload.x || (isOffer ? 'actpass' : 'active');
  const candidates = Array.isArray(payload.c) ? payload.c : [];

  const lines = [
    'v=0',
    `o=- ${isOffer ? '4829103847' : '9182736455'} 2 IN IP4 127.0.0.1`,
    's=-',
    't=0 0',
    `a=group:BUNDLE ${midVal}`,
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${payload.u}`,
    `a=ice-pwd:${payload.p}`,
    'a=ice-options:trickle',
    `a=fingerprint:sha-256 ${fpFormatted}`,
    `a=setup:${setupVal}`,
    `a=mid:${midVal}`,
    'a=sctp-port:5000',
    'a=max-message-size:262144',
    ...candidates.map((cand) => `a=candidate:${cand}`),
    '',
  ];

  return {
    type: isOffer ? 'offer' : 'answer',
    sdp: lines.join('\r\n'),
  };
}

/**
 * Encodes a WebRTC DataChannel Offer/Answer into a compact, universal, QR-friendly token (W2:).
 * Works across all browsers without requiring CompressionStream/DecompressionStream.
 */
export async function encodeSignalCode(desc: RTCSessionDescriptionInit): Promise<string> {
  const packed = packDataChannelSdp(desc);
  if (packed) {
    const raw = new TextEncoder().encode(JSON.stringify(packed));
    return `W2:${bytesToBase64Url(raw)}`;
  }
  const fallback = JSON.stringify({ t: desc.type === 'offer' ? 'o' : 'a', s: desc.sdp || '' });
  return `R1:${bytesToBase64Url(new TextEncoder().encode(fallback))}`;
}

export async function decodeSignalCode(code: string): Promise<RTCSessionDescriptionInit | null> {
  try {
    const compact = code.replace(/\s+/g, '');
    if (!compact) return null;

    if (compact.startsWith('W2:')) {
      const jsonText = new TextDecoder().decode(base64UrlToBytes(compact.slice(3)));
      const parsed = JSON.parse(jsonText) as CompactSdpPayload;
      return unpackDataChannelSdp(parsed);
    }

    let jsonText = '';
    if (compact.startsWith('Z1:') && typeof DecompressionStream !== 'undefined') {
      const bytes = base64UrlToBytes(compact.slice(3));
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      await writer.write(bytes as unknown as BufferSource);
      await writer.close();
      const buf = await new Response(ds.readable).arrayBuffer();
      jsonText = new TextDecoder().decode(buf);
    } else if (compact.startsWith('R1:')) {
      jsonText = new TextDecoder().decode(base64UrlToBytes(compact.slice(3)));
    } else {
      jsonText = code.trim();
    }
    const parsed = JSON.parse(jsonText) as { t: string; s: string };
    if (!parsed.s) return null;
    return { type: parsed.t === 'o' ? 'offer' : 'answer', sdp: parsed.s };
  } catch {
    return null;
  }
}

export type { HsvColor };
