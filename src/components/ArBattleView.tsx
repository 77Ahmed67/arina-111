import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Compass,
  Crosshair,
  HeartPulse,
  LogOut,
  MapPin,
  RotateCw,
  Shield,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ARENA_RADIUS,
  INITIAL_FOV_DEG,
  WEAPON_ORDER,
  WEAPONS,
  angleDiffDeg,
  bearingBetween,
  distanceBetween,
  normalizeAngleDeg,
} from '../shared/types';
import type {
  DamageEvent,
  LootKind,
  PlayerState,
  RoomSnapshot,
  ShotVisualEvent,
  WeaponId,
} from '../shared/types';
import type { CameraMode, CameraState } from '../hooks/useCamera';
import { ASSETS } from '../lib/assets';
import { soundEngine } from '../lib/audio';
import { MiniRadar } from './MiniRadar';
import { ScopeOverlay, WeaponView } from './WeaponView';

interface ArBattleViewProps {
  snapshot: RoomSnapshot;
  myPlayerId: string;
  camera: CameraState;
  lastShotEvent: ShotVisualEvent | null;
  lastDamageEvent: DamageEvent | null;
  lastLootNotice: { id: number; kind: LootKind; label: string } | null;
  lastHealAt: number;
  pingMs: number;
  onSendState: (payload: {
    x: number;
    z: number;
    yaw: number;
    pitch: number;
    gpsEnabled?: boolean;
    lat?: number | null;
    lng?: number | null;
  }) => void;
  onFire: (yaw: number, pitch: number, weaponId: WeaponId, ads: boolean) => void;
  onSelectWeapon: (weaponId: WeaponId) => void;
  onReload: () => void;
  onHeal: () => void;
  onLeave: () => void;
}

interface FloatingNumber {
  id: number;
  worldX: number;
  worldZ: number;
  worldY: number;
  text: string;
  headshot: boolean;
  createdAt: number;
}

interface ImpactParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface TracerBeam {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  createdAt: number;
  color: string;
}

const CARDINALS: Array<{ deg: number; label: string }> = [
  { deg: 0, label: 'ش' },
  { deg: 45, label: 'ش ق' },
  { deg: 90, label: 'ق' },
  { deg: 135, label: 'ج ق' },
  { deg: 180, label: 'ج' },
  { deg: 225, label: 'ج غ' },
  { deg: 270, label: 'غ' },
  { deg: 315, label: 'ش غ' },
];

