import { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  increment,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Flag,
  ImagePlus,
  Loader2,
  MessageSquare,
  Search,
  Send,
  Shield,
  ThumbsUp,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  CATEGORY_LABELS,
  CONTENT_TYPE_LABELS,
  MODERATION_STATUS_LABELS,
} from '../lib/constants';
import {
  db,
  formatFirestoreDate,
  generateSafeId,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { compressImageForModeration } from '../lib/imageUtils';
import type {
  ContentType,
  ForumCategory,
  ForumPost,
  ForumReply,
  GenerationFilter,
  PublicProfile,
} from '../types/beylab';

interface CommunityForumViewProps {
  uid: string;
  profile: PublicProfile | null;
  isAdmin: boolean;
  posts: ForumPost[];
  onPostsChange: () => Promise<void>;
  onNavigateProfile: () => void;
}

const REPORT_REASONS = [
  { value: 'acoso', label: 'Acoso, insultos o amenazas' },
  { value: 'datos_personales', label: 'Datos personales o sensibles expuestos' },
  { value: 'contacto_privado', label: 'Intento de contacto privado fuera del foro' },
  { value: 'contenido_inapropiado', label: 'Contenido inapropiado o inseguro para menores' },
  { value: 'spam_estafa', label: 'Spam o estafa' },
  { value: 'fuera_de_tema', label: 'Ajeno a Beyblade' },
  { value: 'apelacion', label: 'Solicitar revisión de moderación' },
] as const;

export function CommunityForumView({
  uid,
  profile,
  isAdmin,
  posts,
  onPostsChange,
  onNavigateProfile,
}: CommunityForumViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<ForumCategory | 'todas'>('todas');
  const [generationFilter, setGenerationFilter] = useState<GenerationFilter | 'todas'>('todas');
  const [typeFilter, setTypeFilter] = useState<ContentType | 'todos'>('todos');

  // Composer state
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<ForumCategory>('combos');
  const [generation, setGeneration] = useState<GenerationFilter>('X');
  const [contentType, setContentType] = useState<ContentType>('configuracion');
  const [comboSignature, setComboSignature] = useState('');
  const [selectedImage, setSelectedImage] = useState<{
    dataUrl: string;
    base64: string;
    mimeType: 'image/jpeg';
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [composerFeedback, setComposerFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [showComposer, setShowComposer] = useState(false);

  // Thread expansion & replies
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [repliesByPost, setRepliesByPost] = useState<Record<string, ForumReply[]>>({});
  const [mediaCache, setMediaCache] = useState<Record<string, string>>({});
  const [replyText, setReplyText] = useState('');
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [replyFeedback, setReplyFeedback] = useState<string | null>(null);

  // Report modal state
  const [reportTarget, setReportTarget] = useState<{
    type: 'post' | 'reply' | 'moderation_decision';
    id: string;
    label: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState<typeof REPORT_REASONS[number]['value']>('acoso');
  const [reportDetails, setReportDetails] = useState('');
  const [reportStatus, setReportStatus] = useState<string | null>(null);

  const visiblePosts = posts.filter((post) => {
    const canSee =
      post.moderationStatus === 'approved' || post.authorId === uid || isAdmin;
    if (!canSee) return false;
    if (categoryFilter !== 'todas' && post.category !== categoryFilter) return false;
    if (generationFilter !== 'todas' && post.generation !== generationFilter) return false;
    if (typeFilter !== 'todos' && post.contentType !== typeFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        post.title.toLowerCase().includes(q) ||
        post.content.toLowerCase().includes(q) ||
        (post.comboSignature || '').toLowerCase().includes(q) ||
        post.authorUsername.toLowerCase().includes(q)
      );
    }
    return true;
  });

  // Load approved media images for visible posts (bounded, cached in memory)
  useEffect(() => {
    const needed = visiblePosts
      .filter((p) => p.mediaId && !mediaCache[p.mediaId])
      .slice(0, 12);
    if (needed.length === 0) return;

    let cancelled = false;
    (async () => {
      const next: Record<string, string> = {};
      for (const p of needed) {
        if (!p.mediaId) continue;
        try {
          const snap = await getDoc(doc(db, 'publicMedia', p.mediaId));
          if (snap.exists()) {
            const data = snap.data() as { dataUrl?: string; moderationStatus?: string; ownerId?: string };
            if (data.dataUrl && (data.moderationStatus === 'approved' || data.ownerId === uid || isAdmin)) {
              next[p.mediaId] = data.dataUrl;
            }
          }
        } catch {
          // Skip unreadable unapproved media
        }
      }
      if (!cancelled && Object.keys(next).length > 0) {
        setMediaCache((prev) => ({ ...prev, ...next }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visiblePosts, mediaCache, uid, isAdmin]);

  async function loadReplies(postId: string) {
    const path = `forumPosts/${postId}/replies`;
    try {
      const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(40));
      const snap = await getDocs(q);
      const list: ForumReply[] = [];
      snap.forEach((d) => {
        list.push({ id: d.id, ...(d.data() as Omit<ForumReply, 'id'>) });
      });
      setRepliesByPost((prev) => ({ ...prev, [postId]: list }));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }

  async function handleSelectImage(file: File | null) {
    if (!file) return;
    setComposerFeedback(null);
    try {
      const compressed = await compressImageForModeration(file, 720, 0.78);
      setSelectedImage({
        dataUrl: compressed.dataUrl,
        base64: compressed.base64,
        mimeType: compressed.mimeType,
      });
    } catch (err) {
      setComposerFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'No se pudo cargar la imagen.',
      });
    }
  }

  async function handlePublishPost(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) {
      onNavigateProfile();
      return;
    }
    if (profile.isBanned) {
      setComposerFeedback({
        type: 'error',
        text: 'Tu cuenta está suspendida temporalmente y no puede publicar en el foro.',
      });
      return;
    }
    if (title.trim().length < 4 || content.trim().length < 8) {
      setComposerFeedback({
        type: 'error',
        text: 'El título (mín. 4 caracteres) y el mensaje (mín. 8 caracteres) son obligatorios.',
      });
      return;
    }

    setSubmitting(true);
    setComposerFeedback(null);
    try {
      // 1. Moderate text with deterministic PII guard + Gemini AI
      const textMod = await api.moderateText({
        title: title.trim(),
        content: content.trim(),
        category,
        kind: 'post',
      });

      if (textMod.status === 'rejected') {
        const qId = generateSafeId('mq');
        await setDoc(doc(db, 'moderationQueue', qId), {
          ownerId: uid,
          ownerUsername: profile.username,
          itemType: 'forum_post',
          status: 'rejected',
          aiReason: textMod.generalReason.slice(0, 320),
          aiFlags: textMod.flags.join(', ').slice(0, 300),
          previewText: `${title.trim()} — ${content.trim()}`.slice(0, 400),
          appealRequested: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setComposerFeedback({
          type: 'error',
          text: `Publicación bloqueada: ${textMod.generalReason} Puedes revisar y corregir tu texto o solicitar apelación desde Mi Perfil.`,
        });
        return;
      }

      // 2. If image attached, moderate image with Gemini AI before publishing
      let mediaId: string | undefined;
      let finalStatus: 'approved' | 'pending' | 'needs_review' =
        textMod.status === 'approved' ? 'approved' : textMod.status;
      let finalReason = textMod.generalReason;

      if (selectedImage) {
        const imgMod = await api.moderateImage(
          selectedImage.base64,
          selectedImage.mimeType,
          'forum'
        );

        if (imgMod.status === 'rejected') {
          const qId = generateSafeId('mq');
          await setDoc(doc(db, 'moderationQueue', qId), {
            ownerId: uid,
            ownerUsername: profile.username,
            itemType: 'forum_image',
            status: 'rejected',
            aiReason: imgMod.generalReason.slice(0, 320),
            aiFlags: imgMod.flags.join(', ').slice(0, 300),
            previewText: `Imagen en: ${title.trim()}`.slice(0, 400),
            appealRequested: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setComposerFeedback({
            type: 'error',
            text: `Imagen rechazada por moderación: ${imgMod.generalReason} Selecciona otra imagen para publicar.`,
          });
          return;
        }

        mediaId = generateSafeId('media');
        await setDoc(doc(db, 'publicMedia', mediaId), {
          ownerId: uid,
          purpose: 'forum',
          moderationStatus: imgMod.status,
          mimeType: selectedImage.mimeType,
          dataUrl: selectedImage.dataUrl,
          createdAt: serverTimestamp(),
        });

        if (imgMod.status !== 'approved') {
          finalStatus = imgMod.status;
          finalReason = imgMod.generalReason;
        }
      }

      const postId = generateSafeId('post');
      const postPayload: Record<string, unknown> = {
        authorId: uid,
        authorUsername: profile.username,
        authorLevel: profile.experienceLevel,
        title: title.trim(),
        content: content.trim(),
        category,
        generation,
        contentType,
        moderationStatus: finalStatus,
        moderationReason: finalReason.slice(0, 240),
        replyCount: 0,
        helpfulCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (comboSignature.trim()) postPayload.comboSignature = comboSignature.trim().slice(0, 160);
      if (mediaId) postPayload.mediaId = mediaId;

      await setDoc(doc(db, 'forumPosts', postId), postPayload);

      if (finalStatus !== 'approved') {
        const qId = generateSafeId('mq');
        await setDoc(doc(db, 'moderationQueue', qId), {
          ownerId: uid,
          ownerUsername: profile.username,
          itemType: 'forum_post',
          targetId: postId,
          status: finalStatus,
          aiReason: finalReason.slice(0, 320),
          aiFlags: textMod.flags.join(', ').slice(0, 300),
          previewText: title.trim().slice(0, 400),
          appealRequested: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setComposerFeedback({
          type: 'warning',
          text: `Tu publicación está en estado "${MODERATION_STATUS_LABELS[finalStatus]}": ${finalReason}`,
        });
      } else {
        setComposerFeedback({
          type: 'success',
          text: 'Publicación aprobada y visible en la comunidad pública.',
        });
      }

      setTitle('');
      setContent('');
      setComboSignature('');
      setSelectedImage(null);
      setShowComposer(false);
      await onPostsChange();
    } catch (error) {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.CREATE, 'forumPosts');
      }
      setComposerFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Error al publicar.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendReply(post: ForumPost) {
    if (!profile) {
      onNavigateProfile();
      return;
    }
    if (replyText.trim().length < 2) return;
    setReplySubmitting(true);
    setReplyFeedback(null);
    try {
      const mod = await api.moderateText({
        content: replyText.trim(),
        category: post.category,
        kind: 'reply',
      });
      if (mod.status === 'rejected') {
        setReplyFeedback(`Respuesta bloqueada: ${mod.generalReason}`);
        return;
      }

      const replyId = generateSafeId('rep');
      await setDoc(doc(db, `forumPosts/${post.id}/replies`, replyId), {
        postId: post.id,
        authorId: uid,
        authorUsername: profile.username,
        content: replyText.trim().slice(0, 1500),
        moderationStatus: mod.status,
        moderationReason: mod.generalReason.slice(0, 240),
        createdAt: serverTimestamp(),
      });

      if (mod.status === 'approved') {
        await updateDoc(doc(db, 'forumPosts', post.id), {
          replyCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        setReplyFeedback('Respuesta publicada.');
      } else {
        await setDoc(doc(db, 'moderationQueue', generateSafeId('mq')), {
          ownerId: uid,
          ownerUsername: profile.username,
          itemType: 'forum_reply',
          targetId: replyId,
          parentPostId: post.id,
          status: mod.status,
          aiReason: mod.generalReason.slice(0, 320),
          aiFlags: mod.flags.join(', ').slice(0, 300),
          previewText: replyText.trim().slice(0, 400),
          appealRequested: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setReplyFeedback(`Respuesta enviada a revisión (${MODERATION_STATUS_LABELS[mod.status]}).`);
      }

      setReplyText('');
      await loadReplies(post.id);
      await onPostsChange();
    } catch (error) {
      setReplyFeedback(
        error instanceof Error ? error.message : 'No se pudo enviar la respuesta.'
      );
    } finally {
      setReplySubmitting(false);
    }
  }

  async function handleHelpful(post: ForumPost) {
    try {
      await updateDoc(doc(db, 'forumPosts', post.id), {
        helpfulCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      await onPostsChange();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `forumPosts/${post.id}`);
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!reportTarget) return;
    try {
      await addDoc(collection(db, 'reports'), {
        reporterId: uid,
        targetType: reportTarget.type,
        targetId: reportTarget.id,
        reason: reportReason,
        details: reportDetails.trim().slice(0, 500),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReportStatus('Reporte enviado al equipo de moderación. Gracias por cuidar la comunidad.');
      setReportDetails('');
      setTimeout(() => {
        setReportTarget(null);
        setReportStatus(null);
      }, 1500);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'reports');
    }
  }

  return (
    <div className="space-y-6">
      {/* Header + Strict Public-Only Policy */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Comunidad pública global
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 flex items-center gap-2">
            <Shield className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
            <span>
              Espacio 100% público sobre Beyblade. La mensajería privada entre jugadores no existe en BEYLAB X para proteger a menores y adultos.
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowComposer((v) => !v)}
          className="px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap shrink-0"
        >
          {showComposer ? 'Cerrar editor' : 'Nueva publicación pública'}
        </button>
      </div>

      {/* Composer */}
      {showComposer && (
        <form
          onSubmit={handlePublishPost}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Compartir con la comunidad
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Moderación automática IA previa a publicación
            </span>
          </div>

          {!profile && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
              <span>Primero debes crear tu nombre de usuario en Mi Perfil para publicar.</span>
              <button
                type="button"
                onClick={onNavigateProfile}
                className="underline font-medium whitespace-nowrap"
              >
                Ir a Mi Perfil
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
              Categoría temática
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ForumCategory)}
                className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
              Generación
              <select
                value={generation}
                onChange={(e) => setGeneration(e.target.value as GenerationFilter)}
                className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="X">Beyblade X</option>
                <option value="Burst">Burst</option>
                <option value="Metal">Metal Fight</option>
                <option value="Plastic">Plastic Gen</option>
                <option value="Mixta">Mixta / Comparativa</option>
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
              Tipo de contenido
              <select
                value={contentType}
                onChange={(e) => setContentType(e.target.value as ContentType)}
                className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {Object.entries(CONTENT_TYPE_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
              Título
              <input
                type="text"
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Comparativa de Phoenix Wing 3-60 Rush vs Ball"
                className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
              Combo relacionado (opcional)
              <input
                type="text"
                maxLength={160}
                value={comboSignature}
                onChange={(e) => setComboSignature(e.target.value)}
                placeholder="Ej. Wizard Rod 9-60 Ball"
                className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            Contenido público (no incluyas teléfonos, correos, direcciones, contraseñas ni contacto privado)
            <textarea
              rows={4}
              maxLength={2400}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Comparte tus resultados de pruebas, preguntas técnicas o estrategias de lanzamiento..."
              className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </label>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                <ImagePlus className="w-4 h-4" />
                Adjuntar foto de Beyblade
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => handleSelectImage(e.target.files?.[0] || null)}
                />
              </label>
              {selectedImage && (
                <div className="flex items-center gap-2">
                  <img
                    src={selectedImage.dataUrl}
                    alt="Vista previa antes de moderación"
                    className="w-10 h-10 rounded object-cover border border-slate-300 dark:border-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedImage(null)}
                    className="text-xs text-red-600 dark:text-red-400 hover:underline"
                  >
                    Quitar
                  </button>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || !profile}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white transition-colors"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Moderar y publicar
            </button>
          </div>

          {composerFeedback && (
            <p
              className={`text-sm p-3 rounded-lg border ${
                composerFeedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : composerFeedback.type === 'warning'
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                    : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
              }`}
            >
              {composerFeedback.text}
            </p>
          )}
        </form>
      )}

      {/* Search & Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-5 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar combos, temas o jugadores..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="md:col-span-3">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as ForumCategory | 'todas')}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          >
            <option value="todas">Todas las categorías</option>
            {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2">
          <select
            value={generationFilter}
            onChange={(e) => setGenerationFilter(e.target.value as GenerationFilter | 'todas')}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          >
            <option value="todas">Todas las gen.</option>
            <option value="X">Gen X</option>
            <option value="Burst">Burst</option>
            <option value="Metal">Metal</option>
            <option value="Plastic">Plastic</option>
            <option value="Mixta">Mixta</option>
          </select>
        </div>
        <div className="md:col-span-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as ContentType | 'todos')}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          >
            <option value="todos">Todo tipo</option>
            {Object.entries(CONTENT_TYPE_LABELS).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Posts Feed */}
      {visiblePosts.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center space-y-3">
          <MessageSquare className="w-7 h-7 mx-auto text-slate-400" />
          <p className="text-base font-medium text-slate-900 dark:text-slate-100">
            Sin publicaciones que coincidan
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Ajusta los filtros o abre el primer tema técnico sobre Beyblade.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visiblePosts.map((post) => {
            const isExpanded = expandedPostId === post.id;
            const postReplies = repliesByPost[post.id] || [];
            return (
              <article
                key={post.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {CATEGORY_LABELS[post.category]} · Gen {post.generation} · {CONTENT_TYPE_LABELS[post.contentType]} · {formatFirestoreDate(post.createdAt)}
                    </p>
                    <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {post.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Publicado por <strong className="font-medium text-slate-700 dark:text-slate-200">{post.authorUsername}</strong>
                      {post.comboSignature ? ` · Combo: ${post.comboSignature}` : ''}
                    </p>
                  </div>
                  {post.moderationStatus !== 'approved' && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300 whitespace-nowrap shrink-0">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {MODERATION_STATUS_LABELS[post.moderationStatus]}
                    </span>
                  )}
                </div>

                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                  {post.content}
                </p>

                {post.mediaId && mediaCache[post.mediaId] && (
                  <div className="max-w-md rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800">
                    <img
                      src={mediaCache[post.mediaId]}
                      alt={`Fotografía aprobada en ${post.title}`}
                      className="w-full max-h-80 object-cover"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => handleHelpful(post)}
                      disabled={post.moderationStatus !== 'approved'}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 disabled:opacity-50"
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                      <span className="tabular-nums">Útil ({post.helpfulCount})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextId = isExpanded ? null : post.id;
                        setExpandedPostId(nextId);
                        if (nextId) loadReplies(post.id);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span className="tabular-nums">Respuestas públicas ({post.replyCount})</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setReportTarget({ type: 'post', id: post.id, label: post.title })
                    }
                    className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    Reportar
                  </button>
                </div>

                {/* Expanded Public Replies */}
                {isExpanded && (
                  <div className="pt-4 space-y-4 border-t border-slate-100 dark:border-slate-800">
                    {postReplies.filter((r) => r.moderationStatus === 'approved' || r.authorId === uid || isAdmin).length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Sin respuestas todavía. Participa públicamente abajo.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {postReplies
                          .filter((r) => r.moderationStatus === 'approved' || r.authorId === uid || isAdmin)
                          .map((reply) => (
                            <div
                              key={reply.id}
                              className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  <strong className="font-medium text-slate-800 dark:text-slate-200">
                                    {reply.authorUsername}
                                  </strong>{' '}
                                  · {formatFirestoreDate(reply.createdAt)}
                                  {reply.moderationStatus !== 'approved'
                                    ? ` · ${MODERATION_STATUS_LABELS[reply.moderationStatus]}`
                                    : ''}
                                </p>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReportTarget({
                                      type: 'reply',
                                      id: reply.id,
                                      label: `Respuesta de ${reply.authorUsername}`,
                                    })
                                  }
                                  className="text-xs text-slate-400 hover:text-red-600"
                                >
                                  Reportar
                                </button>
                              </div>
                              <p className="text-sm text-slate-700 dark:text-slate-300">
                                {reply.content}
                              </p>
                            </div>
                          ))}
                      </div>
                    )}

                    {post.moderationStatus === 'approved' && (
                      <div className="space-y-2">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            maxLength={1500}
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder="Escribe una respuesta pública moderada por IA..."
                            className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            disabled={replySubmitting || !profile}
                            onClick={() => handleSendReply(post)}
                            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white whitespace-nowrap"
                          >
                            {replySubmitting ? 'Moderando...' : 'Responder'}
                          </button>
                        </div>
                        {replyFeedback && (
                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            {replyFeedback}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReport}
            className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Reportar contenido
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Elemento: {reportTarget.label}
            </p>
            <label className="block space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
              Motivo
              <select
                value={reportReason}
                onChange={(e) =>
                  setReportReason(e.target.value as typeof REPORT_REASONS[number]['value'])
                }
                className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
              Detalles adicionales (opcional)
              <textarea
                rows={3}
                maxLength={500}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </label>
            {reportStatus && (
              <p className="text-xs text-emerald-700 dark:text-emerald-300">{reportStatus}</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white"
              >
                Enviar reporte
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
