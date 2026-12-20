import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Crosshair,
  HeartPulse,
  LogOut,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  TEAMS,
  WEAPON_ORDER,
  WEAPONS,
  type DamageEvent,
  type PlayerState,
  type RoomSnapshot,
  type ShotVisualEvent,
  type WeaponId,
} from '../shared/types';
import type { CameraState } from '../hooks/useCamera';
import { analyzeCrosshairFrame, captureProofThumbnail, type LockResult } from '../lib/colorDetect';
import { soundEngine } from '../lib/audio';
import { ScopeOverlay, WeaponView } from './WeaponView';

interface RealArBattleViewProps {
  snapshot: RoomSnapshot;
  myPlayerId: string;
  camera: CameraState;
  lastShotEvent: ShotVisualEvent | null;
  lastDamageEvent: DamageEvent | null;
  pingMs: number;
  onFireShot: (payload: {
    weaponId: WeaponId;
    targetId: string | null;
    headshot: boolean;
    confidence: number;
    proofDataUrl?: string | null;
  }) => void;
  onSelectWeapon: (weaponId: WeaponId) => void;
  onReload: () => void;
  onLeave: () => void;
}

const EMPTY_LOCK: LockResult = {
  enemyId: null,
  enemyName: null,
  enemyTeamColor: null,
  confidence: 0,
  headshot: false,
  matchedHex: null,
};

function vibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore on unsupported devices
  }
}

