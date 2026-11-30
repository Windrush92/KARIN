<?php
declare(strict_types=1);
require __DIR__ . '/db.php';

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_CREATION_ATTACHMENTS = 5;
const MAX_UPDATE_ATTACHMENTS = 5;
const ALLOWED_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const ALLOWED_UPDATE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'];

$user = currentUser();
$role = $user['role'];
$pdo = db();
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $id = (int)($_GET['id'] ?? 0);
    if ($id <= 0) fail(400, 'Identificador de adjunto inválido.');
    $stmt = $pdo->prepare(
        'SELECT a.id, a.ticket_id, a.visibilidad, a.estado_carga, a.nombre_archivo, a.mime_type, a.contenido,
                t.envio_pendiente, t.estado, t.responsable, t.responsables_json, t.areas_derivacion_json, t.involucra_aws_backups
         FROM ticketera_adjuntos a
         INNER JOIN tickets t ON t.id = a.ticket_id
         WHERE a.id = ? LIMIT 1'
    );
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) fail(404, 'Adjunto no encontrado.');

    if ($role !== 'admin') {
        if ($row['envio_pendiente'] || ($row['estado_carga'] ?? 'confirmado') !== 'confirmado' || ($row['visibilidad'] ?? 'public') !== 'public') {
            fail(403, 'Tu perfil no tiene acceso a este adjunto.');
        }
        if ($role === 'sistemas_uca' && !isSystemsTicketRow($row)) {
            fail(403, 'Tu perfil no tiene acceso a este adjunto.');
        }
    }

    $download = ($_GET['download'] ?? '') === '1' || $row['mime_type'] === 'application/pdf';
    $disposition = $download ? 'attachment' : 'inline';
    $safeDownloadName = preg_replace('/[^a-zA-Z0-9._-]/', '_', (string)$row['nombre_archivo']);

    header_remove('Content-Type');
    header('Content-Type: ' . $row['mime_type']);
    header('Content-Length: ' . strlen((string)$row['contenido']));
    header("Content-Disposition: $disposition; filename=\"$safeDownloadName\"");
    header('Cache-Control: private, no-store');
    header('X-Content-Type-Options: nosniff');
    header("Content-Security-Policy: default-src 'none'; sandbox");
    echo $row['contenido'];
    exit;
}

verifyWrite();

