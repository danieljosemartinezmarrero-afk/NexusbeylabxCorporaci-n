import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import type {
  BattleKeyframe,
  BattleSimulationResult,
  LaunchAngle,
  LauncherSide,
} from '../types/beylab';

interface BattleStadiumCanvasProps {
  simulation: BattleSimulationResult | null;
  comboA: string;
  launchAngleA: LaunchAngle;
  launcherSideA: LauncherSide;
  comboB: string;
  launchAngleB: LaunchAngle;
  launcherSideB: LauncherSide;
}

function interpolateFrame(frames: BattleKeyframe[], t: number): BattleKeyframe {
  if (frames.length === 0) {
    return { t: 0, x: 0, y: 0, spin: 0, speed: 0, stability: 0 };
  }
  if (t <= frames[0].t) return frames[0];
  if (t >= frames[frames.length - 1].t) return frames[frames.length - 1];
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    if (t >= a.t && t <= b.t) {
      const span = Math.max(0.0001, b.t - a.t);
      const u = (t - a.t) / span;
      return {
        t,
        x: a.x + (b.x - a.x) * u,
        y: a.y + (b.y - a.y) * u,
        spin: a.spin + (b.spin - a.spin) * u,
        speed: a.speed + (b.speed - a.speed) * u,
        stability: a.stability + (b.stability - a.stability) * u,
      };
    }
  }
  return frames[frames.length - 1];
}

