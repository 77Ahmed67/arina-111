import { ARENA_RADIUS, type LootCrate, type PlayerState, type TrainingDrone, type ZoneState } from '../shared/types';

interface MiniRadarProps {
  me: PlayerState;
  players: PlayerState[];
  drones: TrainingDrone[];
  crates: LootCrate[];
  zone: ZoneState;
  yaw: number;
  isBrMode: boolean;
}

export function MiniRadar({ me, players, drones, crates, zone, yaw, isBrMode }: MiniRadarProps) {
  const size = 112;
  const center = size / 2;
  const scale = (size * 0.44) / ARENA_RADIUS;

  const toRadar = (wx: number, wz: number) => ({
    x: center + (wx - me.x) * scale,
    y: center + (wz - me.z) * scale,
  });

  const zonePos = toRadar(zone.x, zone.z);
  const targetZonePos = toRadar(zone.targetX, zone.targetZ);
  const coneRad = ((yaw - 90) * Math.PI) / 180;
  const coneSpread = (30 * Math.PI) / 180;
  const coneLen = 40;
  const c1x = center + Math.cos(coneRad - coneSpread) * coneLen;
  const c1y = center + Math.sin(coneRad - coneSpread) * coneLen;
  const c2x = center + Math.cos(coneRad + coneSpread) * coneLen;
  const c2y = center + Math.sin(coneRad + coneSpread) * coneLen;

  return (
    <div
      className="relative rounded-full border border-white/15 bg-[#0c1015]/75 backdrop-blur-md shadow-lg overflow-hidden"
      style={{ width: size, height: size }}
      aria-label="رادار الساحة"
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <clipPath id="radarClip">
            <circle cx={center} cy={center} r={center - 1} />
          </clipPath>
        </defs>
        <g clipPath="url(#radarClip)">
          {/* Subtle distance rings */}
          <circle cx={center} cy={center} r={18} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
          <circle cx={center} cy={center} r={36} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
          <line x1={center} y1={0} x2={center} y2={size} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
          <line x1={0} y1={center} x2={size} y2={center} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />

          {/* Blue zone & next safe zone */}
          {isBrMode && (
            <>
              <circle
                cx={zonePos.x}
                cy={zonePos.y}
                r={Math.max(4, zone.radius * scale)}
                fill="rgba(56,189,248,0.08)"
                stroke="#38bdf8"
                strokeWidth="1.6"
              />
              <circle
                cx={targetZonePos.x}
                cy={targetZonePos.y}
                r={Math.max(3, zone.targetRadius * scale)}
                fill="none"
                stroke="rgba(255,255,255,0.55)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            </>
          )}

          {/* View cone */}
          <polygon
            points={`${center},${center} ${c1x},${c1y} ${c2x},${c2y}`}
            fill="rgba(245,158,11,0.18)"
          />

          {/* Supply crates */}
          {crates.map((crate) => {
            const p = toRadar(crate.x, crate.z);
            return (
              <rect
                key={crate.id}
                x={p.x - 3}
                y={p.y - 3}
                width={6}
                height={6}
                rx={1}
                fill={crate.kind === 'awm' ? '#ef4444' : '#38bdf8'}
                stroke="#0c1015"
                strokeWidth="0.8"
              />
            );
          })}

          {/* Training drones */}
          {drones
            .filter((d) => d.alive)
            .map((d) => {
              const p = toRadar(d.x, d.z);
              return (
                <circle
                  key={d.id}
                  cx={p.x}
                  cy={p.y}
                  r={3}
                  fill="#fb923c"
                  stroke="#0c1015"
                  strokeWidth="0.8"
                />
              );
            })}

          {/* Other real players: Teammates vs Opponents */}
          {players
            .filter((pl) => pl.id !== me.id && pl.alive)
            .map((pl) => {
              const p = toRadar(pl.x, pl.z);
              const isTeammate = pl.team === me.team;
              const recentlyFired = Date.now() - pl.lastShotAt < 2500;
              return (
                <g key={pl.id}>
                  {!isTeammate && recentlyFired && (
                    <circle cx={p.x} cy={p.y} r={6} fill="rgba(239,68,68,0.28)" />
                  )}
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={isTeammate ? 3.5 : 3.2}
                    fill={isTeammate ? '#34d399' : '#ef4444'}
                    stroke="#0c1015"
                    strokeWidth="1"
                  />
                </g>
              );
            })}

          {/* Self marker */}
          <circle cx={center} cy={center} r={3.6} fill="#f8fafc" stroke="#f59e0b" strokeWidth="1.5" />
        </g>
      </svg>
      <span className="font-mono-num pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 text-[9px] font-semibold text-white/70">
        ش
      </span>
    </div>
  );
}
