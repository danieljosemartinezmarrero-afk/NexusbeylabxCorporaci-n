import { Compass, Orbit, Shield, Sparkles, Triangle, Zap } from 'lucide-react';
import type { TeamEmblemKey } from '../types/beylab';

export const TEAM_EMBLEMS: Array<{
  key: TeamEmblemKey;
  label: string;
  bgClass: string;
  iconColor: string;
}> = [
  { key: 'rotor', label: 'Rotor', bgClass: 'bg-slate-900', iconColor: 'text-blue-400' },
  { key: 'shield', label: 'Escudo', bgClass: 'bg-blue-900', iconColor: 'text-slate-100' },
  { key: 'apex', label: 'Vértice', bgClass: 'bg-slate-800', iconColor: 'text-emerald-400' },
  { key: 'orbit', label: 'Órbita', bgClass: 'bg-indigo-950', iconColor: 'text-sky-300' },
  { key: 'bolt', label: 'Impulso', bgClass: 'bg-zinc-900', iconColor: 'text-amber-400' },
  { key: 'crest', label: 'Emblema', bgClass: 'bg-blue-950', iconColor: 'text-blue-300' },
];

export function TeamEmblem({
  emblemKey,
  size = 'md',
}: {
  emblemKey: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const found = TEAM_EMBLEMS.find((e) => e.key === emblemKey) || TEAM_EMBLEMS[0];
  const dims =
    size === 'sm' ? 'w-9 h-9' : size === 'lg' ? 'w-16 h-16' : 'w-12 h-12';
  const iconDims =
    size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-8 h-8' : 'w-6 h-6';

  const Icon =
    found.key === 'shield'
      ? Shield
      : found.key === 'apex'
        ? Triangle
        : found.key === 'orbit'
          ? Orbit
          : found.key === 'bolt'
            ? Zap
            : found.key === 'crest'
              ? Sparkles
              : Compass;

  return (
    <div
      className={`${dims} ${found.bgClass} ${found.iconColor} rounded-xl border border-slate-700/60 flex items-center justify-center shrink-0`}
      aria-label={`Emblema ${found.label}`}
    >
      <Icon className={iconDims} />
    </div>
  );
}
