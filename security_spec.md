# BEYLAB X — Especificación de Seguridad (TDD)

## 1. Invariantes de Seguridad y Privacidad
1. **Separación Estricta Público/Privado**: Ningún documento de `publicProfiles` contiene correo electrónico, edad, fecha de nacimiento, historial de entrenamiento ni combos privados.
2. **Propiedad Exclusiva de Subcolecciones Privadas**: `/users/{uid}/private/*`, `privateCombos`, `trainingLogs`, `parts`, `aiMemory` y `stadiums` solo pueden leerse y modificarse por `request.auth.uid == uid` con `email_verified == true`.
3. **Cero Mensajería Privada**: No existen colecciones, rutas ni endpoints de mensajes directos o chats 1-a-1.
4. **Conocimiento Colectivo Desidentificado**: `collectiveKnowledge` jamás almacena `uid`, `email`, `username` ni referencias a registros individuales.
5. **Moderación y Auditoría**: Los elementos en `moderationAuditLogs`, `bans` y `admins` solo pueden ser creados/modificados por administradores verificados (`email_verified == true` + correo autorizado o documento en `admins/{uid}`).
6. **Imágenes y Publicaciones No Aprobadas Ocultas**: Solo los documentos con `moderationStatus == 'approved'` son visibles públicamente en `forumPosts`, `replies` y `publicMedia`.
7. **Campos Inmutables e Integridad Temporal**: `ownerId`/`authorId`/`uid` y `createdAt` son inmutables tras su creación, y los timestamps se validan con `request.time`.

## 2. Payloads Adversarios ("Dirty Dozen")
1. **Identity Spoofing en Perfil Público**: Usuario A intenta crear `/publicProfiles/userB` con `uid: 'userB'`. -> `PERMISSION_DENIED`.
2. **Lectura Privada Cruzada**: Usuario A intenta leer `/users/userB/trainingLogs/log1` o `/users/userB/private/settings`. -> `PERMISSION_DENIED`.
3. **Shadow Field Injection (Escalación de Rol)**: Usuario A incluye `isAdmin: true` o `role: 'admin'` en `/users/userA/private/settings`. -> `PERMISSION_DENIED`.
4. **Email Spoofing sin Verificación**: Usuario con `email: 'danieljosemartinezmarrero@gmail.com'` y `email_verified: false` intenta leer `moderationAuditLogs`. -> `PERMISSION_DENIED`.
5. **Auto-Aprobación de Imagen Rechazada**: Usuario A intenta cambiar `moderationStatus` de `'rejected'` a `'approved'` en `/publicMedia/m1` o `/forumPosts/p1`. -> `PERMISSION_DENIED`.
6. **Modificación de Logs de Auditoría**: Usuario normal intenta escribir en `/moderationAuditLogs/log1`. -> `PERMISSION_DENIED`.
7. **Poisoning de IDs**: Usuario envía un ID de 200 caracteres con símbolos no válidos a `/forumPosts/{id}`. -> `PERMISSION_DENIED`.
8. **List Scraping Privado**: Usuario A intenta ejecutar `list` sobre `/reports` sin ser administrador ni filtrar por `reporterId == uid`. -> `PERMISSION_DENIED`.
9. **Alteración de Campos Inmutables**: Autor de un post intenta cambiar `authorId` o `createdAt` durante `update`. -> `PERMISSION_DENIED`.
10. **Auto-Desbloqueo de Baneo**: Usuario baneado intenta borrar `/bans/{uid}` o publicar en `/forumPosts`. -> `PERMISSION_DENIED`.
11. **Inyección de PII en Conocimiento Colectivo**: Usuario intenta escribir un campo `ownerId` o `username` dentro de `/collectiveKnowledge/c1`. -> `PERMISSION_DENIED`.
12. **Respuesta Huérfana**: Usuario intenta crear una respuesta en `/forumPosts/inexistente/replies/r1`. -> `PERMISSION_DENIED`.