export function BattleStadiumCanvas({
  simulation,
  comboA,
  launchAngleA,
  launcherSideA,
  comboB,
  launchAngleB,
  launcherSideB,
}: BattleStadiumCanvasProps) {
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [speedMult, setSpeedMult] = useState<0.5 | 1 | 2>(1);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);

  const duration = simulation?.durationSec || 12;

  useEffect(() => {
    setCurrentTime(0);
    setPlaying(Boolean(simulation));
    lastTsRef.current = null;
  }, [simulation]);

  useEffect(() => {
    if (!playing || !simulation) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }
    const tick = (ts: number) => {
      if (lastTsRef.current === null) lastTsRef.current = ts;
      const dt = ((ts - lastTsRef.current) / 1000) * speedMult;
      lastTsRef.current = ts;
      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next >= duration) {
          setPlaying(false);
          return duration;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastTsRef.current = null;
    };
  }, [playing, simulation, duration, speedMult]);

  // SVG coordinate helper: normalized [-1, 1] -> [40..360] inside 400x400 viewBox
  const toSvg = (nx: number, ny: number) => ({
    cx: 200 + nx * 165,
    cy: 200 + ny * 165,
  });

  const frameA = useMemo(
    () =>
      simulation
        ? interpolateFrame(simulation.beyA, currentTime)
        : {
            t: 0,
            x: launcherSideA === 'izquierdo' ? -0.62 : 0.62,
            y: 0.08,
            spin: 100,
            speed: 0,
            stability: 100,
          },
    [simulation, currentTime, launcherSideA]
  );

  const frameB = useMemo(
    () =>
      simulation
        ? interpolateFrame(simulation.beyB, currentTime)
        : {
            t: 0,
            x: launcherSideB === 'izquierdo' ? -0.62 : 0.62,
            y: -0.08,
            spin: 100,
            speed: 0,
            stability: 100,
          },
    [simulation, currentTime, launcherSideB]
  );

  const trailPoints = (frames: BattleKeyframe[]) => {
    const active = frames.filter((f) => f.t <= currentTime + 0.05);
    return active
      .map((f) => {
        const p = toSvg(f.x, f.y);
        return `${p.cx.toFixed(1)},${p.cy.toFixed(1)}`;
      })
      .join(' ');
  };

  const activeCollisions = (simulation?.collisions || []).filter(
    (c) => currentTime >= c.t && currentTime <= c.t + 1.15
  );

  const posA = toSvg(frameA.x, frameA.y);
  const posB = toSvg(frameB.x, frameB.y);
  const spinAngle = (currentTime * 720) % 360;

  return (
    <div className="space-y-4">
      <div className="relative w-full max-w-md mx-auto aspect-square bg-slate-950 rounded-2xl border border-slate-800 p-3 shadow-sm overflow-hidden">
        <svg
          viewBox="0 0 400 400"
          className="w-full h-full select-none"
          role="img"
          aria-label="Representación visual experimental del estadio Xtreme Stadium estándar de Beyblade X"
        >
          {/* Outer stadium frame */}
          <circle cx="200" cy="200" r="186" fill="#0f172a" stroke="#334155" strokeWidth="3" />

          {/* Over Finish Pockets (left & right upper) */}
          <path
            d="M 28 118 A 178 178 0 0 1 78 62 L 100 94 A 140 140 0 0 0 68 134 Z"
            fill="#1e293b"
            stroke="#475569"
            strokeWidth="1.5"
          />
          <text x="54" y="100" fontSize="9" fill="#94a3b8" textAnchor="middle">
            OVER
          </text>
          <path
            d="M 372 118 A 178 178 0 0 0 322 62 L 300 94 A 140 140 0 0 1 332 134 Z"
            fill="#1e293b"
            stroke="#475569"
            strokeWidth="1.5"
          />
          <text x="346" y="100" fontSize="9" fill="#94a3b8" textAnchor="middle">
            OVER
          </text>

          {/* Xtreme Finish Pocket (bottom center) */}
          <path
            d="M 150 374 A 180 180 0 0 0 250 374 L 242 344 A 150 150 0 0 1 158 344 Z"
            fill="#172554"
            stroke="#3b82f6"
            strokeWidth="1.5"
          />
          <text x="200" y="366" fontSize="8.5" fill="#93c5fd" textAnchor="middle" fontWeight="600">
            XTREME ZONE
          </text>

          {/* Main bowl rings */}
          <circle cx="200" cy="200" r="165" fill="#0b1220" stroke="#475569" strokeWidth="2" />
          <circle cx="200" cy="200" r="122" fill="none" stroke="#1e293b" strokeWidth="1.2" />
          <circle cx="200" cy="200" r="68" fill="none" stroke="#1e293b" strokeWidth="1.2" strokeDasharray="4 4" />
          <circle cx="200" cy="200" r="8" fill="none" stroke="#334155" strokeWidth="1" />

          {/* Iconic Xtreme Gear Rail arc along upper ridge */}
          <path
            d="M 62 150 A 148 148 0 0 1 338 150"
            fill="none"
            stroke="#60a5fa"
            strokeWidth="6"
            strokeDasharray="6 4"
            strokeLinecap="round"
            opacity="0.78"
          />
          <text x="200" y="36" fontSize="9.5" fill="#93c5fd" textAnchor="middle" fontWeight="600">
            RIEL XTREME (ESTÁNDAR X)
          </text>

          {/* Side Launcher Origin Labels */}
          <text x="24" y="204" fontSize="9" fill="#94a3b8" textAnchor="middle">
            IZQ
          </text>
          <text x="376" y="204" fontSize="9" fill="#94a3b8" textAnchor="middle">
            DER
          </text>

          {/* Launch vector preview arrows when at t=0 or idle */}
          {!simulation && (
            <>
              <g opacity="0.9">
                <line
                  x1={posA.cx}
                  y1={posA.cy}
                  x2={posA.cx + (launcherSideA === 'izquierdo' ? 38 : -38)}
                  y2={posA.cy + (launchAngleA === 'inclinado' ? -28 : 0)}
                  stroke="#3b82f6"
                  strokeWidth="2.5"
                  strokeDasharray="4 3"
                />
                <text x={posA.cx} y={posA.cy + 28} fontSize="9" fill="#60a5fa" textAnchor="middle">
                  A ({launchAngleA === 'inclinado' ? 'Inclinado' : 'Recto'})
                </text>
              </g>
              <g opacity="0.9">
                <line
                  x1={posB.cx}
                  y1={posB.cy}
                  x2={posB.cx + (launcherSideB === 'izquierdo' ? 38 : -38)}
                  y2={posB.cy + (launchAngleB === 'inclinado' ? 28 : 0)}
                  stroke="#fb923c"
                  strokeWidth="2.5"
                  strokeDasharray="4 3"
                />
                <text x={posB.cx} y={posB.cy - 22} fontSize="9" fill="#fdba74" textAnchor="middle">
                  B ({launchAngleB === 'inclinado' ? 'Inclinado' : 'Recto'})
                </text>
              </g>
            </>
          )}

          {/* Trajectories */}
          {simulation && (
            <>
              <polyline
                points={trailPoints(simulation.beyA)}
                fill="none"
                stroke="#3b82f6"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.7"
              />
              <polyline
                points={trailPoints(simulation.beyB)}
                fill="none"
                stroke="#f97316"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.7"
              />
            </>
          )}

          {/* Collision Bursts */}
          {activeCollisions.map((col, idx) => {
            const p = toSvg(col.x, col.y);
            const age = currentTime - col.t;
            const radius = 10 + age * 28;
            const opacity = Math.max(0, 1 - age / 1.15);
            return (
              <g key={`${col.t}-${idx}`} opacity={opacity}>
                <circle
                  cx={p.cx}
                  cy={p.cy}
                  r={radius}
                  fill="none"
                  stroke="#facc15"
                  strokeWidth="3"
                />
                <circle cx={p.cx} cy={p.cy} r="5" fill="#fef08a" />
                <text
                  x={p.cx}
                  y={Math.max(48, p.cy - 18)}
                  fontSize="9"
                  fill="#fef08a"
                  textAnchor="middle"
                  fontWeight="600"
                >
                  Choque ({col.intensity}/10)
                </text>
              </g>
            );
          })}

          {/* Beyblade A */}
          <g transform={`translate(${posA.cx}, ${posA.cy})`}>
            <circle
              r="16"
              fill="#1d4ed8"
              opacity={Math.max(0.25, frameA.spin / 100)}
              stroke="#93c5fd"
              strokeWidth="2"
            />
            <g transform={`rotate(${spinAngle})`}>
              <line x1="-11" y1="0" x2="11" y2="0" stroke="#eff6ff" strokeWidth="2.5" />
              <line x1="0" y1="-11" x2="0" y2="11" stroke="#60a5fa" strokeWidth="2.5" />
            </g>
            <circle r="4" fill="#ffffff" />
            <text y="-21" fontSize="9.5" fill="#93c5fd" textAnchor="middle" fontWeight="700">
              A
            </text>
          </g>

          {/* Beyblade B */}
          <g transform={`translate(${posB.cx}, ${posB.cy})`}>
            <circle
              r="16"
              fill="#c2410c"
              opacity={Math.max(0.25, frameB.spin / 100)}
              stroke="#fdba74"
              strokeWidth="2"
            />
            <g transform={`rotate(${-spinAngle * 0.92})`}>
              <line x1="-11" y1="0" x2="11" y2="0" stroke="#fff7ed" strokeWidth="2.5" />
              <line x1="0" y1="-11" x2="0" y2="11" stroke="#fdba74" strokeWidth="2.5" />
            </g>
            <circle r="4" fill="#ffffff" />
            <text y="-21" fontSize="9.5" fill="#fdba74" textAnchor="middle" fontWeight="700">
              B
            </text>
          </g>
        </svg>
      </div>

      {/* Live Telemetry & Playback Controls */}
      <div className="grid grid-cols-2 gap-3 text-xs">
        <div className="p-3 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 space-y-1">
          <p className="font-semibold text-blue-900 dark:text-blue-200 truncate">A · {comboA}</p>
          <p className="font-mono tabular-nums text-blue-800 dark:text-blue-300">
            Giro {Math.round(frameA.spin)}% · Vel. {Math.round(frameA.speed)} · Estab. {Math.round(frameA.stability)}%
          </p>
          <p className="text-slate-500 dark:text-slate-400">
            {launcherSideA} · {launchAngleA}
          </p>
        </div>
        <div className="p-3 rounded-lg bg-orange-50/70 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900 space-y-1">
          <p className="font-semibold text-orange-900 dark:text-orange-200 truncate">B · {comboB}</p>
          <p className="font-mono tabular-nums text-orange-800 dark:text-orange-300">
            Giro {Math.round(frameB.spin)}% · Vel. {Math.round(frameB.speed)} · Estab. {Math.round(frameB.stability)}%
          </p>
          <p className="text-slate-500 dark:text-slate-400">
            {launcherSideB} · {launchAngleB}
          </p>
        </div>
      </div>

      {simulation && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (currentTime >= duration) setCurrentTime(0);
                setPlaying((p) => !p);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {playing ? 'Pausa' : 'Reproducir'}
            </button>
            <button
              type="button"
              aria-label="Reiniciar repetición"
              onClick={() => {
                setCurrentTime(0);
                setPlaying(true);
              }}
              className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <select
              value={speedMult}
              onChange={(e) => setSpeedMult(Number(e.target.value) as 0.5 | 1 | 2)}
              className="px-2 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value={0.5}>0.5x</option>
              <option value={1}>1x</option>
              <option value={2}>2x</option>
            </select>
          </div>
          <input
            type="range"
            min={0}
            max={duration}
            step={0.1}
            value={currentTime}
            onChange={(e) => {
              setPlaying(false);
              setCurrentTime(Number(e.target.value));
            }}
            className="flex-1"
            aria-label="Línea de tiempo de la batalla simulada"
          />
          <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
            {currentTime.toFixed(1)}s / {duration.toFixed(1)}s
          </span>
        </div>
      )}
    </div>
  );
}
