import { RotateCcw, Trophy, LogOut, Skull } from 'lucide-react';
import type { RoomSnapshot } from '../shared/types';

interface ResultModalProps {
  snapshot: RoomSnapshot;
  myPlayerId: string;
  isHost: boolean;
  onRematch: () => void;
  onLeave: () => void;
}

export function ResultModal({ snapshot, myPlayerId, isHost, onRematch, onLeave }: ResultModalProps) {
  const isWinner = snapshot.winnerId === myPlayerId;
  const leaderboard = [...snapshot.players].sort((a, b) => {
    if (a.id === snapshot.winnerId) return -1;
    if (b.id === snapshot.winnerId) return 1;
    return b.kills - a.kills || b.damageDealt - a.damageDealt;
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
      <div className="w-full max-w-xl rounded-2xl border border-white/10 bg-[#121820]/95 p-6 shadow-2xl">
        <div className="flex flex-col items-center text-center mb-6">
          <div
            className={`mb-3 flex h-14 w-14 items-center justify-center rounded-2xl ${
              isWinner ? 'bg-amber-500/20 text-amber-400' : 'bg-red-500/15 text-red-400'
            }`}
          >
            {isWinner ? <Trophy className="h-7 w-7" /> : <Skull className="h-7 w-7" />}
          </div>
          <h2 className="font-display text-3xl font-bold text-white">
            {isWinner ? 'النصر لك' : 'انتهت الجولة'}
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            {snapshot.winnerName
              ? `الناجي الأخير: ${snapshot.winnerName}`
              : 'لم يبق أي مقاتل على قيد الحياة'}
          </p>
        </div>

        <div className="mb-6 overflow-hidden rounded-xl border border-white/10 bg-black/25">
          <div className="grid grid-cols-12 border-b border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-400">
            <span className="col-span-1">#</span>
            <span className="col-span-5">المقاتل</span>
            <span className="col-span-3 text-center">قتلات</span>
            <span className="col-span-3 text-center">ضرر</span>
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-white/5">
            {leaderboard.map((p, idx) => (
              <div
                key={p.id}
                className={`grid grid-cols-12 items-center px-4 py-3 text-sm ${
                  p.id === myPlayerId ? 'bg-amber-500/10 text-white' : 'text-slate-200'
                }`}
              >
                <span className="font-mono-num col-span-1 text-xs text-slate-400">{idx + 1}</span>
                <div className="col-span-5 flex items-center gap-2 truncate">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: p.color }}
                  />
                  <span className="truncate font-semibold">{p.name}</span>
                  {p.id === myPlayerId && (
                    <span className="text-[11px] text-amber-400">(أنت)</span>
                  )}
                </div>
                <span className="font-mono-num col-span-3 text-center font-bold text-amber-300">
                  {p.kills}
                </span>
                <span className="font-mono-num col-span-3 text-center text-slate-300">
                  {p.damageDealt}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          {isHost ? (
            <button
              onClick={onRematch}
              className="flex flex-1 min-h-[48px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-3 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-400 active:scale-[0.98]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>جولة جديدة</span>
            </button>
          ) : (
            <div className="flex flex-1 min-h-[48px] items-center justify-center rounded-xl border border-white/10 bg-white/5 px-4 text-sm text-slate-300">
              بانتظار بدء المضيف جولة جديدة
            </div>
          )}
          <button
            onClick={onLeave}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10 active:scale-[0.98]"
          >
            <LogOut className="h-4 w-4" />
            <span>العودة للوبي</span>
          </button>
        </div>
      </div>
    </div>
  );
}
