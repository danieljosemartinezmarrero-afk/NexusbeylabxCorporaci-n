import { useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Loader2, Lock, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { EVIDENCE_STATUS_LABELS } from '../lib/constants';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { CollectiveKnowledge } from '../types/beylab';

interface CollectiveLearningViewProps {
  insights: CollectiveKnowledge[];
  onRefresh: () => Promise<void>;
}

export function CollectiveLearningView({
  insights,
  onRefresh,
}: CollectiveLearningViewProps) {
  const [synthesizingId, setSynthesizingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const chartData = insights.slice(0, 8).map((i) => ({
    combo: i.comboSignature.slice(0, 18),
    winRate: Math.round((i.winCount / Math.max(1, i.sampleCount)) * 100),
    muestras: i.sampleCount,
  }));

  async function handleSynthesize(item: CollectiveKnowledge) {
    setSynthesizingId(item.id);
    setErrorMsg(null);
    try {
      const synth = await api.synthesizeLearning({
        comboSignature: item.comboSignature,
        generation: item.generation,
        stadiumType: item.stadiumType,
        sampleCount: item.sampleCount,
        winCount: item.winCount,
        burstCount: item.burstCount,
        overCount: item.overCount,
        xtremeCount: item.xtremeCount,
        spinCount: item.spinCount,
        existingSummaries: item.aiSynthesis ? [item.aiSynthesis] : [],
      });

      const ref = doc(db, 'collectiveKnowledge', item.id);
      await updateDoc(ref, {
        evidenceStatus: synth.evidenceStatus,
        aiSynthesis: synth.synthesis.slice(0, 600),
        updatedAt: serverTimestamp(),
      });
      await onRefresh();
    } catch (error) {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.UPDATE, `collectiveKnowledge/${item.id}`);
      }
      setErrorMsg(error instanceof Error ? error.message : 'No se pudo sintetizar el patrón.');
    } finally {
      setSynthesizingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-2">
        <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
          <Lock className="w-4 h-4 shrink-0" />
          <span className="text-xs font-medium">
            Agregación desidentificada · Cero nombres, correos ni historiales individuales
          </span>
        </div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          Aprendizaje continuo de BEYLAB X
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-3xl">
          Esta base de conocimiento se actualiza únicamente con contribuciones agregadas y autorizadas. La IA evalúa el tamaño de muestra para distinguir observaciones aisladas (n &lt; 5), hipótesis (5–14), contradicciones y conclusiones respaldadas (n ≥ 15).
        </p>
      </div>

      {errorMsg && (
        <p className="text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg p-3">
          {errorMsg}
        </p>
      )}

      {insights.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Tasa de victoria agregada por configuración
          </h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                <XAxis dataKey="combo" tick={{ fontSize: 11 }} />
                <YAxis unit="%" domain={[0, 100]} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="winRate" name="Victoria %" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Patrones registrados ({insights.length})
        </h2>
        {insights.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
            Aún no hay suficientes estadísticas colectivas. Registra un combate en Entrenamiento con la opción de contribución anónima activada.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {insights.map((item) => {
              const rate = Math.round((item.winCount / Math.max(1, item.sampleCount)) * 100);
              return (
                <div key={item.id} className="py-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        {item.comboSignature}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        Gen {item.generation} · {item.stadiumType} · Muestras: {item.sampleCount} · Victoria: {rate}% ·{' '}
                        {EVIDENCE_STATUS_LABELS[item.evidenceStatus]}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={synthesizingId === item.id}
                      onClick={() => handleSynthesize(item)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {synthesizingId === item.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      Evaluar evidencia con IA
                    </button>
                  </div>
                  <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Xtreme: {item.xtremeCount} · Over: {item.overCount} · Burst: {item.burstCount} · Spin: {item.spinCount}
                  </p>
                  {item.aiSynthesis && (
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {item.aiSynthesis}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