if ($method === 'POST') {
    if (!in_array($role, ['admin', 'el_derecho'], true)) {
        fail(403, 'Tu perfil no puede adjuntar archivos.');
    }
    $ticketId = trim((string)($_POST['ticketId'] ?? ''));
    if ($ticketId === '' || strlen($ticketId) > 20) fail(422, 'Ticket inválido.');

    $mode = trim((string)($_POST['mode'] ?? 'creation'));
    if (!in_array($mode, ['creation', 'staged'], true)) fail(422, 'Modo de carga inválido.');
    if ($mode === 'staged' && $role !== 'admin') {
        fail(403, 'Solo el equipo de Karín puede adjuntar archivos en actualizaciones o cierres.');
    }

    $pdo->beginTransaction();
    $tStmt = $pdo->prepare('SELECT id, estado, solicitante_id, adjuntos_esperados, envio_pendiente FROM tickets WHERE id = ? FOR UPDATE');
    $tStmt->execute([$ticketId]);
    $ticket = $tStmt->fetch();
    if (!$ticket) fail(404, 'El ticket no existe.');

    if ($mode === 'creation') {
        if (!(int)$ticket['envio_pendiente'] || (int)$ticket['solicitante_id'] !== (int)$user['id']) {
            fail(403, 'No es posible modificar este envío.');
        }
        $operationKey = null;
        $visibility = 'public';
        $estadoCarga = 'pendiente';
        $allowedMimes = ALLOWED_IMAGE_MIMES;
    } else {
        if (!in_array($ticket['estado'], ['En ejecución', 'En espera'], true)) {
            fail(409, 'Solo se pueden adjuntar archivos mientras el ticket está en ejecución o en espera.');
        }
        $operationKey = trim((string)($_POST['operationKey'] ?? ''));
        if (!preg_match('/^[a-f0-9-]{32,64}$/D', $operationKey)) {
            fail(422, 'Identificador de operación inválido.');
        }
        $visibility = trim((string)($_POST['visibility'] ?? 'internal'));
        if (!in_array($visibility, ['public', 'internal'], true)) fail(422, 'Visibilidad inválida.');
        $estadoCarga = 'pendiente';
        $allowedMimes = ALLOWED_UPDATE_MIMES;
    }

    if (empty($_FILES['images'])) fail(422, 'No se recibieron archivos.');
    $files = $_FILES['images'];
    $names = is_array($files['name']) ? $files['name'] : [$files['name']];
    $tmps = is_array($files['tmp_name']) ? $files['tmp_name'] : [$files['tmp_name']];
    $errs = is_array($files['error']) ? $files['error'] : [$files['error']];
    $sizes = is_array($files['size']) ? $files['size'] : [$files['size']];

    if ($mode === 'creation') {
        $countStmt = $pdo->prepare('SELECT COUNT(*) FROM ticketera_adjuntos WHERE ticket_id = ? AND actualizacion_id IS NULL');
        $countStmt->execute([$ticketId]);
        $existingCount = (int)$countStmt->fetchColumn();
        $cap = min(MAX_CREATION_ATTACHMENTS, (int)$ticket['adjuntos_esperados']);
    } else {
        $countStmt = $pdo->prepare('SELECT COUNT(*) FROM ticketera_adjuntos WHERE ticket_id = ? AND operation_key = ?');
        $countStmt->execute([$ticketId, $operationKey]);
        if ((int)$countStmt->fetchColumn() + count($names) > MAX_UPDATE_ATTACHMENTS) {
            fail(422, 'Se permiten hasta ' . MAX_UPDATE_ATTACHMENTS . ' adjuntos por actualización.');
        }
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $saved = [];
    $ins = $pdo->prepare(
        'INSERT INTO ticketera_adjuntos (ticket_id, actualizacion_id, visibilidad, estado_carga, operation_key, nombre_archivo, mime_type, tamano_bytes, contenido, subido_por)
         VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)'
    );

    for ($i = 0; $i < count($names); $i++) {
        if ((int)$errs[$i] !== UPLOAD_ERR_OK) fail(422, 'Error al recibir uno de los archivos.');
        $size = (int)$sizes[$i];
        if ($size <= 0 || $size > MAX_ATTACHMENT_BYTES) {
            fail(422, 'Cada archivo debe pesar hasta 5 MB.');
        }
        $bytes = file_get_contents($tmps[$i]);
        if ($bytes === false || strlen($bytes) > MAX_ATTACHMENT_BYTES) {
            fail(422, 'No se pudo leer el archivo cargado.');
        }
        $mime = (string)$finfo->buffer($bytes);
        if (!in_array($mime, $allowedMimes, true)) {
            fail(422, $mode === 'creation'
                ? 'Solo se permiten imágenes PNG, JPG, WebP o GIF válidas.'
                : 'Solo se permiten imágenes PNG, JPG, WebP, GIF o PDF válidos.');
        }
        if ($mime === 'application/pdf') {
            if (strncmp($bytes, '%PDF-', 5) !== 0) fail(422, 'El archivo PDF no es válido.');
        } elseif (@getimagesizefromstring($bytes) === false) {
            fail(422, 'La imagen adjunta no es válida.');
        }

        $safeName = preg_replace('/[^\w.\- ]+/u', '_', basename((string)$names[$i]));
        $safeName = trim(substr($safeName ?: ($mime === 'application/pdf' ? 'comprobante.pdf' : 'captura.png'), 0, 160));
        $attId = null;
        if ($mode === 'creation') {
            // Los clientes anteriores no enviaban un identificador por archivo.
            $slot = (string)($_POST['fileKey'] ?? '');
            $operationKey = $slot === ''
                ? hash('sha256', $safeName . "\0" . $bytes)
                : hash('sha256', $slot . '/' . $i);
            $dup = $pdo->prepare('SELECT id, nombre_archivo, SHA2(contenido,256) AS digest FROM ticketera_adjuntos WHERE ticket_id = ? AND actualizacion_id IS NULL AND operation_key = ?');
            $dup->execute([$ticketId, $operationKey]);
            $previous = $dup->fetch();
            // Vincular una imagen recibida por la versión anterior durante un envío pendiente.
            if (!$previous) {
                $oldFile = $pdo->prepare('SELECT id FROM ticketera_adjuntos WHERE ticket_id = ? AND actualizacion_id IS NULL AND operation_key IS NULL AND nombre_archivo = ? AND SHA2(contenido,256) = ? ORDER BY id LIMIT 1');
                $oldFile->execute([$ticketId, $safeName, hash('sha256', $bytes)]);
                if ($oldId = $oldFile->fetchColumn()) {
                    $pdo->prepare('UPDATE ticketera_adjuntos SET operation_key = ? WHERE id = ?')->execute([$operationKey, $oldId]);
                    $attId = (int)$oldId;
                }
            }
            if ($previous) {
                if ($previous['nombre_archivo'] !== $safeName || $previous['digest'] !== hash('sha256', $bytes)) {
                    fail(409, 'El archivo pendiente cambió durante el reintento.');
                }
                $attId = (int)$previous['id'];
            } elseif ($attId === null && ++$existingCount > $cap) {
                fail(422, 'Se alcanzó la cantidad de imágenes declarada para el envío.');
            }
        }
        if ($attId === null) {
            $ins->execute([$ticketId, $visibility, $estadoCarga, $operationKey, $safeName, $mime, strlen($bytes), $bytes, (int)$user['id']]);
            $attId = (int)$pdo->lastInsertId();
        }
        $saved[] = [
            'id' => $attId,
            'name' => $safeName,
            'mime' => $mime,
            'size' => strlen($bytes),
            'visibility' => $visibility,
            'url' => 'api/adjuntos.php?id=' . $attId,
            'downloadUrl' => 'api/adjuntos.php?id=' . $attId . '&download=1'
        ];
    }
    $pdo->commit();
    reply(201, ['success' => true, 'attachments' => $saved]);
}

if ($method === 'DELETE') {
    if ($role !== 'admin') fail(403, 'Solo administración puede descartar adjuntos pendientes.');
    $d = input();
    $id = (int)($d['id'] ?? 0);
    if ($id <= 0) fail(422, 'Adjunto inválido.');
    $stmt = $pdo->prepare('DELETE FROM ticketera_adjuntos WHERE id = ? AND estado_carga = ?');
    $stmt->execute([$id, 'pendiente']);
    reply(200, ['success' => true]);
}

fail(405, 'Método no permitido.');