export function ArBattleView({
  snapshot,
  myPlayerId,
  camera,
  lastShotEvent,
  lastDamageEvent,
  lastLootNotice,
  lastHealAt,
  pingMs,
  onSendState,
  onFire,
  onSelectWeapon,
  onReload,
  onHeal,
  onLeave,
}: ArBattleViewProps) {
  const me: PlayerState | undefined = useMemo(
    () => snapshot.players.find((p) => p.id === myPlayerId),
    [snapshot.players, myPlayerId],
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const snapshotRef = useRef<RoomSnapshot>(snapshot);
  snapshotRef.current = snapshot;

  // Local high-frequency pose refs for zero-latency aiming & movement
  const posRef = useRef({ x: me?.x ?? 0, z: me?.z ?? 0 });
  const yawRef = useRef(me?.yaw ?? 0);
  const pitchRef = useRef(me?.pitch ?? 0);
  const adsRef = useRef(false);
  const firingRef = useRef(false);
  const lastLocalFireRef = useRef(0);
  const keysRef = useRef<Set<string>>(new Set());
  const joystickRef = useRef({ active: false, dx: 0, dy: 0, originX: 0, originY: 0 });
  const dragRef = useRef({ active: false, lastX: 0, lastY: 0, moved: false });
  const gyroBaseRef = useRef<{ active: boolean; alphaOffset: number | null; lastAlpha: number; lastBeta: number }>({
    active: false,
    alphaOffset: null,
    lastAlpha: 0,
    lastBeta: 0,
  });

  const floatingNumbersRef = useRef<FloatingNumber[]>([]);
  const particlesRef = useRef<ImpactParticle[]>([]);
  const tracersRef = useRef<TracerBeam[]>([]);
  const seqRef = useRef(0);

  const [displayYaw, setDisplayYaw] = useState(me?.yaw ?? 0);
  const [ads, setAds] = useState(false);
  const [gyroEnabled, setGyroEnabled] = useState(false);
  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [muted, setMuted] = useState(false);
  const [recoilKey, setRecoilKey] = useState(0);
  const [muzzleKey, setMuzzleKey] = useState(0);
  const [hitMarker, setHitMarker] = useState<{ key: number; headshot: boolean } | null>(null);
  const [damageArc, setDamageArc] = useState<{ key: number; relDeg: number; isZone: boolean } | null>(null);
  const [healKey, setHealKey] = useState(0);
  const [joyVisual, setJoyVisual] = useState({ x: 0, y: 0 });
  const [visibleLoot, setVisibleLoot] = useState<{ id: number; label: string } | null>(null);
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [bgOffset, setBgOffset] = useState({ yaw: me?.yaw ?? 0, pitch: me?.pitch ?? 0 });

  adsRef.current = ads;

  // Keep local position synced when respawning or joining
  useEffect(() => {
    if (!me) return;
    if (snapshot.phase === 'countdown') {
      posRef.current = { x: me.x, z: me.z };
      yawRef.current = me.yaw;
      pitchRef.current = me.pitch;
    }
  }, [snapshot.phase, me?.id]);

  // Auto-attempt rear AR camera when entering a match if not already active
  const autoCamTriedRef = useRef(false);
  useEffect(() => {
    if (autoCamTriedRef.current) return;
    autoCamTriedRef.current = true;
    if (!camera.streamActive && !camera.error && camera.mode === 'backdrop') {
      void camera.setCameraMode('environment');
    }
  }, []);

  // Clock tick for countdown, reload bar, and match timer
  useEffect(() => {
    const id = window.setInterval(() => setNowTs(Date.now()), 120);
    return () => window.clearInterval(id);
  }, []);

  // Process incoming shot events for tracers, hitmarkers, audio, and floating numbers
  useEffect(() => {
    if (!lastShotEvent) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const isMine = lastShotEvent.shooterId === myPlayerId;

    if (!isMine && me) {
      const dist = distanceBetween(me.x, me.z, lastShotEvent.shooterX, lastShotEvent.shooterZ);
      const vol = Math.max(0.08, 1 - dist / 65);
      soundEngine.playGunshot(lastShotEvent.weaponId, vol * 0.65);
    }

    if (lastShotEvent.targetHit && lastShotEvent.victimX !== null && lastShotEvent.victimZ !== null) {
      seqRef.current += 1;
      floatingNumbersRef.current.push({
        id: seqRef.current,
        worldX: lastShotEvent.victimX,
        worldZ: lastShotEvent.victimZ,
        worldY: lastShotEvent.headshot ? 2.1 : 1.45,
        text: lastShotEvent.headshot ? `رأس -${lastShotEvent.damage}!` : `-${lastShotEvent.damage}`,
        headshot: lastShotEvent.headshot,
        createdAt: performance.now(),
      });

      if (isMine) {
        soundEngine.playHitMarker(lastShotEvent.headshot);
        setHitMarker({ key: seqRef.current, headshot: lastShotEvent.headshot });
        // Sparks at screen center reticle
        for (let i = 0; i < (lastShotEvent.headshot ? 14 : 8); i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 90 + Math.random() * 210;
          particlesRef.current.push({
            x: w / 2,
            y: h / 2,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0,
            maxLife: 0.28 + Math.random() * 0.2,
            color: lastShotEvent.headshot ? '#fbbf24' : '#f8fafc',
            size: lastShotEvent.headshot ? 3.5 : 2.5,
          });
        }
        tracersRef.current.push({
          startX: w * 0.72,
          startY: h * 0.78,
          endX: w / 2,
          endY: h / 2,
          createdAt: performance.now(),
          color: lastShotEvent.headshot ? '#fbbf24' : '#fde68a',
        });
      }
    } else if (isMine) {
      tracersRef.current.push({
        startX: w * 0.72,
        startY: h * 0.78,
        endX: w / 2 + (Math.random() - 0.5) * 18,
        endY: h / 2 + (Math.random() - 0.5) * 18,
        createdAt: performance.now(),
        color: '#fef08a',
      });
    }
  }, [lastShotEvent, myPlayerId]);

  // Process incoming damage
  useEffect(() => {
    if (!lastDamageEvent || !me) return;
    soundEngine.playDamageTaken();
    const attackerBearing = bearingBetween(posRef.current.x, posRef.current.z, lastDamageEvent.attackerX, lastDamageEvent.attackerZ);
    const relDeg = angleDiffDeg(attackerBearing, yawRef.current);
    setDamageArc({ key: lastDamageEvent.timestamp, relDeg, isZone: lastDamageEvent.isZone });
  }, [lastDamageEvent]);

  // Process heal confirmation
  useEffect(() => {
    if (lastHealAt > 0) {
      soundEngine.playLoot();
      setHealKey(lastHealAt);
    }
  }, [lastHealAt]);

  // Process loot pickup notice
  useEffect(() => {
    if (!lastLootNotice) return;
    soundEngine.playLoot();
    setVisibleLoot({ id: lastLootNotice.id, label: lastLootNotice.label });
    const t = window.setTimeout(() => {
      setVisibleLoot((curr) => (curr && curr.id === lastLootNotice.id ? null : curr));
    }, 2800);
    return () => window.clearTimeout(t);
  }, [lastLootNotice]);

  // Trigger Victory sound on end
  useEffect(() => {
    if (snapshot.phase === 'ended' && snapshot.winnerId === myPlayerId) {
      soundEngine.playVictory();
    }
  }, [snapshot.phase, snapshot.winnerId, myPlayerId]);

  // Fire helper
  const attemptFire = useCallback(() => {
    const snap = snapshotRef.current;
    const player = snap.players.find((p) => p.id === myPlayerId);
    if (!player || !player.alive || snap.phase !== 'playing') return;
    const now = Date.now();
    if (player.reloadingUntil > now) return;
    const weapon = WEAPONS[player.weaponId];
    if (now - lastLocalFireRef.current < weapon.fireRateMs) return;

    if ((player.ammo[player.weaponId] ?? 0) <= 0) {
      soundEngine.playEmptyClick();
      onReload();
      lastLocalFireRef.current = now + 260;
      return;
    }

    lastLocalFireRef.current = now;
    soundEngine.unlock();
    soundEngine.playGunshot(player.weaponId, 1);
    setRecoilKey((k) => k + 1);
    setMuzzleKey((k) => k + 1);
    onFire(yawRef.current, pitchRef.current, player.weaponId, adsRef.current);

    // Subtle upward recoil kick
    const recoilScale = adsRef.current ? 0.55 : 1;
    pitchRef.current = Math.min(38, pitchRef.current + weapon.recoilDeg * recoilScale * 0.65);
    yawRef.current = normalizeAngleDeg(yawRef.current + (Math.random() - 0.5) * weapon.recoilDeg * 0.45);
  }, [myPlayerId, onFire, onReload]);

  // Gyroscope toggle with iOS permission flow
  const toggleGyro = useCallback(async () => {
    if (gyroEnabled) {
      setGyroEnabled(false);
      gyroBaseRef.current.active = false;
      return;
    }
    const DeviceOrient = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof DeviceOrient?.requestPermission === 'function') {
      try {
        const res = await DeviceOrient.requestPermission();
        if (res !== 'granted') return;
      } catch {
        return;
      }
    }
    gyroBaseRef.current.alphaOffset = null;
    gyroBaseRef.current.active = true;
    setGyroEnabled(true);
  }, [gyroEnabled]);

  useEffect(() => {
    if (!gyroEnabled) return;
    const onOrientation = (ev: DeviceOrientationEvent) => {
      if (ev.alpha === null || ev.beta === null) return;
      const heading = typeof (ev as unknown as { webkitCompassHeading?: number }).webkitCompassHeading === 'number'
        ? (ev as unknown as { webkitCompassHeading: number }).webkitCompassHeading
        : 360 - ev.alpha;

      if (gyroBaseRef.current.alphaOffset === null) {
        gyroBaseRef.current.alphaOffset = heading - yawRef.current;
      }
      yawRef.current = normalizeAngleDeg(heading - gyroBaseRef.current.alphaOffset);
      // Beta 90° is upright phone pointing at horizon
      pitchRef.current = Math.max(-35, Math.min(35, ev.beta - 90));
    };
    window.addEventListener('deviceorientation', onOrientation, true);
    return () => window.removeEventListener('deviceorientation', onOrientation, true);
  }, [gyroEnabled]);

  // Optional real GPS tracking for outdoor AR play
  useEffect(() => {
    if (!gpsEnabled || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        onSendState({
          x: posRef.current.x,
          z: posRef.current.z,
          yaw: yawRef.current,
          pitch: pitchRef.current,
          gpsEnabled: true,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        setGpsEnabled(false);
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 6000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [gpsEnabled, onSendState]);

  // Keyboard bindings for desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toLowerCase();
      keysRef.current.add(key);

      if (key === ' ') {
        e.preventDefault();
        firingRef.current = true;
        attemptFire();
      } else if (key === 'r') {
        soundEngine.playReload();
        onReload();
      } else if (key === 'h') {
        onHeal();
      } else if (key === 'shift') {
        setAds((prev) => !prev);
      } else if (['1', '2', '3', '4'].includes(key)) {
        const idx = Number(key) - 1;
        const wId = WEAPON_ORDER[idx];
        const currMe = snapshotRef.current.players.find((p) => p.id === myPlayerId);
        if (wId && currMe?.unlockedWeapons.includes(wId)) {
          onSelectWeapon(wId);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      keysRef.current.delete(key);
      if (key === ' ') {
        firingRef.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [attemptFire, myPlayerId, onHeal, onReload, onSelectWeapon]);

  // Main 60fps simulation + AR projection canvas render loop
  useEffect(() => {
    let rafId = 0;
    let prevTime = performance.now();
    let lastNetSend = 0;
    let lastHudSync = 0;

    const frame = (nowPerf: number) => {
      const dt = Math.min(0.05, (nowPerf - prevTime) / 1000);
      prevTime = nowPerf;
      const snap = snapshotRef.current;
      const currMe = snap.players.find((p) => p.id === myPlayerId);

      // Process movement input (WASD + virtual joystick)
      let moveForward = -joystickRef.current.dy;
      let moveRight = joystickRef.current.dx;
      if (keysRef.current.has('w') || keysRef.current.has('arrowup')) moveForward += 1;
      if (keysRef.current.has('s') || keysRef.current.has('arrowdown')) moveForward -= 1;
      if (keysRef.current.has('d') || keysRef.current.has('arrowright')) moveRight += 1;
      if (keysRef.current.has('a') || keysRef.current.has('arrowleft')) moveRight -= 1;
      if (keysRef.current.has('q')) yawRef.current = normalizeAngleDeg(yawRef.current - 95 * dt);
      if (keysRef.current.has('e')) yawRef.current = normalizeAngleDeg(yawRef.current + 95 * dt);

      if (currMe?.alive && !gpsEnabled && (Math.abs(moveForward) > 0.04 || Math.abs(moveRight) > 0.04)) {
        const mag = Math.min(1, Math.hypot(moveForward, moveRight));
        const speed = (adsRef.current ? 4.2 : 8.8) * mag;
        const rad = (yawRef.current * Math.PI) / 180;
        const fwdX = Math.sin(rad);
        const fwdZ = -Math.cos(rad);
        const rgtX = Math.cos(rad);
        const rgtZ = Math.sin(rad);
        const nx = posRef.current.x + (fwdX * moveForward + rgtX * moveRight) * speed * dt;
        const nz = posRef.current.z + (fwdZ * moveForward + rgtZ * moveRight) * speed * dt;
        const dist = Math.hypot(nx, nz);
        if (dist > ARENA_RADIUS + 4) {
          posRef.current.x = (nx / dist) * (ARENA_RADIUS + 4);
          posRef.current.z = (nz / dist) * (ARENA_RADIUS + 4);
        } else {
          posRef.current.x = nx;
          posRef.current.z = nz;
        }
      }

      // Auto-fire when held
      if (firingRef.current && currMe) {
        const w = WEAPONS[currMe.weaponId];
        if (w.isAuto) {
          attemptFire();
        }
      }

      // Send pose to server at ~18Hz
      if (nowPerf - lastNetSend > 55) {
        lastNetSend = nowPerf;
        onSendState({
          x: posRef.current.x,
          z: posRef.current.z,
          yaw: yawRef.current,
          pitch: pitchRef.current,
        });
      }

      if (nowPerf - lastHudSync > 50) {
        lastHudSync = nowPerf;
        setDisplayYaw(yawRef.current);
        setBgOffset({ yaw: yawRef.current, pitch: pitchRef.current });
      }

      // Render AR overlay canvas
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = window.innerWidth;
        const h = window.innerHeight;
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          const weapon = currMe ? WEAPONS[currMe.weaponId] : WEAPONS.m416;
          const fovH = adsRef.current ? weapon.zoomFov : INITIAL_FOV_DEG;
          const fovV = fovH * (h / Math.max(1, w));
          const nowMs = Date.now();

          const project = (wx: number, wz: number, wy: number) => {
            const dx = wx - posRef.current.x;
            const dz = wz - posRef.current.z;
            const dist = Math.max(0.5, Math.hypot(dx, dz));
            const bearing = bearingBetween(posRef.current.x, posRef.current.z, wx, wz);
            const relYaw = angleDiffDeg(bearing, yawRef.current);
            const elev = (Math.atan2(wy - 1.5, dist) * 180) / Math.PI;
            const relPitch = elev - pitchRef.current;
            const visible = Math.abs(relYaw) <= fovH * 0.68;
            const sx = w / 2 + (relYaw / (fovH / 2)) * (w / 2);
            const sy = h / 2 - (relPitch / (fovV / 2)) * (h / 2);
            const pxScale = Math.min(2.6, Math.max(0.28, (h / 680) * (16 / dist) * (INITIAL_FOV_DEG / fovH)));
            return { sx, sy, dist, visible, pxScale, relYaw };
          };

          // Subtle AR ground horizon line when in backdrop mode
          if (camera.mode === 'backdrop') {
            const horizonY = h / 2 + (pitchRef.current / (fovV / 2)) * (h / 2);
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.14)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, horizonY);
            ctx.lineTo(w, horizonY);
            ctx.stroke();
          }

          // PUBG Blue Zone electric wall glow if player is near or outside zone
          if (snap.mode === 'br') {
            const distToCenter = distanceBetween(posRef.current.x, posRef.current.z, snap.zone.x, snap.zone.z);
            if (distToCenter > snap.zone.radius) {
              ctx.fillStyle = 'rgba(14, 165, 233, 0.18)';
              ctx.fillRect(0, 0, w, h);
              ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
              ctx.lineWidth = 8;
              ctx.strokeRect(4, 4, w - 8, h - 8);
            } else if (distToCenter > snap.zone.radius - 10) {
              const alpha = 0.08 * (1 - (snap.zone.radius - distToCenter) / 10);
              ctx.fillStyle = `rgba(56, 189, 248, ${alpha})`;
              ctx.fillRect(0, 0, w, h);
            }
          }

          // Build depth-sorted render list
          type RenderItem =
            | { type: 'player'; dist: number; data: PlayerState; proj: ReturnType<typeof project> }
            | { type: 'drone'; dist: number; data: (typeof snap.drones)[number]; proj: ReturnType<typeof project> }
            | { type: 'crate'; dist: number; data: (typeof snap.crates)[number]; proj: ReturnType<typeof project> };

          const items: RenderItem[] = [];
          for (const pl of snap.players) {
            if (pl.id === myPlayerId || !pl.alive) continue;
            const proj = project(pl.x, pl.z, 1.35);
            if (proj.visible) items.push({ type: 'player', dist: proj.dist, data: pl, proj });
          }
          for (const dr of snap.drones) {
            if (!dr.alive) continue;
            const proj = project(dr.x, dr.z, dr.y);
            if (proj.visible) items.push({ type: 'drone', dist: proj.dist, data: dr, proj });
          }
          for (const cr of snap.crates) {
            const proj = project(cr.x, cr.z, cr.y);
            if (proj.visible) items.push({ type: 'crate', dist: proj.dist, data: cr, proj });
          }
          items.sort((a, b) => b.dist - a.dist);

          for (const item of items) {
            const { sx, sy, pxScale, dist } = item.proj;
            ctx.save();
            ctx.translate(sx, sy);

            if (item.type === 'crate') {
              const crate = item.data;
              const size = Math.max(20, 44 * pxScale);
              // Red rising smoke plume
              for (let s = 0; s < 5; s++) {
                const drift = ((nowMs * 0.04 + s * 18) % 90);
                const sway = Math.sin(nowMs * 0.002 + s * 1.4) * 10 * pxScale;
                ctx.fillStyle = `rgba(239, 68, 68, ${Math.max(0.05, 0.32 - drift / 300)})`;
                ctx.beginPath();
                ctx.arc(sway, -size * 0.6 - drift * pxScale * 1.4, (10 + drift * 0.14) * pxScale, 0, Math.PI * 2);
                ctx.fill();
              }
              // Parachute if falling
              if (crate.falling) {
                ctx.strokeStyle = 'rgba(248,250,252,0.7)';
                ctx.lineWidth = Math.max(1, 1.4 * pxScale);
                ctx.beginPath();
                ctx.moveTo(-size * 0.4, -size * 0.5);
                ctx.lineTo(-size * 0.85, -size * 1.55);
                ctx.moveTo(size * 0.4, -size * 0.5);
                ctx.lineTo(size * 0.85, -size * 1.55);
                ctx.stroke();
                ctx.fillStyle = '#e2e8f0';
                ctx.beginPath();
                ctx.arc(0, -size * 1.55, size * 0.9, Math.PI, 0);
                ctx.fill();
              }
              // Cobalt crate body with yellow straps
              ctx.fillStyle = '#1d4ed8';
              ctx.strokeStyle = '#0f172a';
              ctx.lineWidth = 2;
              ctx.fillRect(-size / 2, -size / 2, size, size);
              ctx.strokeRect(-size / 2, -size / 2, size, size);
              ctx.fillStyle = '#facc15';
              ctx.fillRect(-size / 2, -size * 0.1, size, size * 0.18);
              ctx.fillRect(-size * 0.08, -size / 2, size * 0.16, size);
              // Label
              const labelText = crate.kind === 'awm' ? 'قناصة AWM' : crate.kind === 'armor' ? 'درع كامل' : crate.kind === 'medkit' ? 'إسعافات' : 'ذخيرة';
              ctx.font = '700 12px Cairo, sans-serif';
              ctx.textAlign = 'center';
              ctx.fillStyle = 'rgba(12,16,21,0.82)';
              ctx.fillRect(-44, size / 2 + 6, 88, 22);
              ctx.fillStyle = '#fde047';
              ctx.fillText(`${labelText} · ${Math.round(dist)}م`, 0, size / 2 + 21);
            } else if (item.type === 'drone') {
              const dr = item.data;
              const s = Math.max(0.45, Math.min(2.1, pxScale * 1.05));
              const flashing = dr.hitFlashUntil > nowMs;
              const bob = Math.sin(nowMs * 0.006 + dr.patrolAngle) * 5 * s;
              ctx.translate(0, bob);
              // Rotor arms
              ctx.strokeStyle = flashing ? '#ffffff' : '#94a3b8';
              ctx.lineWidth = 3 * s;
              ctx.beginPath();
              ctx.moveTo(-26 * s, -8 * s);
              ctx.lineTo(26 * s, -8 * s);
              ctx.stroke();
              // Spinning rotor blades
              const spin = (nowMs * 0.03) % (Math.PI * 2);
              ctx.strokeStyle = '#fb923c';
              ctx.lineWidth = 2 * s;
              [-24 * s, 24 * s].forEach((rx) => {
                ctx.beginPath();
                ctx.moveTo(rx - Math.cos(spin) * 14 * s, -12 * s);
                ctx.lineTo(rx + Math.cos(spin) * 14 * s, -12 * s);
                ctx.stroke();
              });
              // Body
              ctx.fillStyle = flashing ? '#fde047' : dr.kind === 'heavy' ? '#991b1b' : '#334155';
              ctx.beginPath();
              ctx.roundRect(-16 * s, -10 * s, 32 * s, 22 * s, 6 * s);
              ctx.fill();
              ctx.strokeStyle = '#f97316';
              ctx.lineWidth = 1.8 * s;
              ctx.stroke();
              // Sensor eye
              ctx.fillStyle = '#ef4444';
              ctx.beginPath();
              ctx.arc(0, 1 * s, 5 * s, 0, Math.PI * 2);
              ctx.fill();
              // HP bar + tag
              const bw = 54;
              ctx.fillStyle = 'rgba(0,0,0,0.65)';
              ctx.fillRect(-bw / 2, -26 * s - 16, bw, 5);
              ctx.fillStyle = '#fb923c';
              ctx.fillRect(-bw / 2, -26 * s - 16, bw * (dr.hp / dr.maxHp), 5);
              ctx.font = '600 11px Cairo, sans-serif';
              ctx.textAlign = 'center';
              ctx.fillStyle = '#fed7aa';
              ctx.fillText(`${dr.label} · ${Math.round(dist)}م`, 0, -26 * s - 22);
            } else {
              // Real human player: Ally vs Enemy visual distinction
              const pl = item.data;
              const isTeammate = currMe ? pl.team === currMe.team : false;
              const accentColor = isTeammate ? '#34d399' : '#ef4444';
              const s = Math.max(0.42, Math.min(2.3, pxScale * 1.15));
              const flashing = pl.hitFlashUntil > nowMs;
              const bob = Math.sin(nowMs * 0.005 + pl.x) * 2.5 * s;
              ctx.translate(0, bob);

              // Legs
              ctx.fillStyle = flashing ? '#fef08a' : '#1f2937';
              ctx.fillRect(-13 * s, 26 * s, 10 * s, 34 * s);
              ctx.fillRect(3 * s, 26 * s, 10 * s, 34 * s);

              // Tactical Vest / Torso
              ctx.fillStyle = flashing ? '#ffffff' : isTeammate ? '#1e3a5f' : '#3b1d24';
              ctx.strokeStyle = accentColor;
              ctx.lineWidth = 2 * s;
              ctx.beginPath();
              ctx.roundRect(-18 * s, -16 * s, 36 * s, 44 * s, 6 * s);
              ctx.fill();
              ctx.stroke();

              // Chest plate detail
              ctx.fillStyle = '#0f172a';
              ctx.fillRect(-12 * s, -8 * s, 24 * s, 22 * s);

              // Helmet & head
              ctx.fillStyle = flashing ? '#fde047' : '#1e293b';
              ctx.beginPath();
              ctx.arc(0, -30 * s, 13 * s, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = accentColor;
              ctx.lineWidth = 1.6 * s;
              ctx.stroke();
              // Visor goggles
              ctx.fillStyle = isTeammate ? '#38bdf8' : '#f59e0b';
              ctx.fillRect(-9 * s, -32 * s, 18 * s, 5.5 * s);

              // Rifle silhouette across torso
              ctx.fillStyle = '#0b0f14';
              ctx.fillRect(-4 * s, 0, 28 * s, 5 * s);

              // Muzzle flash when shooting
              if (nowMs - pl.lastShotAt < 130) {
                ctx.fillStyle = 'rgba(251, 191, 36, 0.9)';
                ctx.beginPath();
                ctx.arc(24 * s, 2.5 * s, 10 * s, 0, Math.PI * 2);
                ctx.fill();
              }

              // Name, HP, Armor & distance tag
              const bw = 58;
              ctx.fillStyle = 'rgba(12,16,21,0.78)';
              ctx.fillRect(-bw / 2, -52 * s - 14, bw, 6);
              ctx.fillStyle = isTeammate ? '#34d399' : '#ef4444';
              ctx.fillRect(-bw / 2, -52 * s - 14, bw * (pl.hp / pl.maxHp), 6);
              if (pl.armor > 0) {
                ctx.fillStyle = '#38bdf8';
                ctx.fillRect(-bw / 2, -52 * s - 19, bw * (pl.armor / pl.maxArmor), 3.5);
              }
              ctx.font = '700 12px Cairo, sans-serif';
              ctx.textAlign = 'center';
              ctx.fillStyle = isTeammate ? '#a7f3d0' : '#fecaca';
              ctx.shadowColor = 'rgba(0,0,0,0.9)';
              ctx.shadowBlur = 4;
              const prefix = isTeammate ? 'حليف · ' : '';
              ctx.fillText(`${prefix}${pl.name} · ${Math.round(dist)}م`, 0, -52 * s - 25);
              ctx.shadowBlur = 0;
            }
            ctx.restore();
          }

          // Bullet tracer beams
          for (let i = tracersRef.current.length - 1; i >= 0; i--) {
            const tr = tracersRef.current[i];
            const age = (nowPerf - tr.createdAt) / 110;
            if (age >= 1) {
              tracersRef.current.splice(i, 1);
              continue;
            }
            ctx.strokeStyle = tr.color;
            ctx.globalAlpha = 1 - age;
            ctx.lineWidth = 2.4 * (1 - age * 0.5);
            ctx.beginPath();
            ctx.moveTo(tr.startX, tr.startY);
            ctx.lineTo(tr.endX, tr.endY);
            ctx.stroke();
            ctx.globalAlpha = 1;
          }

          // Impact spark particles
          for (let i = particlesRef.current.length - 1; i >= 0; i--) {
            const pt = particlesRef.current[i];
            pt.life += dt;
            if (pt.life >= pt.maxLife) {
              particlesRef.current.splice(i, 1);
              continue;
            }
            pt.x += pt.vx * dt;
            pt.y += pt.vy * dt;
            pt.vy += 260 * dt;
            const alpha = 1 - pt.life / pt.maxLife;
            ctx.fillStyle = pt.color;
            ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, pt.size * alpha, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
          }

          // Floating damage numbers
          for (let i = floatingNumbersRef.current.length - 1; i >= 0; i--) {
            const fn = floatingNumbersRef.current[i];
            const age = (nowPerf - fn.createdAt) / 760;
            if (age >= 1) {
              floatingNumbersRef.current.splice(i, 1);
              continue;
            }
            const proj = project(fn.worldX, fn.worldZ, fn.worldY + age * 1.4);
            if (!proj.visible) continue;
            ctx.save();
            ctx.globalAlpha = 1 - age;
            ctx.font = fn.headshot ? '800 18px Changa, Cairo, sans-serif' : '700 15px IBM Plex Mono, monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#0c1015';
            ctx.fillText(fn.text, proj.sx + 1, proj.sy + 1);
            ctx.fillStyle = fn.headshot ? '#fbbf24' : '#f8fafc';
            ctx.fillText(fn.text, proj.sx, proj.sy);
            ctx.restore();
          }
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [attemptFire, camera.mode, gpsEnabled, myPlayerId, onSendState]);

  // Viewport drag-to-aim & tap-to-fire
  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    soundEngine.unlock();
    if (e.button === 2) {
      setAds((prev) => !prev);
      return;
    }
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    if (Math.hypot(dx, dy) > 2) dragRef.current.moved = true;

    const sens = adsRef.current ? 0.14 : 0.28;
    yawRef.current = normalizeAngleDeg(yawRef.current + dx * sens);
    pitchRef.current = Math.max(-35, Math.min(35, pitchRef.current - dy * sens));
  };

  const handleViewportPointerUp = () => {
    const wasTap = !dragRef.current.moved;
    dragRef.current.active = false;
    if (wasTap) {
      attemptFire();
    }
  };

  // Virtual thumb joystick handlers
  const handleJoyStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    joystickRef.current = {
      active: true,
      dx: 0,
      dy: 0,
      originX: rect.left + rect.width / 2,
      originY: rect.top + rect.height / 2,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!joystickRef.current.active) return;
    e.stopPropagation();
    const maxR = 36;
    const rx = e.clientX - joystickRef.current.originX;
    const ry = e.clientY - joystickRef.current.originY;
    const dist = Math.hypot(rx, ry);
    const clamped = Math.min(maxR, dist);
    const ang = Math.atan2(ry, rx);
    const nx = Math.cos(ang) * clamped;
    const ny = Math.sin(ang) * clamped;
    joystickRef.current.dx = nx / maxR;
    joystickRef.current.dy = ny / maxR;
    setJoyVisual({ x: nx, y: ny });
  };

  const handleJoyEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    joystickRef.current.active = false;
    joystickRef.current.dx = 0;
    joystickRef.current.dy = 0;
    setJoyVisual({ x: 0, y: 0 });
  };

  const cycleCamera = () => {
    const order: CameraMode[] = ['environment', 'user', 'backdrop'];
    const idx = order.indexOf(camera.mode);
    const next = order[(idx + 1) % order.length];
    void camera.setCameraMode(next);
  };

  if (!me) return null;

  const activeWeapon = WEAPONS[me.weaponId];
  const isReloading = me.reloadingUntil > nowTs;
  const alphaAlive = snapshot.players.filter((p) => p.team === 'alpha' && p.alive).length;
  const bravoAlive = snapshot.players.filter((p) => p.team === 'bravo' && p.alive).length;
  const countdownSec = Math.max(0, Math.ceil((snapshot.countdownEndsAt - nowTs) / 1000));
  const matchSecLeft = Math.max(0, Math.ceil((snapshot.matchEndsAt - nowTs) / 1000));
  const respawnSec = Math.max(0, Math.ceil((me.respawnAt - nowTs) / 1000));
  const outsideZone = snapshot.mode === 'br' && distanceBetween(me.x, me.z, snapshot.zone.x, snapshot.zone.z) > snapshot.zone.radius;
  const zoneTimerSec = Math.max(0, Math.ceil((snapshot.zone.nextShrinkAt - nowTs) / 1000));

  const backdropImg = snapshot.arenaTheme === 'urban' ? ASSETS.urbanArena : ASSETS.desertArena;
  const bgTranslateX = ((bgOffset.yaw % 360) / 360) * -28;
  const bgTranslateY = (bgOffset.pitch / 35) * 6;

  return (
    <div
      className="ar-touch-lock fixed inset-0 overflow-hidden bg-[#0c1015] text-white"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Layer 1: Live AR Camera Feed OR Panoramic Tactical Backdrop */}
      <video
        ref={camera.videoRef}
        playsInline
        muted
        autoPlay
        className={`absolute inset-0 h-full w-full object-cover ${
          camera.mode === 'user' ? '-scale-x-100' : ''
        } ${camera.streamActive && camera.mode !== 'backdrop' ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      />
      {(camera.mode === 'backdrop' || !camera.streamActive) && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#0c1015]">
          <img
            src={backdropImg}
            alt="ساحة القتال التكتيكية"
            referrerPolicy="no-referrer"
            className="h-[118%] w-[140%] max-w-none object-cover transition-transform duration-75"
            style={{
              transform: `translate(${bgTranslateX}%, ${-6 + bgTranslateY}%) scale(${ads ? 1.16 : 1.02})`,
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/15 to-black/45" />
        </div>
      )}

      {/* Layer 2: Interactive AR Aim Surface & Canvas */}
      <div
        className="absolute inset-0 z-10 cursor-crosshair"
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerUp}
        onPointerCancel={handleViewportPointerUp}
      >
        <canvas ref={canvasRef} className="pointer-events-none h-full w-full" />
      </div>

      {/* Layer 3: Center Crosshair & Hitmarker */}
      <div className="pointer-events-none fixed left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2">
        {!(ads && me.weaponId === 'awm') && (
          <div className="relative h-9 w-9">
            <span className={`absolute left-1/2 top-0 h-2.5 w-[2px] -translate-x-1/2 transition-all ${ads ? 'translate-y-1 bg-amber-400' : 'bg-white/90'}`} />
            <span className={`absolute bottom-0 left-1/2 h-2.5 w-[2px] -translate-x-1/2 transition-all ${ads ? '-translate-y-1 bg-amber-400' : 'bg-white/90'}`} />
            <span className={`absolute left-0 top-1/2 h-[2px] w-2.5 -translate-y-1/2 transition-all ${ads ? 'translate-x-1 bg-amber-400' : 'bg-white/90'}`} />
            <span className={`absolute right-0 top-1/2 h-[2px] w-2.5 -translate-y-1/2 transition-all ${ads ? '-translate-x-1 bg-amber-400' : 'bg-white/90'}`} />
            <span className="absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-400" />
          </div>
        )}
        {hitMarker && (
          <div
            key={hitMarker.key}
            className="animate-hitmarker absolute left-1/2 top-1/2 h-10 w-10"
          >
            <svg viewBox="0 0 40 40" className="h-full w-full">
              <path
                d="M7 7 L15 15 M33 7 L25 15 M7 33 L15 25 M33 33 L25 25"
                stroke={hitMarker.headshot ? '#fbbf24' : '#ffffff'}
                strokeWidth={hitMarker.headshot ? 3.2 : 2.4}
                strokeLinecap="round"
              />
            </svg>
          </div>
        )}
      </div>

      {/* ADS / 8x Scope */}
      <ScopeOverlay weaponId={me.weaponId} ads={ads} />

      {/* Damage vignette & directional indicator arc */}
      {damageArc && (
        <div key={damageArc.key} className="pointer-events-none fixed inset-0 z-20">
          <div
            className="animate-damage-vignette absolute inset-0"
            style={{
              background: damageArc.isZone
                ? 'radial-gradient(circle, transparent 48%, rgba(56,189,248,0.5) 100%)'
                : 'radial-gradient(circle, transparent 45%, rgba(239,68,68,0.55) 100%)',
            }}
          />
          <div
            className="absolute left-1/2 top-1/2 h-48 w-48 -translate-x-1/2 -translate-y-1/2"
            style={{ transform: `translate(-50%, -50%) rotate(${damageArc.relDeg}deg)` }}
          >
            <div className="mx-auto h-3 w-16 rounded-full bg-red-500/90 shadow-[0_0_16px_rgba(239,68,68,0.9)]" />
          </div>
        </div>
      )}

      {/* Heal emerald flash */}
      {healKey > 0 && (
        <div
          key={healKey}
          className="animate-heal-pulse pointer-events-none fixed inset-0 z-20"
          style={{ background: 'radial-gradient(circle, transparent 50%, rgba(52,211,153,0.45) 100%)' }}
        />
      )}

      {/* First-person weapon rig */}
      <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
        <WeaponView
          weaponId={me.weaponId}
          recoilKey={recoilKey}
          muzzleKey={muzzleKey}
          isReloading={isReloading}
          ads={ads}
        />
      </div>

      {/* Top HUD Bar */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-start justify-between gap-3 p-3 pt-safe sm:p-4">
        {/* Top Right (in RTL start): Radar + Zone info */}
        <div className="pointer-events-auto flex flex-col items-start gap-2">
          <MiniRadar
            me={me}
            players={snapshot.players}
            drones={snapshot.drones}
            crates={snapshot.crates}
            zone={snapshot.zone}
            yaw={displayYaw}
            isBrMode={snapshot.mode === 'br'}
          />
          <div className="flex items-center gap-2 rounded-lg bg-[#0c1015]/75 px-2.5 py-1 text-[11px] font-semibold backdrop-blur-md border border-white/10">
            <span className="font-mono-num text-amber-300">
              {snapshot.mode === 'br'
                ? outsideZone
                  ? 'خارج الزون!'
                  : snapshot.zone.shrinking
                  ? 'الزون ينكمش'
                  : `الزون ${zoneTimerSec}ث`
                : snapshot.mode === 'dm'
                ? `${Math.floor(matchSecLeft / 60)}:${String(matchSecLeft % 60).padStart(2, '0')}`
                : 'تدريب AR'}
            </span>
          </div>
        </div>

        {/* Top Center: Compass + Match stats */}
        <div className="flex flex-1 max-w-md flex-col items-center gap-2">
          {/* Compass strip */}
          <div className="relative h-8 w-full overflow-hidden rounded-lg border border-white/10 bg-[#0c1015]/70 backdrop-blur-md">
            <div className="absolute left-1/2 top-0 h-2 w-[2px] -translate-x-1/2 bg-amber-400" />
            {CARDINALS.map((c) => {
              const rel = angleDiffDeg(c.deg, displayYaw);
              if (Math.abs(rel) > 85) return null;
              const pct = 50 + (rel / 170) * 100;
              return (
                <span
                  key={c.deg}
                  className="font-display absolute top-2 -translate-x-1/2 text-[11px] font-bold text-slate-200"
                  style={{ left: `${pct}%` }}
                >
                  {c.label}
                </span>
              );
            })}
            {/* Enemy firing pings on compass */}
            {snapshot.players
              .filter((p) => p.id !== myPlayerId && p.team !== me.team && p.alive && nowTs - p.lastShotAt < 2600)
              .map((p) => {
                const brg = bearingBetween(me.x, me.z, p.x, p.z);
                const rel = angleDiffDeg(brg, displayYaw);
                const pct = Math.max(4, Math.min(96, 50 + (rel / 170) * 100));
                return (
                  <span
                    key={p.id}
                    className="absolute bottom-1 h-2 w-2 -translate-x-1/2 rotate-45 bg-red-500"
                    style={{ left: `${pct}%` }}
                  />
                );
              })}
            {/* Airdrop markers on compass */}
            {snapshot.crates.map((cr) => {
              const brg = bearingBetween(me.x, me.z, cr.x, cr.z);
              const rel = angleDiffDeg(brg, displayYaw);
              if (Math.abs(rel) > 85) return null;
              const pct = 50 + (rel / 170) * 100;
              return (
                <span
                  key={cr.id}
                  className="absolute bottom-1 h-2 w-2 -translate-x-1/2 bg-sky-400"
                  style={{ left: `${pct}%` }}
                />
              );
            })}
          </div>

          <div className="flex items-center gap-3 rounded-lg bg-[#0c1015]/75 px-3 py-1 text-xs font-bold text-white/95 backdrop-blur-md border border-white/10">
            <span className="flex items-center gap-1.5 text-sky-300">
              <span>الأزرق</span>
              <span className="font-mono-num text-sm text-white">
                {snapshot.mode === 'br' ? alphaAlive : snapshot.teamScores.alpha}
              </span>
            </span>
            <span aria-hidden="true" className="text-white/30">ضد</span>
            <span className="flex items-center gap-1.5 text-red-300">
              <span className="font-mono-num text-sm text-white">
                {snapshot.mode === 'br' ? bravoAlive : snapshot.teamScores.bravo}
              </span>
              <span>الأحمر</span>
            </span>
            <span aria-hidden="true" className="text-white/30">·</span>
            <span className="font-mono-num text-[11px] text-slate-300">{pingMs || 24}ms</span>
          </div>

          {/* Kill feed */}
          {snapshot.killFeed.length > 0 && (
            <div className="hidden sm:flex flex-col items-center gap-1">
              {snapshot.killFeed.slice(0, 2).map((kf) => (
                <div
                  key={kf.id}
                  className="rounded-md bg-black/55 px-2.5 py-0.5 text-[11px] text-slate-200 backdrop-blur-sm"
                >
                  <span className="font-bold text-amber-300">{kf.killerName}</span>
                  <span className="mx-1.5 text-slate-400">{kf.isCrate ? 'التقط' : `(${kf.weaponName})`}</span>
                  <span className={kf.isCrate ? 'text-sky-300' : 'text-red-300'}>{kf.victimName}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top Left (in RTL end): Quick tactical actions */}
        <div className="pointer-events-auto flex flex-col sm:flex-row items-end sm:items-center gap-1.5">
          <button
            onClick={cycleCamera}
            title="تبديل الكاميرا"
            className="flex min-h-[44px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#0c1015]/75 px-3 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/15"
          >
            <Camera className="h-4 w-4 text-amber-400" />
            <span className="hidden sm:inline">
              {camera.mode === 'environment' ? 'خلفية AR' : camera.mode === 'user' ? 'أمامية' : 'تكتيكي'}
            </span>
          </button>

          <button
            onClick={() => void toggleGyro()}
            title="جيروسكوب الهاتف"
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border backdrop-blur-md transition-colors ${
              gyroEnabled
                ? 'border-amber-400/60 bg-amber-500/25 text-amber-300'
                : 'border-white/15 bg-[#0c1015]/75 text-slate-200 hover:bg-white/15'
            }`}
          >
            <Compass className="h-4 w-4" />
          </button>

          {snapshot.useGpsPositions && (
            <button
              onClick={() => setGpsEnabled((v) => !v)}
              title="مزامنة GPS"
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border backdrop-blur-md transition-colors ${
                gpsEnabled
                  ? 'border-sky-400/60 bg-sky-500/25 text-sky-300'
                  : 'border-white/15 bg-[#0c1015]/75 text-slate-200 hover:bg-white/15'
              }`}
            >
              <MapPin className="h-4 w-4" />
            </button>
          )}

          <button
            onClick={() => {
              const next = !muted;
              soundEngine.muted = next;
              setMuted(next);
            }}
            title="الصوت"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/15 bg-[#0c1015]/75 text-slate-200 backdrop-blur-md transition-colors hover:bg-white/15"
          >
            {muted ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            onClick={onLeave}
            title="مغادرة"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/15 bg-[#0c1015]/75 text-red-300 backdrop-blur-md transition-colors hover:bg-red-500/20"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Camera fallback error toast */}
      {camera.error && (
        <div className="pointer-events-none fixed left-1/2 top-24 z-30 -translate-x-1/2 rounded-lg border border-amber-500/40 bg-[#0c1015]/90 px-4 py-2 text-xs text-amber-200 backdrop-blur-md">
          {camera.error}
        </div>
      )}

      {/* Loot picked toast */}
      {visibleLoot && (
        <div
          key={visibleLoot.id}
          className="pointer-events-none fixed left-1/2 top-28 z-30 -translate-x-1/2 rounded-lg border border-sky-400/50 bg-[#0c1015]/90 px-4 py-2 text-sm font-bold text-sky-200 backdrop-blur-md"
        >
          حصلت على: {visibleLoot.label}
        </div>
      )}

      {/* Countdown overlay */}
      {snapshot.phase === 'countdown' && (
        <div className="pointer-events-none fixed inset-0 z-40 flex flex-col items-center justify-center bg-black/45 backdrop-blur-[2px]">
          <p className="text-sm font-semibold text-amber-300">استعد للمعركة</p>
          <p className="font-display text-8xl font-extrabold text-white drop-shadow-[0_10px_28px_rgba(0,0,0,0.85)]">
            {countdownSec || 1}
          </p>
          <p className="mt-2 text-xs text-slate-300">اسحب الشاشة للتصويب · استخدم عصا الحركة أو WASD</p>
        </div>
      )}

      {/* Eliminated / Respawning banner */}
      {!me.alive && snapshot.phase === 'playing' && (
        <div className="pointer-events-none fixed inset-0 z-30 flex flex-col items-center justify-center bg-black/55 backdrop-blur-xs">
          <p className="font-display text-3xl font-bold text-red-400">تم إقصاؤك</p>
          <p className="mt-2 text-sm text-slate-200">
            {snapshot.mode === 'br'
              ? 'تشاهد المعركة حتى انتهاء الجولة'
              : `عودة للقتال خلال ${respawnSec} ثانية`}
          </p>
        </div>
      )}

      {/* Bottom Ergonomic HUD */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex items-end justify-between gap-2 p-3 pb-safe sm:p-5">
        {/* Bottom Start (Right in RTL): Fire, ADS, Reload, Ammo */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setAds((prev) => !prev)}
              className={`flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full border backdrop-blur-md transition-all active:scale-95 ${
                ads
                  ? 'border-amber-400 bg-amber-500/35 text-amber-200'
                  : 'border-white/20 bg-[#0c1015]/75 text-white'
              }`}
              aria-label="تصويب"
            >
              <Crosshair className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>

            <button
              onClick={() => {
                soundEngine.playReload();
                onReload();
              }}
              className="flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full border border-white/20 bg-[#0c1015]/75 text-white backdrop-blur-md transition-all active:scale-95"
              aria-label="إعادة تعبئة"
            >
              <RotateCw className={`h-5 w-5 ${isReloading ? 'animate-spin text-amber-400' : ''}`} />
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded-lg border border-white/10 bg-[#0c1015]/80 px-3 py-1.5 text-center backdrop-blur-md">
              <div className="font-mono-num text-xl font-bold leading-none text-white">
                {me.ammo[me.weaponId]}
                <span className="text-xs font-medium text-slate-400"> / {me.reserve[me.weaponId]}</span>
              </div>
              <div className="mt-0.5 text-[10px] font-semibold text-amber-400">
                {isReloading ? 'جاري التعبئة...' : activeWeapon.name}
              </div>
            </div>

            <button
              onPointerDown={(e) => {
                e.stopPropagation();
                firingRef.current = true;
                attemptFire();
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                firingRef.current = false;
              }}
              onPointerCancel={() => {
                firingRef.current = false;
              }}
              onPointerLeave={() => {
                firingRef.current = false;
              }}
              className="flex h-[74px] w-[74px] sm:h-[86px] sm:w-[86px] items-center justify-center rounded-full border-2 border-amber-300 bg-amber-500/90 text-sm font-extrabold text-slate-950 shadow-[0_0_24px_rgba(245,158,11,0.45)] transition-transform active:scale-90"
              aria-label="إطلاق النار"
            >
              إطلاق
            </button>
          </div>
        </div>

        {/* Bottom Center: Weapon Selector */}
        <div className="pointer-events-auto hidden md:flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#0c1015]/80 p-1.5 backdrop-blur-md">
          {WEAPON_ORDER.map((wId, idx) => {
            const unlocked = me.unlockedWeapons.includes(wId);
            const selected = me.weaponId === wId;
            return (
              <button
                key={wId}
                disabled={!unlocked}
                onClick={() => onSelectWeapon(wId)}
                className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  selected
                    ? 'bg-amber-500 text-slate-950'
                    : unlocked
                    ? 'text-slate-200 hover:bg-white/10'
                    : 'text-slate-500 opacity-50 cursor-not-allowed'
                }`}
              >
                <span className="font-mono-num ml-1 opacity-70">{idx + 1}</span>
                {WEAPONS[wId].name}
              </button>
            );
          })}
        </div>

        {/* Bottom End (Left in RTL): Joystick + HP / Armor / Medkit */}
        <div className="pointer-events-auto flex flex-col items-start gap-2.5">
          {/* Mobile weapon switcher compact */}
          <div className="flex md:hidden items-center gap-1">
            {me.unlockedWeapons.map((wId) => (
              <button
                key={wId}
                onClick={() => onSelectWeapon(wId)}
                className={`rounded-md px-2 py-1 text-[10px] font-bold transition-colors ${
                  me.weaponId === wId
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-[#0c1015]/80 text-slate-200 border border-white/10'
                }`}
              >
                {WEAPONS[wId].name}
              </button>
            ))}
          </div>

          <div className="flex items-end gap-2.5">
            {/* Virtual thumb movement joystick */}
            <div
              onPointerDown={handleJoyStart}
              onPointerMove={handleJoyMove}
              onPointerUp={handleJoyEnd}
              onPointerCancel={handleJoyEnd}
              className="relative flex h-[86px] w-[86px] items-center justify-center rounded-full border border-white/20 bg-[#0c1015]/60 backdrop-blur-sm touch-none"
              aria-label="عصا الحركة"
            >
              <div
                className="h-9 w-9 rounded-full bg-white/80 shadow-md transition-transform duration-75"
                style={{ transform: `translate(${joyVisual.x}px, ${joyVisual.y}px)` }}
              />
            </div>

            {/* HP / Armor / Medkit cluster */}
            <div className="flex flex-col gap-1.5 rounded-xl border border-white/10 bg-[#0c1015]/80 p-2.5 backdrop-blur-md min-w-[132px]">
              <div className="flex items-center gap-2">
                <Shield className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full bg-sky-400 transition-all duration-150"
                    style={{ width: `${(me.armor / me.maxArmor) * 100}%` }}
                  />
                </div>
                <span className="font-mono-num text-[11px] font-bold text-sky-200">{me.armor}</span>
              </div>
              <div className="flex items-center gap-2">
                <HeartPulse className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/15">
                  <div
                    className={`h-full transition-all duration-150 ${
                      me.hp > 40 ? 'bg-emerald-400' : 'bg-red-500'
                    }`}
                    style={{ width: `${(me.hp / me.maxHp) * 100}%` }}
                  />
                </div>
                <span className="font-mono-num text-[11px] font-bold text-white">{me.hp}</span>
              </div>
              <button
                onClick={onHeal}
                disabled={me.medkits <= 0 || me.hp >= me.maxHp}
                className="mt-0.5 flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg bg-emerald-500/20 text-[11px] font-bold text-emerald-200 transition-colors hover:bg-emerald-500/30 disabled:opacity-40"
              >
                <span>إسعاف ({me.medkits})</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