export function RealArBattleView({
  snapshot,
  myPlayerId,
  camera,
  lastShotEvent,
  lastDamageEvent,
  pingMs,
  onFireShot,
  onSelectWeapon,
  onReload,
  onLeave,
}: RealArBattleViewProps) {
  const me: PlayerState | undefined = useMemo(
    () => snapshot.players.find((p) => p.id === myPlayerId),
    [snapshot.players, myPlayerId],
  );

  const livingEnemies = useMemo(
    () => snapshot.players.filter((p) => me && p.team !== me.team && p.alive),
    [snapshot.players, me?.team],
  );

  const lockRef = useRef<LockResult>(EMPTY_LOCK);
  const adsRef = useRef(false);
  const firingRef = useRef(false);
  const lastLocalFireRef = useRef(0);
  const seqRef = useRef(0);

  const [lock, setLock] = useState<LockResult>(EMPTY_LOCK);
  const [ads, setAds] = useState(false);
  const [muted, setMuted] = useState(false);
  const [recoilKey, setRecoilKey] = useState(0);
  const [muzzleKey, setMuzzleKey] = useState(0);
  const [hitMarker, setHitMarker] = useState<{ key: number; headshot: boolean; damage: number; name: string } | null>(null);
  const [damageProof, setDamageProof] = useState<DamageEvent | null>(null);
  const [damageFlashKey, setDamageFlashKey] = useState(0);
  const [noTargetToast, setNoTargetToast] = useState(0);
  const [nowTs, setNowTs] = useState(() => Date.now());

  adsRef.current = ads;

  // Auto-open rear camera immediately when entering battle
  useEffect(() => {
    if (!camera.streamActive) {
      void camera.setCameraMode('environment');
    }
  }, []);

  // Clock tick for countdown, reloads, respawn timer
  useEffect(() => {
    const id = window.setInterval(() => setNowTs(Date.now()), 120);
    return () => window.clearInterval(id);
  }, []);

  // Real-time crosshair color lock scanner (~12Hz, ultra-lightweight)
  useEffect(() => {
    const id = window.setInterval(() => {
      const video = camera.videoRef.current;
      if (!video || !camera.streamActive || snapshot.phase !== 'playing' || !me?.alive) {
        lockRef.current = EMPTY_LOCK;
        setLock(EMPTY_LOCK);
        return;
      }
      const weapon = WEAPONS[me.weaponId];
      const zoom = adsRef.current ? weapon.zoomScale : 1;
      const res = analyzeCrosshairFrame(video, livingEnemies, snapshot.detectionMode, zoom);
      lockRef.current = res;
      setLock(res);
    }, 85);
    return () => window.clearInterval(id);
  }, [camera.streamActive, camera.videoRef, livingEnemies, me?.alive, me?.weaponId, snapshot.detectionMode, snapshot.phase]);

  // Process incoming shot confirmation events
  useEffect(() => {
    if (!lastShotEvent) return;
    if (lastShotEvent.shooterId === myPlayerId && lastShotEvent.targetHit) {
      seqRef.current += 1;
      soundEngine.playHitMarker(lastShotEvent.headshot);
      vibrate(lastShotEvent.headshot ? [40, 30, 70] : 30);
      setHitMarker({
        key: seqRef.current,
        headshot: lastShotEvent.headshot,
        damage: lastShotEvent.damage,
        name: lastShotEvent.victimName || '',
      });
    } else if (lastShotEvent.shooterId !== myPlayerId) {
      soundEngine.playGunshot(lastShotEvent.weaponId, 0.35);
    }
  }, [lastShotEvent, myPlayerId]);

  // Process incoming damage + show shot proof thumbnail from attacker's camera!
  useEffect(() => {
    if (!lastDamageEvent) return;
    soundEngine.playDamageTaken();
    vibrate(lastDamageEvent.damage >= 50 ? [120, 50, 180] : [80, 40, 80]);
    setDamageFlashKey(lastDamageEvent.timestamp);
    setDamageProof(lastDamageEvent);
    const t = window.setTimeout(() => {
      setDamageProof((curr) => (curr && curr.timestamp === lastDamageEvent.timestamp ? null : curr));
    }, 2400);
    return () => window.clearTimeout(t);
  }, [lastDamageEvent]);

  // Victory sound on match end
  useEffect(() => {
    if (snapshot.phase === 'ended' && me && snapshot.winnerTeam === me.team) {
      soundEngine.playVictory();
      vibrate([80, 60, 120, 60, 180]);
    }
  }, [snapshot.phase, snapshot.winnerTeam, me?.team]);

  const attemptFire = useCallback(() => {
    if (!me || !me.alive || snapshot.phase !== 'playing') return;
    const now = Date.now();
    if (me.reloadingUntil > now) return;
    const weapon = WEAPONS[me.weaponId];
    if (now - lastLocalFireRef.current < weapon.fireRateMs) return;

    if ((me.ammo[me.weaponId] ?? 0) <= 0) {
      soundEngine.playEmptyClick();
      window.setTimeout(() => soundEngine.playReload(me.weaponId), 110);
      onReload();
      lastLocalFireRef.current = now + 260;
      return;
    }

    lastLocalFireRef.current = now;
    soundEngine.unlock();
    soundEngine.playGunshot(me.weaponId, 1);
    vibrate(weapon.isSniper || me.weaponId === 's12k' ? 90 : 25);
    setRecoilKey((k) => k + 1);
    setMuzzleKey((k) => k + 1);

    const currentLock = lockRef.current;
    const video = camera.videoRef.current;
    const zoom = adsRef.current ? weapon.zoomScale : 1;
    const proofDataUrl =
      currentLock.enemyId && video && camera.streamActive ? captureProofThumbnail(video, zoom) : null;

    if (!currentLock.enemyId && snapshot.detectionMode === 'color') {
      setNoTargetToast(now);
    }

    onFireShot({
      weaponId: me.weaponId,
      targetId: currentLock.enemyId,
      headshot: currentLock.headshot,
      confidence: currentLock.confidence,
      proofDataUrl,
    });
  }, [camera.streamActive, camera.videoRef, me, onFireShot, onReload, snapshot.detectionMode, snapshot.phase]);

  // Auto-fire loop while fire button is held
  useEffect(() => {
    const id = window.setInterval(() => {
      if (firingRef.current && me && WEAPONS[me.weaponId].isAuto) {
        attemptFire();
      }
    }, 60);
    return () => window.clearInterval(id);
  }, [attemptFire, me?.weaponId]);

  if (!me) return null;

  const activeWeapon = WEAPONS[me.weaponId];
  const isReloading = me.reloadingUntil > nowTs;
  const zoomScale = ads ? activeWeapon.zoomScale : 1;
  const alphaAlive = snapshot.players.filter((p) => p.team === 'alpha' && p.alive).length;
  const bravoAlive = snapshot.players.filter((p) => p.team === 'bravo' && p.alive).length;
  const myTeamAlive = me.team === 'alpha' ? alphaAlive : bravoAlive;
  const countdownSec = Math.max(0, Math.ceil((snapshot.countdownEndsAt - nowTs) / 1000));
  const respawnSec = Math.max(0, Math.ceil((me.respawnAt - nowTs) / 1000));
  const isLocked = Boolean(lock.enemyId && snapshot.detectionMode === 'color');
  const showMissedHint = noTargetToast > 0 && nowTs - noTargetToast < 1100;

  return (
    <div
      className="ar-touch-lock fixed inset-0 overflow-hidden bg-[#0c1015] text-white"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* FULL-SCREEN REAL LIVE CAMERA (with optical zoom on ADS!) */}
      <video
        ref={camera.videoRef}
        playsInline
        muted
        autoPlay
        className={`absolute inset-0 h-full w-full object-cover transition-transform duration-150 ${
          camera.mode === 'user' ? '-scale-x-100' : ''
        }`}
        style={{
          transform: `${camera.mode === 'user' ? 'scaleX(-1) ' : ''}scale(${zoomScale})`,
        }}
      />

      {/* Camera unavailable fallback screen */}
      {!camera.streamActive && (
        <div className="fixed inset-0 z-10 flex flex-col items-center justify-center bg-[#0c1015]/95 p-6 text-center">
          <Camera className="h-14 w-14 text-amber-400 mb-3" />
          <h2 className="font-display text-xl font-bold text-white">الكاميرا مطلوبة للعب</h2>
          <p className="mt-2 max-w-xs text-sm text-slate-300">
            {camera.error || 'اسمح بصلاحية الكاميرا عشان تصوّب على صاحبك في الأوضة وتضربه.'}
          </p>
          <button
            onClick={() => void camera.setCameraMode('environment')}
            className="mt-5 min-h-[48px] rounded-xl bg-amber-500 px-6 text-sm font-extrabold text-slate-950"
          >
            فتح الكاميرا الخلفية
          </button>
        </div>
      )}

      {/* Subtle tap-to-shoot layer across camera center */}
      <div
        className="absolute inset-0 z-10"
        onPointerDown={() => {
          soundEngine.unlock();
          attemptFire();
        }}
      />

      {/* Dynamic AR Crosshair + Live Color Lock Indicator */}
      <div className="pointer-events-none fixed left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center">
        {!(ads && me.weaponId === 'awm') && (
          <div className="relative flex h-24 w-24 items-center justify-center">
            {/* Outer lock frame */}
            <div
              className={`absolute inset-0 rounded-2xl border-2 transition-all duration-100 ${
                isLocked
                  ? lock.headshot
                    ? 'scale-90 border-amber-400 shadow-[0_0_24px_rgba(251,191,36,0.65)]'
                    : 'scale-95 border-red-500 shadow-[0_0_20px_rgba(239,68,68,0.65)]'
                  : 'scale-100 border-white/30'
              }`}
            />
            {/* Inner crosshair ticks */}
            <span className={`absolute left-1/2 top-5 h-3 w-[2px] -translate-x-1/2 ${isLocked ? 'bg-red-400' : 'bg-white/90'}`} />
            <span className={`absolute bottom-5 left-1/2 h-3 w-[2px] -translate-x-1/2 ${isLocked ? 'bg-red-400' : 'bg-white/90'}`} />
            <span className={`absolute left-5 top-1/2 h-[2px] w-3 -translate-y-1/2 ${isLocked ? 'bg-red-400' : 'bg-white/90'}`} />
            <span className={`absolute right-5 top-1/2 h-[2px] w-3 -translate-y-1/2 ${isLocked ? 'bg-red-400' : 'bg-white/90'}`} />
            <span
              className={`h-2 w-2 rounded-full ${
                isLocked ? (lock.headshot ? 'bg-amber-400' : 'bg-red-500') : 'bg-amber-400'
              }`}
            />
          </div>
        )}

        {/* Lock name tag */}
        {isLocked && lock.enemyName && (
          <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-red-600/90 px-2.5 py-1 text-xs font-extrabold text-white shadow-lg">
            <span className="h-2.5 w-2.5 rounded-full border border-white/80" style={{ backgroundColor: lock.matchedHex || '#ef4444' }} />
            <span>{lock.headshot ? `رأس · ${lock.enemyName}` : `مقفول · ${lock.enemyName}`}</span>
          </div>
        )}

        {showMissedHint && !isLocked && (
          <div className="mt-2 rounded-lg bg-black/75 px-3 py-1 text-[11px] font-bold text-amber-200 backdrop-blur-sm">
            وجّه المربع على لون لبس الخصم
          </div>
        )}

        {/* Hitmarker X */}
        {hitMarker && (
          <div key={hitMarker.key} className="animate-hitmarker fixed left-1/2 top-1/2 flex flex-col items-center">
            <svg viewBox="0 0 44 44" className="h-12 w-12">
              <path
                d="M6 6 L16 16 M38 6 L28 16 M6 38 L16 28 M38 38 L28 28"
                stroke={hitMarker.headshot ? '#fbbf24' : '#ffffff'}
                strokeWidth={hitMarker.headshot ? 4 : 3}
                strokeLinecap="round"
              />
            </svg>
            <span className={`font-mono-num -mt-1 text-sm font-extrabold drop-shadow ${hitMarker.headshot ? 'text-amber-300' : 'text-white'}`}>
              -{hitMarker.damage} {hitMarker.headshot ? 'رأس!' : ''}
            </span>
          </div>
        )}
      </div>

      {/* ADS / 8x Optical Scope Overlay */}
      <ScopeOverlay weaponId={me.weaponId} ads={ads} />

      {/* Red damage flash */}
      {damageFlashKey > 0 && (
        <div
          key={damageFlashKey}
          className="animate-damage-vignette pointer-events-none fixed inset-0 z-20"
          style={{
            background: 'radial-gradient(circle, transparent 42%, rgba(239,68,68,0.68) 100%)',
          }}
        />
      )}

      {/* Shot Proof Thumbnail (shows victim the exact moment attacker hit them!) */}
      {damageProof && (
        <div
          key={damageProof.timestamp}
          className="pointer-events-none fixed left-1/2 top-20 z-30 -translate-x-1/2 flex items-center gap-3 rounded-2xl border border-red-400/60 bg-[#0c1015]/92 p-2.5 shadow-2xl backdrop-blur-md"
        >
          {damageProof.proofDataUrl && (
            <img
              src={damageProof.proofDataUrl}
              alt="لقطة الإصابة"
              className="h-16 w-16 rounded-xl object-cover border border-red-400/50 shrink-0"
            />
          )}
          <div className="pl-2 text-right">
            <p className="text-xs font-bold text-red-300">
              أصابك {damageProof.attackerName}
            </p>
            <p className="font-display text-lg font-extrabold text-white">
              -{damageProof.damage} دم {damageProof.headshot ? '(رأس!)' : ''}
            </p>
            <p className="text-[11px] text-slate-400">سلاح {damageProof.weaponName}</p>
          </div>
        </div>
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

      {/* Compact Top Bar (<12% height) */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-2 p-3 pt-safe">
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-white/15 bg-[#0c1015]/78 px-3 py-1.5 backdrop-blur-md">
          <span className="text-xs font-bold text-sky-300">
            الأزرق <strong className="font-mono-num text-sm text-white">{snapshot.mode === 'elimination' ? alphaAlive : snapshot.teamScores.alpha}</strong>
          </span>
          <span className="text-white/30 text-xs">ضد</span>
          <span className="text-xs font-bold text-red-300">
            <strong className="font-mono-num text-sm text-white">{snapshot.mode === 'elimination' ? bravoAlive : snapshot.teamScores.bravo}</strong> الأحمر
          </span>
          <span className="font-mono-num hidden sm:inline text-[11px] text-slate-400 mr-1">
            {pingMs || 24}ms
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={() => void camera.setCameraMode(camera.mode === 'environment' ? 'user' : 'environment')}
            title="قلب الكاميرا"
            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-white/15 bg-[#0c1015]/78 text-amber-300 backdrop-blur-md"
          >
            <Camera className="h-4 w-4" />
          </button>
          <button
            onClick={() => {
              const next = !muted;
              soundEngine.muted = next;
              setMuted(next);
            }}
            title="الصوت"
            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-white/15 bg-[#0c1015]/78 text-white backdrop-blur-md"
          >
            {muted ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            onClick={onLeave}
            title="خروج"
            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-white/15 bg-[#0c1015]/78 text-red-300 backdrop-blur-md"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Countdown overlay */}
      {snapshot.phase === 'countdown' && (
        <div className="pointer-events-none fixed inset-0 z-40 flex flex-col items-center justify-center bg-black/50 backdrop-blur-[2px]">
          <p className="text-sm font-bold text-amber-300">استعد — خذ مكانك في الأوضة!</p>
          <p className="font-display text-8xl font-extrabold text-white drop-shadow-2xl">
            {countdownSec || 1}
          </p>
          <p className="mt-2 text-xs text-slate-200">
            دم كل واحد 100 · {snapshot.detectionMode === 'color' ? 'صوّب المربع على لون لبس الخصم' : 'صوّب على صاحبك واضغط إطلاق'}
          </p>
        </div>
      )}

      {/* Eliminated / Respawn overlay */}
      {!me.alive && snapshot.phase === 'playing' && (
        <div className="fixed inset-0 z-30 flex flex-col items-center justify-center bg-red-950/75 p-6 text-center backdrop-blur-sm">
          <p className="font-display text-4xl font-extrabold text-white">تم إقصاؤك!</p>
          <p className="mt-2 text-base font-bold text-red-200">دمك وصل 0</p>
          <p className="mt-3 max-w-xs text-sm text-slate-200">
            {snapshot.mode === 'elimination'
              ? `ارفع يدك وانتظر نهاية الجولة · متبقي ${myTeamAlive} من ${TEAMS[me.team].name}`
              : `ارجع لمنطقة البداية — عودة خلال ${respawnSec} ثانية`}
          </p>
        </div>
      )}

      {/* Bottom Ergonomic Thumb HUD: NO JOYSTICK — You walk physically with your phone! */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex items-end justify-between gap-3 p-3 pb-safe sm:p-5">
        {/* Bottom Start (Right in RTL): Big FIRE + ADS + Reload + Ammo */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setAds((prev) => !prev)}
              className={`flex h-12 w-12 items-center justify-center rounded-full border backdrop-blur-md transition-all active:scale-95 ${
                ads
                  ? 'border-amber-400 bg-amber-500/40 text-amber-100'
                  : 'border-white/20 bg-[#0c1015]/78 text-white'
              }`}
              aria-label="سكوب زوم"
            >
              <Crosshair className="h-5 w-5" />
            </button>

            <button
              onClick={() => {
                soundEngine.playReload(me.weaponId);
                onReload();
              }}
              className="flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-[#0c1015]/78 text-white backdrop-blur-md transition-all active:scale-95"
              aria-label="إعادة تعبئة"
            >
              <RotateCw className={`h-5 w-5 ${isReloading ? 'animate-spin text-amber-400' : ''}`} />
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="rounded-xl border border-white/15 bg-[#0c1015]/82 px-3 py-1.5 text-center backdrop-blur-md">
              <div className="font-mono-num text-xl font-bold leading-none text-white">
                {me.ammo[me.weaponId]}
                <span className="text-xs font-medium text-slate-400">/{me.reserve[me.weaponId]}</span>
              </div>
              <div className="mt-0.5 text-[10px] font-bold text-amber-400">
                {isReloading ? 'تعبئة...' : activeWeapon.name}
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
              className={`flex h-[82px] w-[82px] items-center justify-center rounded-full border-2 text-base font-extrabold shadow-xl transition-transform active:scale-90 ${
                isLocked
                  ? 'border-red-300 bg-red-600 text-white shadow-[0_0_28px_rgba(239,68,68,0.75)]'
                  : 'border-amber-300 bg-amber-500 text-slate-950 shadow-[0_0_24px_rgba(245,158,11,0.5)]'
              }`}
              aria-label="إطلاق النار"
            >
              إطلاق
            </button>
          </div>
        </div>

        {/* Bottom End (Left in RTL): Clean 100 HP Bar + Scrollable 12-Weapon Bar */}
        <div className="pointer-events-auto flex flex-col items-start gap-2 max-w-[58vw] sm:max-w-[66vw]">
          <div className="flex w-full items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
            {WEAPON_ORDER.map((wId) => {
              const selected = me.weaponId === wId;
              return (
                <button
                  key={wId}
                  onClick={() => {
                    if (me.weaponId !== wId) soundEngine.playWeaponSwitch(wId);
                    onSelectWeapon(wId);
                  }}
                  className={`min-h-[34px] shrink-0 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-bold transition-colors ${
                    selected
                      ? 'bg-amber-500 text-slate-950'
                      : 'border border-white/15 bg-[#0c1015]/80 text-slate-200 backdrop-blur-md'
                  }`}
                >
                  {WEAPONS[wId].name}
                </button>
              );
            })}
          </div>

          <div className="w-[170px] sm:w-[210px] rounded-xl border border-white/15 bg-[#0c1015]/82 p-3 backdrop-blur-md">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                <HeartPulse className={`h-4 w-4 ${me.hp > 40 ? 'text-emerald-400' : 'text-red-500'}`} />
                <span>الدم</span>
              </span>
              <span className="font-mono-num text-lg font-extrabold leading-none text-white">
                {me.hp} <span className="text-xs font-medium text-slate-400">/ 100</span>
              </span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className={`h-full transition-all duration-150 ${
                  me.hp > 50 ? 'bg-emerald-400' : me.hp > 25 ? 'bg-amber-400' : 'bg-red-500'
                }`}
                style={{ width: `${(me.hp / me.maxHp) * 100}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
              <span>{TEAMS[me.team].name}</span>
              <span className="font-mono-num">قتلاتك: {me.kills}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
