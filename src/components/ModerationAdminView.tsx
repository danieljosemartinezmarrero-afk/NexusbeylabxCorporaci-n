import { useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Ban, CheckCircle2, ShieldAlert, Trash2, XCircle } from 'lucide-react';
import { MODERATION_STATUS_LABELS } from '../lib/constants';
import {
  db,
  formatFirestoreDate,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type {
  ContentReport,
  ModerationAuditLog,
  ModerationQueueItem,
} from '../types/beylab';

interface ModerationAdminViewProps {
  adminUid: string;
  queue: ModerationQueueItem[];
  reports: ContentReport[];
  auditLogs: ModerationAuditLog[];
  onRefresh: () => Promise<void>;
}

export function ModerationAdminView({
  adminUid,
  queue,
  reports,
  auditLogs,
  onRefresh,
}: ModerationAdminViewProps) {
  const [banUid, setBanUid] = useState('');
  const [banReason, setBanReason] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function writeAudit(
    action: ModerationAuditLog['action'],
    targetType: string,
    targetId: string,
    note: string
  ) {
    await setDoc(doc(db, 'moderationAuditLogs', generateSafeId('audit')), {
      actorId: adminUid,
      action,
      targetType,
      targetId,
      note: note.slice(0, 320),
      createdAt: serverTimestamp(),
    });
  }

  async function handleQueueDecision(
    item: ModerationQueueItem,
    decision: 'approved' | 'rejected'
  ) {
    try {
      await updateDoc(doc(db, 'moderationQueue', item.id), {
        status: decision,
        reviewedBy: adminUid,
        aiReason:
          decision === 'approved'
            ? 'Aprobado tras revisión administrativa.'
            : 'Rechazado tras revisión administrativa.',
        updatedAt: serverTimestamp(),
      });

      if (item.targetId && item.itemType === 'forum_post') {
        await updateDoc(doc(db, 'forumPosts', item.targetId), {
          moderationStatus: decision,
          moderationReason:
            decision === 'approved'
              ? 'Aprobada por moderación humana.'
              : 'Rechazada por moderación humana.',
          updatedAt: serverTimestamp(),
        });
      }
      if (item.targetId && item.itemType === 'avatar') {
        await updateDoc(doc(db, 'publicMedia', item.targetId), {
          moderationStatus: decision,
        });
        await updateDoc(doc(db, 'publicProfiles', item.ownerId), {
          avatarStatus: decision,
          avatarMediaId: decision === 'approved' ? item.targetId : '',
          updatedAt: serverTimestamp(),
        });
      }
      if (item.targetId && item.parentPostId && item.itemType === 'forum_reply') {
        await updateDoc(
          doc(db, `forumPosts/${item.parentPostId}/replies`, item.targetId),
          {
            moderationStatus: decision,
            moderationReason:
              decision === 'approved'
                ? 'Aprobada por moderación humana.'
                : 'Rechazada por moderación humana.',
          }
        );
      }

      await writeAudit(
        decision === 'approved' ? 'approve_item' : 'reject_item',
        item.itemType,
        item.targetId || item.id,
        `Revisión de ${item.ownerUsername}`
      );
      setStatusMsg(`Elemento marcado como ${MODERATION_STATUS_LABELS[decision]}.`);
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `moderationQueue/${item.id}`);
    }
  }

  async function handleReportAction(
    report: ContentReport,
    nextStatus: 'resolved' | 'dismissed'
  ) {
    try {
      await updateDoc(doc(db, 'reports', report.id), {
        status: nextStatus,
        resolutionNote:
          nextStatus === 'resolved'
            ? 'Revisado y atendido por moderación.'
            : 'Sin infracción confirmada tras revisión.',
        updatedAt: serverTimestamp(),
      });
      await writeAudit(
        nextStatus === 'resolved' ? 'resolve_report' : 'dismiss_report',
        report.targetType,
        report.targetId,
        report.reason
      );
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `reports/${report.id}`);
    }
  }

  async function handleDeleteReportedPost(report: ContentReport) {
    if (report.targetType !== 'post') return;
    await deleteDoc(doc(db, 'forumPosts', report.targetId));
    await updateDoc(doc(db, 'reports', report.id), {
      status: 'resolved',
      resolutionNote: 'Publicación eliminada por moderación.',
      updatedAt: serverTimestamp(),
    });
    await writeAudit('delete_post', 'post', report.targetId, report.reason);
    await onRefresh();
  }

  async function handleBanUser(e: React.FormEvent) {
    e.preventDefault();
    const target = banUid.trim();
    if (!target || !/^[a-zA-Z0-9_-]+$/.test(target)) {
      setStatusMsg('Introduce un UID válido.');
      return;
    }
    await setDoc(doc(db, 'bans', target), {
      targetUid: target,
      reason: (banReason || 'Incumplimiento de normas comunitarias.').slice(0, 300),
      bannedBy: adminUid,
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'publicProfiles', target), {
      isBanned: true,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    await writeAudit('ban_user', 'user', target, banReason);
    setBanUid('');
    setBanReason('');
    setStatusMsg('Usuario suspendido y evento registrado en auditoría.');
    await onRefresh();
  }

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-1">
        <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
          <ShieldAlert className="w-5 h-5" />
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Consola de moderación y auditoría
          </h1>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Solo accesible para administradores verificados. Los registros de auditoría no son públicos.
        </p>
      </div>

      {statusMsg && (
        <p className="text-sm p-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200">
          {statusMsg}
        </p>
      )}

      {/* Pending Review & Appeals Queue */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Cola de revisión y apelaciones ({queue.length})
        </h2>
        {queue.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No hay elementos pendientes en la cola.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {queue.map((item) => (
              <div key={item.id} className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {item.itemType} · {item.ownerUsername} · Estado: {MODERATION_STATUS_LABELS[item.status]} · {formatFirestoreDate(item.updatedAt)}
                  </p>
                  {item.previewText && (
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {item.previewText}
                    </p>
                  )}
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Motivo IA: {item.aiReason}
                  </p>
                  {item.appealRequested && (
                    <p className="text-xs text-amber-700 dark:text-amber-300 font-medium">
                      Apelación: {item.appealReason}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleQueueDecision(item, 'approved')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Aprobar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQueueDecision(item, 'rejected')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Rechazar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Reports */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Reportes de la comunidad ({reports.length})
        </h2>
        {reports.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No hay reportes abiertos.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {reports.map((r) => (
              <div key={r.id} className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {r.targetType} · ID: {r.targetId} · Motivo: {r.reason} · Estado: {r.status}
                  </p>
                  {r.details && (
                    <p className="text-sm text-slate-700 dark:text-slate-300">{r.details}</p>
                  )}
                </div>
                {r.status === 'open' && (
                  <div className="flex flex-wrap gap-2 shrink-0">
                    {r.targetType === 'post' && (
                      <button
                        type="button"
                        onClick={() => handleDeleteReportedPost(r)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-red-600 text-white"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Eliminar post
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleReportAction(r, 'resolved')}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-500 text-emerald-700 dark:text-emerald-300"
                    >
                      Resolver
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReportAction(r, 'dismissed')}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                    >
                      Descartar
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Suspend User + Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleBanUser}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 self-start"
        >
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Suspender usuario infractor
          </h2>
          <input
            value={banUid}
            onChange={(e) => setBanUid(e.target.value)}
            placeholder="UID del usuario"
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
          />
          <textarea
            rows={2}
            value={banReason}
            onChange={(e) => setBanReason(e.target.value)}
            placeholder="Motivo de suspensión"
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white"
          >
            <Ban className="w-4 h-4" /> Bloquear acceso comunitario
          </button>
        </form>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Auditoría interna ({auditLogs.length})
          </h2>
          {auditLogs.length === 0 ? (
            <p className="text-sm text-slate-500">Sin acciones registradas aún.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto text-xs font-mono">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-2.5 space-y-0.5">
                  <p className="text-slate-900 dark:text-slate-100">
                    {log.action} · {log.targetType}/{log.targetId}
                  </p>
                  <p className="text-slate-500">
                    {log.note || 'Sin nota'} · {formatFirestoreDate(log.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
