<?php
declare(strict_types=1);
require __DIR__ . '/db.php';

const ALLOWED_CATEGORIES = [
    'gestion_soporte', 'diseno_navegacion', 'busquedas', 'pagos_accesos', 'informes_actividad'
];

const LEGACY_CATEGORY_MAP = [
    'ux_ui_menor' => 'diseno_navegacion',
    'buscador_documental' => 'busquedas',
    'integraciones_operativas' => 'pagos_accesos',
    'monitoreo_rendimiento' => 'informes_actividad',
    'tecnico_seguridad' => 'gestion_soporte',
    'infra_aws_uca' => 'gestion_soporte'
];

const ALLOWED_PRIORITIES = ['critica', 'alta', 'normal', 'baja'];

const BASE_CATALOG_AREAS = ['Karín', 'Sistemas UCA', 'Biblioteca'];

function resolveCategory(string $cat): string {
    $mapped = LEGACY_CATEGORY_MAP[$cat] ?? $cat;
    return in_array($mapped, ALLOWED_CATEGORIES, true) ? $mapped : 'gestion_soporte';
}

function formatAreaListSpanish(array $areas): string {
    $clean = array_values(array_filter(array_map('cleanAreaName', $areas), fn($x) => $x !== ''));
    $n = count($clean);
    if ($n === 0) return 'Pendiente de asignación';
    if ($n === 1) return $clean[0];
    if ($n === 2) return $clean[0] . ' y ' . $clean[1];
    $last = array_pop($clean);
    return implode(', ', $clean) . ' y ' . $last;
}

function loadAreaCatalog(PDO $pdo): array {
    $areas = BASE_CATALOG_AREAS;
    $seen = [];
    foreach ($areas as $a) $seen[normalizeAreaKey($a)] = $a;
    try {
        $rows = $pdo->query('SELECT nombre FROM ticketera_catalogo_areas ORDER BY es_base DESC, id ASC')->fetchAll(PDO::FETCH_COLUMN);
        foreach ($rows as $r) {
            $clean = cleanAreaName((string)$r);
            $k = normalizeAreaKey($clean);
            if ($clean !== '' && !isset($seen[$k])) {
                $seen[$k] = $clean;
                $areas[] = $clean;
            }
        }
    } catch (Throwable $e) {
        // Fallback silencioso a catálogo base si la tabla aún no existe
    }
    return $areas;
}

function normalizeAndPersistAreas(PDO $pdo, array $rawAreas): array {
    if (!is_array($rawAreas)) fail(422, 'Las áreas seleccionadas no son válidas.');
    $catalog = loadAreaCatalog($pdo);
    $catalogMap = [];
    foreach ($catalog as $c) {
        $catalogMap[normalizeAreaKey($c)] = $c;
    }

    $result = [];
    $seenResult = [];
    $insertStmt = $pdo->prepare('INSERT IGNORE INTO ticketera_catalogo_areas (nombre, nombre_normalizado, es_base) VALUES (?, ?, 0)');

    foreach ($rawAreas as $raw) {
        if (!is_string($raw)) fail(422, 'Nombre de área inválido.');
        $clean = cleanAreaName($raw);
        if ($clean === '') continue;
        if (preg_match_all('/./us', $clean) > 100) fail(422, 'El nombre de área es demasiado largo.');
        $key = normalizeAreaKey($clean);
        if (isset($seenResult[$key])) continue;

        if (isset($catalogMap[$key])) {
            $canonical = $catalogMap[$key];
        } else {
            $canonical = $clean;
            $catalogMap[$key] = $canonical;
            $insertStmt->execute([$canonical, $key]);
        }
        $seenResult[$key] = true;
        $result[] = $canonical;
    }

    return $result;
}

function parseResponsibles(array $row): array {
    $areas = storedResponsibles($row);
    if ($row['estado'] === 'Derivado a Sistemas UCA' && !in_array('sistemas uca', array_map('normalizeAreaKey', $areas), true)) {
        $areas[] = 'Sistemas UCA';
    }
    return $areas;
}

function storedResponsibles(array $row): array {
    $raw = $row['responsables_json'] ?? null;
    $decoded = is_string($raw) ? json_decode($raw, true) : (is_array($raw) ? $raw : null);
    if (is_array($decoded) && $decoded) {
        return array_values(array_filter(array_map('cleanAreaName', $decoded), fn($x) => $x !== ''));
    }
    $legacy = cleanAreaName((string)($row['responsable'] ?? ''));
    if ($legacy === '' || in_array(normalizeAreaKey($legacy), ['sin asignar', 'pendiente de asignacion', 'no aplica'], true)) {
        return [];
    }
    if (normalizeAreaKey($legacy) === 'equipo tecnico karin') return ['Karín'];
    if (normalizeAreaKey($legacy) === 'karin y sistemas uca') return ['Karín', 'Sistemas UCA'];
    return [$legacy];
}

function parseDerivationAreas(array $row): array {
    $raw = $row['areas_derivacion_json'] ?? null;
    $decoded = is_string($raw) ? json_decode($raw, true) : (is_array($raw) ? $raw : null);
    if (!is_array($decoded)) return [];
    return array_values(array_filter(array_map('cleanAreaName', $decoded), fn($x) => $x !== ''));
}

function loadAttachmentsGrouped(PDO $pdo, array $ticketIds): array {
    if (!$ticketIds) return ['initial' => [], 'byUpdate' => []];
    $marks = implode(',', array_fill(0, count($ticketIds), '?'));
    $stmt = $pdo->prepare(
        "SELECT id, ticket_id, actualizacion_id, visibilidad, nombre_archivo, mime_type, tamano_bytes, creado_en
         FROM ticketera_adjuntos
         WHERE ticket_id IN ($marks) AND estado_carga = 'confirmado'
         ORDER BY id ASC"
    );
    $stmt->execute($ticketIds);
    $initial = [];
    $byUpdate = [];
    foreach ($stmt as $a) {
        $item = [
            'id' => (int)$a['id'],
            'name' => $a['nombre_archivo'],
            'mime' => $a['mime_type'],
            'size' => (int)$a['tamano_bytes'],
            'visibility' => $a['visibilidad'] ?? 'public',
            'url' => 'api/adjuntos.php?id=' . (int)$a['id'],
            'downloadUrl' => 'api/adjuntos.php?id=' . (int)$a['id'] . '&download=1'
        ];
        if ($a['actualizacion_id'] !== null) {
            $byUpdate[(int)$a['actualizacion_id']][] = $item;
        } else {
            $initial[$a['ticket_id']][] = $item;
        }
    }
    return ['initial' => $initial, 'byUpdate' => $byUpdate];
}

function loadUpdatesGrouped(PDO $pdo, array $ticketIds): array {
    if (!$ticketIds) return [];
    $marks = implode(',', array_fill(0, count($ticketIds), '?'));
    $stmt = $pdo->prepare(
        "SELECT * FROM ticketera_actualizaciones WHERE ticket_id IN ($marks) ORDER BY id DESC"
    );
    $stmt->execute($ticketIds);
    $map = [];
    foreach ($stmt as $u) {
        $map[$u['ticket_id']][] = $u;
    }
    return $map;
}

function sanitizeCorrections(array $corrections, string $role): array {
    return array_map(static function (array $c) use ($role): array {
        $out = [
            'prevDate' => (string)($c['prevDate'] ?? ''),
            'prevMinutes' => (int)($c['prevMinutes'] ?? 0),
            'newDate' => (string)($c['newDate'] ?? ''),
            'newMinutes' => (int)($c['newMinutes'] ?? 0),
            'correctedAt' => (string)($c['correctedAt'] ?? '')
        ];
        if ($role === 'admin') {
            $out['reason'] = (string)($c['reason'] ?? '');
            $out['actorName'] = (string)($c['actorName'] ?? '');
        }
        return $out;
    }, $corrections);
}

function legacyWorkEntries(array $row, bool $hasModernTime): array {
    $entries = [];
    $category = resolveCategory((string)($row['categoria_original'] ?? $row['categoria_servicio']));
    $responsibles = parseResponsibles($row);
    $legacyParts = json_decode((string)($row['partes'] ?? '[]'), true) ?: [];
    foreach ($legacyParts as $idx => $lp) {
        $mins = (int)round(((float)($lp['hours'] ?? 0)) * 60);
        if ($mins <= 0) continue;
        $entry = [
            'id' => 'legacy-' . $idx,
            'workDate' => (string)($lp['date'] ?? substr((string)$row['creado_en'], 0, 10)),
            'durationMinutes' => $mins,
            'category' => resolveCategory((string)($lp['category'] ?? $category)),
            'responsibles' => !empty($lp['assignee']) ? [cleanAreaName((string)$lp['assignee'])] : $responsibles,
            'billingMode' => (string)($lp['billingMode'] ?? $row['imputacion_contractual'] ?? 'bolsa'),
            'quoteRef' => (string)($lp['quoteRef'] ?? $row['referencia_presupuesto'] ?? ''),
            'visibility' => 'public',
            'description' => (string)($lp['description'] ?? 'Trabajo de soporte registrado'),
            'authorName' => 'Karín',
            'createdAt' => substr(str_replace(' ', 'T', (string)$row['creado_en']), 0, 16),
            'corrections' => [],
            'isLegacy' => true
        ];
        $entries[] = $entry;
    }
    $baseMinutes = (int)($row['minutos_base_historicos'] ?? ($hasModernTime ? 0 : round((float)$row['horas_consumidas'] * 60)));
    if (!$entries && $baseMinutes > 0) {
        $entries[] = [
            'id' => 'legacy-base',
            'workDate' => substr((string)$row['creado_en'], 0, 10),
            'durationMinutes' => $baseMinutes,
            'category' => $category,
            'responsibles' => $responsibles,
            'billingMode' => (string)($row['imputacion_contractual'] ?? 'bolsa'),
            'quoteRef' => (string)($row['referencia_presupuesto'] ?? ''),
            'visibility' => 'public',
            'description' => 'Registro anterior · fecha de alta',
            'authorName' => 'Karín',
            'createdAt' => substr(str_replace(' ', 'T', (string)$row['creado_en']), 0, 16),
            'corrections' => [],
            'isLegacy' => true
        ];
    }
    return $entries;
}

function ticketView(array $row, string $role, array $initialAttachments = [], array $updates = [], array $attByUpdate = []): array {
    $status = (string)$row['estado'];
    $responsibles = parseResponsibles($row);
    $derivationAreas = parseDerivationAreas($row);
    $category = resolveCategory((string)($row['categoria_servicio'] ?? 'gestion_soporte'));
    $originalCategory = resolveCategory((string)($row['categoria_original'] ?? $category));
    $priority = $row['prioridad'] ?: null;
    if ($status === 'Derivada para presupuesto' || ($status === 'Pendiente de revisión')) {
        $priority = null;
    }

    $timeline = [];
    $workEntries = [];

    foreach ($updates as $u) {
        $uid = (int)$u['id'];
        $vis = ($u['visibilidad'] ?? 'internal') === 'public' ? 'public' : 'internal';
        $type = (string)$u['tipo'];
        $meta = $u['metadata_json'] ? (json_decode((string)$u['metadata_json'], true) ?: []) : [];
        $workMins = (int)($u['trabajo_minutos'] ?? 0);
        $corrections = $u['trabajo_correcciones_json'] ? (json_decode((string)$u['trabajo_correcciones_json'], true) ?: []) : [];
        $hasTimeRecord = $workMins > 0 || count($corrections) > 0;
        $uAttachments = $attByUpdate[$uid] ?? [];

        if ($role !== 'admin') {
            $uAttachments = array_values(array_filter($uAttachments, fn($a) => ($a['visibility'] ?? 'public') === 'public'));
        }

        if ($hasTimeRecord && $role !== 'sistemas_uca') {
            $entryResp = $u['trabajo_responsables_json']
                ? (json_decode((string)$u['trabajo_responsables_json'], true) ?: [])
                : $responsibles;
            $isPublicWork = $vis === 'public';
            $workEntries[] = [
                'id' => $uid,
                'workDate' => (string)$u['trabajo_fecha'],
                'durationMinutes' => $workMins,
                'category' => resolveCategory((string)($u['trabajo_categoria'] ?? $category)),
                'responsibles' => $entryResp,
                'billingMode' => (string)($u['trabajo_imputacion'] ?? 'bolsa'),
                'quoteRef' => (string)($row['referencia_presupuesto'] ?? ''),
                'visibility' => $vis,
                'description' => ($role === 'admin' || $isPublicWork)
                    ? (string)($u['detalle'] ?? '')
                    : 'Trabajo de soporte registrado',
                'authorName' => ($role === 'admin' || $isPublicWork) ? (string)$u['autor_nombre'] : 'Equipo de soporte',
                'createdAt' => substr(str_replace(' ', 'T', (string)$u['creado_en']), 0, 16),
                'corrections' => sanitizeCorrections($corrections, $role)
            ];
        }

        if ($role !== 'admin' && $vis !== 'public') {
            continue;
        }

        if ($type === 'correccion_horas' && $role !== 'admin') {
            unset($meta['reason'], $meta['actorName']);
        }

        $timelineItem = [
            'id' => $uid,
            'type' => $type,
            'visibility' => $vis,
            'authorName' => (string)$u['autor_nombre'],
            'text' => (string)($u['detalle'] ?? ''),
            'metadata' => $meta,
            'createdAt' => substr(str_replace(' ', 'T', (string)$u['creado_en']), 0, 16),
            'attachments' => $uAttachments
        ];

        if ($hasTimeRecord && $role !== 'sistemas_uca') {
            $timelineItem['workDate'] = (string)$u['trabajo_fecha'];
            $timelineItem['durationMinutes'] = $workMins;
            $timelineItem['workCategory'] = resolveCategory((string)($u['trabajo_categoria'] ?? $category));
            $timelineItem['workResponsibles'] = $u['trabajo_responsables_json']
                ? (json_decode((string)$u['trabajo_responsables_json'], true) ?: [])
                : $responsibles;
            $timelineItem['workBillingMode'] = (string)($u['trabajo_imputacion'] ?? 'bolsa');
            $timelineItem['corrections'] = sanitizeCorrections($corrections, $role);
        }

        $timeline[] = $timelineItem;
    }

    if ($role !== 'sistemas_uca') {
        $workEntries = array_merge(legacyWorkEntries($row, !empty($workEntries)), $workEntries);
    }

    if ($role !== 'admin') {
        $initialAttachments = array_values(array_filter($initialAttachments, fn($a) => ($a['visibility'] ?? 'public') === 'public'));
    }

    $totalMinutes = array_reduce($workEntries, fn(int $acc, array $w) => $acc + (int)$w['durationMinutes'], 0);

    $out = [
        'id' => (string)$row['id'],
        'title' => (string)$row['asunto'],
        'category' => $category,
        'originalCategory' => $originalCategory,
        'priority' => $priority,
        'status' => $status,
        'scopeFrame' => $row['encuadre'] ?: null,
        'requesterId' => $row['solicitante_id'] !== null ? (int)$row['solicitante_id'] : null,
        'requesterName' => (string)$row['solicitante_nombre'],
        'requesterEmail' => (string)$row['solicitante_email'],
        'description' => (string)$row['descripcion'],
        'responsibles' => $responsibles,
        'assignee' => formatAreaListSpanish($responsibles),
        'derivationAreas' => $derivationAreas,
        'derivationReason' => (string)($row['motivo_derivacion'] ?? ''),
        'waitingReason' => (string)($row['motivo_espera'] ?? ''),
        'cancellationReason' => (string)($row['motivo_cancelacion'] ?? ''),
        'closureResult' => (string)($row['resultado_cierre'] ?? ''),
        'closedBy' => (string)($row['cerrado_por_nombre'] ?? ''),
        'closedAt' => $row['cerrado_en'] ? substr(str_replace(' ', 'T', (string)$row['cerrado_en']), 0, 16) : '',
        'involvesAwsOrBackups' => isSystemsTicketRow($row),
        'billingMode' => (string)($row['imputacion_contractual'] ?? 'bolsa'),
        'separateQuoteRef' => (string)($row['referencia_presupuesto'] ?? ''),
        'billingMonth' => (string)$row['mes_imputacion'],
        'createdAt' => substr(str_replace(' ', 'T', (string)$row['creado_en']), 0, 16),
        'firstResponseAt' => $row['primera_respuesta_en'] ? substr(str_replace(' ', 'T', (string)$row['primera_respuesta_en']), 0, 16) : '',
        'creationPending' => (bool)$row['envio_pendiente'],
        'attachments' => $initialAttachments,
        'timeline' => $timeline,
        'workEntries' => $workEntries,
        'totalMinutes' => $totalMinutes
    ];

    if ($role === 'admin') {
        $out['expectedAttachments'] = (int)($row['adjuntos_esperados'] ?? 0);
        $out['version'] = computeRowVersion($row, $updates, $initialAttachments);
    } elseif ($role === 'sistemas_uca') {
        unset(
            $out['requesterEmail'],
            $out['workEntries'],
            $out['totalMinutes'],
            $out['billingMode'],
            $out['separateQuoteRef'],
            $out['derivationReason']
        );
    }

    return $out;
}

function computeRowVersion(array $row, array $updates = [], array $initialAttachments = []): string {
    $copy = $row;
    unset($copy['actualizado_en']);
    return hash('sha256', json_encode([$copy, $updates, $initialAttachments], JSON_UNESCAPED_UNICODE));
}

function field(array $d, string $key, int $max, bool $required = false): string {
    $s = $d[$key] ?? '';
    if (!is_string($s)) fail(422, "Formato incorrecto en $key.");
    $s = trim($s);
    if (($required && $s === '') || preg_match_all('/./us', $s) > $max) fail(422, "Revisá el campo $key.");
    return $s;
}

function choice(array $d, string $key, array $allowed): string {
    if (!in_array($d[$key] ?? null, $allowed, true)) fail(422, "Opción inválida en $key.");
    return $d[$key];
}

function period(string $s): bool {
    return (bool)preg_match('/^[1-9]\d{3}-(0[1-9]|1[0-2])$/D', $s);
}

function checkDateWithinTerm(string $dateStr): void {
    $start = getenv('ED_MES_INICIO') ?: '';
    if (!period($start)) return;
    $end = (new DateTimeImmutable($start . '-01'))->modify('+12 months')->format('Y-m');
    $month = substr($dateStr, 0, 7);
    if ($month < $start || $month >= $end) {
        fail(422, 'La fecha debe estar dentro de la vigencia acordada del mantenimiento.');
    }
}

function syncTicketHoursCache(PDO $pdo, array $old, array $previousUpdates): void {
    $ticketId = $old['id'];
    $hadTime = (bool)array_filter($previousUpdates, fn($u) => (int)$u['trabajo_minutos'] > 0 || !empty(json_decode($u['trabajo_correcciones_json'] ?? '[]', true)));
    $legacyMinutes = array_sum(array_column(legacyWorkEntries($old, $hadTime), 'durationMinutes'));
    $stmt = $pdo->prepare('SELECT COALESCE(SUM(trabajo_minutos), 0) FROM ticketera_actualizaciones WHERE ticket_id = ?');
    $stmt->execute([$ticketId]);
    $totalMinutes = (int)$stmt->fetchColumn();
    $hoursDecimal = round(($legacyMinutes + $totalMinutes) / 60, 2);
    $pdo->prepare('UPDATE tickets SET horas_consumidas = ?, minutos_base_historicos = COALESCE(minutos_base_historicos, ?) WHERE id = ?')->execute([$hoursDecimal, $legacyMinutes, $ticketId]);
}

$user = currentUser();
$role = $user['role'];
$pdo = db();
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $rows = $pdo->query(
        'SELECT t.*, p.registros AS partes
         FROM tickets t
         LEFT JOIN ticketera_partes p ON p.ticket_id = t.id
         WHERE t.envio_pendiente = 0
         ORDER BY t.creado_en DESC, t.id DESC'
    )->fetchAll();

    if ($role === 'sistemas_uca') {
        $rows = array_values(array_filter($rows, 'isSystemsTicketRow'));
    }

    $ticketIds = array_column($rows, 'id');
    $attGrouped = loadAttachmentsGrouped($pdo, $ticketIds);
    $updatesGrouped = loadUpdatesGrouped($pdo, $ticketIds);

    $start = getenv('ED_MES_INICIO') ?: '';
    $balances = $role === 'sistemas_uca'
        ? []
        : $pdo->query('SELECT periodo_mes, horas_trasladadas_anterior FROM bolsa_mensual_horas')->fetchAll(PDO::FETCH_KEY_PAIR);

    $adjustments = [];
    $areaCatalog = [];
    if ($role === 'admin') {
        $areaCatalog = loadAreaCatalog($pdo);
        try {
            $adjustments = $pdo->query(
                'SELECT id, periodo_mes AS period, horas_anterior AS prevHours, horas_nueva AS newHours,
                        motivo AS reason, usuario_nombre AS actor, fecha AS createdAt
                 FROM bolsa_mensual_ajustes ORDER BY id DESC LIMIT 30'
            )->fetchAll();
        } catch (Throwable $e) {
            $adjustments = [];
        }
    }

    reply(200, [
        'success' => true,
        'tickets' => array_map(
            fn($r) => ticketView(
                $r,
                $role,
                $attGrouped['initial'][$r['id']] ?? [],
                $updatesGrouped[$r['id']] ?? [],
                $attGrouped['byUpdate']
            ),
            $rows
        ),
        'carryover' => (object)$balances,
        'startMonth' => period($start) ? $start : null,
        'canViewReport' => canAccessReport($role),
        'balanceAdjustments' => $adjustments,
        'areaCatalog' => $areaCatalog
    ]);
}

if (!in_array($method, ['POST', 'PUT'], true)) {
    fail(405, 'Método no permitido.');
}

verifyWrite();
$d = input();

if ($method === 'POST') {
    if (!in_array($role, ['el_derecho', 'admin'], true)) {
        fail(403, 'Tu perfil no puede generar nuevas solicitudes.');
    }
    $key = field($d, 'requestKey', 64, true);
    if (!preg_match('/^[a-f0-9-]{32,64}$/D', $key)) fail(422, 'Identificador de solicitud inválido.');
    $id = 'ED-' . strtoupper(substr(hash('sha256', $user['id'] . '/' . $key), 0, 16));
    $cat = choice($d, 'category', ALLOWED_CATEGORIES);
    $title = field($d, 'title', 255, true);
    $description = field($d, 'description', 8000, true);
    $expectedAttachments = filter_var($d['expectedAttachments'] ?? 0, FILTER_VALIDATE_INT);
    if ($expectedAttachments === false || $expectedAttachments < 0 || $expectedAttachments > 5) fail(422, 'Cantidad de imágenes inválida.');
    $nowDb = date('Y-m-d H:i:s');
    $month = date('Y-m');

    $pdo->beginTransaction();
    $pdo->query('SELECT id FROM ticketera_control WHERE id = 1 FOR UPDATE')->fetchColumn();
    $find = $pdo->prepare('SELECT t.*, p.registros AS partes FROM tickets t LEFT JOIN ticketera_partes p ON p.ticket_id = t.id WHERE t.id = ?');
    $find->execute([$id]);
    $old = $find->fetch() ?: null;

    $previous = $pdo->prepare("SELECT evento FROM ticketera_historial WHERE ticket_id = ? AND accion = 'alta' LIMIT 1");
    $previous->execute([$id]);
    if ($previous->fetchColumn()) {
        $pdo->commit();
        if (!$old) fail(409, 'Esta solicitud ya fue registrada.');
        $att = loadAttachmentsGrouped($pdo, [$id]);
        $upd = loadUpdatesGrouped($pdo, [$id]);
        reply(200, ['success' => true, 'ticket' => ticketView($old, $role, $att['initial'][$id] ?? [], $upd[$id] ?? [], $att['byUpdate'])]);
    }
    if ($old) fail(409, 'El identificador ya está ocupado. Actualizá la página.');

    $pdo->prepare(
        'INSERT INTO tickets (
            id, asunto, naturaleza, categoria_servicio, categoria_original, prioridad, estado, encuadre,
            solicitante_id, solicitante_nombre, solicitante_email, solicitante_area, url_afectada, evidencia_url,
            descripcion, mejora_vinculada, involucra_aws_backups, responsable, responsables_json,
            adjuntos_esperados, envio_pendiente, mes_imputacion, creado_en
         ) VALUES (?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)'
    )->execute([
        $id, $title, 'mantenimiento', $cat, $cat, 'Pendiente de revisión',
        (int)$user['id'], $user['name'], $user['email'], '', '', '',
        $description, '', 'Pendiente de asignación', json_encode([]),
        $expectedAttachments, (int)($expectedAttachments > 0), $month, $nowDb
    ]);

    $pdo->prepare(
        'INSERT INTO ticketera_actualizaciones (ticket_id, operation_key, tipo, visibilidad, autor_id, autor_nombre, detalle, metadata_json, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )->execute([
        $id,
        'alta-' . $id,
        'alta',
        'public',
        (int)$user['id'],
        $user['name'],
        $user['name'] . ' envió la solicitud.',
        json_encode(['estadoInicial' => 'Pendiente de revisión'], JSON_UNESCAPED_UNICODE),
        $nowDb
    ]);

    $find->execute([$id]);
    $new = $find->fetch();
    $pdo->prepare('INSERT INTO ticketera_historial (ticket_id, usuario_id, accion, anterior, posterior) VALUES (?, ?, ?, NULL, ?)')
        ->execute([$id, (int)$user['id'], 'alta', json_encode($new, JSON_UNESCAPED_UNICODE)]);
    $pdo->commit();

    $att = loadAttachmentsGrouped($pdo, [$id]);
    $upd = loadUpdatesGrouped($pdo, [$id]);
    reply(201, [
        'success' => true,
        'ticket' => ticketView($new, $role, $att['initial'][$id] ?? [], $upd[$id] ?? [], $att['byUpdate'])
    ]);
}

// PUT actions
$id = field($d, 'id', 20, true);
$action = field($d, 'action', 40, true);

if ($action === 'confirm_creation_attachments') {
    if (!in_array($role, ['el_derecho', 'admin'], true)) fail(403, 'Sin permiso.');
    $pdo->beginTransaction();
    $tStmt = $pdo->prepare('SELECT * FROM tickets WHERE id = ? FOR UPDATE');
    $tStmt->execute([$id]);
    $ticket = $tStmt->fetch();
    if (!$ticket) fail(404, 'El ticket no existe.');
    if ((int)$ticket['solicitante_id'] !== (int)$user['id']) fail(403, 'Solo el solicitante puede confirmar el envío.');
    if ((int)$ticket['envio_pendiente']) {
        $cntStmt = $pdo->prepare('SELECT COUNT(*) FROM ticketera_adjuntos WHERE ticket_id = ? AND actualizacion_id IS NULL');
        $cntStmt->execute([$id]);
        if ((int)$cntStmt->fetchColumn() !== (int)$ticket['adjuntos_esperados']) {
            fail(409, 'Quedan imágenes pendientes. Reintentá sobre el mismo ticket.');
        }
        $pdo->prepare("UPDATE ticketera_adjuntos SET estado_carga = 'confirmado' WHERE ticket_id = ? AND actualizacion_id IS NULL")->execute([$id]);
        $pdo->prepare('UPDATE tickets SET envio_pendiente = 0 WHERE id = ?')->execute([$id]);
    }
    $pdo->commit();

    $find = $pdo->prepare('SELECT t.*, p.registros AS partes FROM tickets t LEFT JOIN ticketera_partes p ON p.ticket_id = t.id WHERE t.id = ?');
    $find->execute([$id]);
    $fresh = $find->fetch();
    $att = loadAttachmentsGrouped($pdo, [$id]);
    $upd = loadUpdatesGrouped($pdo, [$id]);
    reply(200, ['success' => true, 'ticket' => ticketView($fresh, $role, $att['initial'][$id] ?? [], $upd[$id] ?? [], $att['byUpdate'])]);
}

if ($role !== 'admin') {
    fail(403, 'Tu perfil no tiene permiso para modificar este ticket.');
}

$version = field($d, 'version', 64, true);
$nowDb = date('Y-m-d H:i:s');
$today = date('Y-m-d');

$pdo->beginTransaction();
$pdo->query('SELECT id FROM ticketera_control WHERE id = 1 FOR UPDATE')->fetchColumn();
$find = $pdo->prepare('SELECT t.*, p.registros AS partes FROM tickets t LEFT JOIN ticketera_partes p ON p.ticket_id = t.id WHERE t.id = ? FOR UPDATE');
$find->execute([$id]);
$old = $find->fetch() ?: null;
if (!$old) fail(404, 'El ticket ya no está disponible.');

$oldAtt = loadAttachmentsGrouped($pdo, [$id]);
$oldUpd = loadUpdatesGrouped($pdo, [$id]);
$currentVersion = computeRowVersion($old, $oldUpd[$id] ?? [], $oldAtt['initial'][$id] ?? []);

if (!hash_equals($currentVersion, $version)) {
    // Permitir respuesta idempotente si es un reintento de una operación ya guardada con el mismo operationKey
    $opKeyCheck = is_string($d['operationKey'] ?? null) ? trim($d['operationKey']) : '';
    if ($opKeyCheck !== '' && in_array($action, ['add_update', 'finalize_ticket'], true)) {
        $dupStmt = $pdo->prepare('SELECT id FROM ticketera_actualizaciones WHERE ticket_id = ? AND operation_key = ? LIMIT 1');
        $dupStmt->execute([$id, $opKeyCheck]);
        if ($dupStmt->fetchColumn()) {
            $pdo->commit();
            reply(200, [
                'success' => true,
                'ticket' => ticketView($old, $role, $oldAtt['initial'][$id] ?? [], $oldUpd[$id] ?? [], $oldAtt['byUpdate']),
                'areaCatalog' => loadAreaCatalog($pdo)
            ]);
        }
    }
    fail(409, 'Otro administrador ya modificó este ticket. Actualizá los datos antes de volver a guardar.');
}

if ((int)$old['envio_pendiente']) fail(409, 'El solicitante todavía está completando el envío.');
$oldStatus = (string)$old['estado'];
$noChanges = false;

if ($action === 'start_maintenance') {
    if ($oldStatus !== 'Pendiente de revisión') {
        fail(409, 'Solo podés iniciar solicitudes en estado Pendiente de revisión.');
    }
    $priority = choice($d, 'priority', ALLOWED_PRIORITIES);
    $responsibles = normalizeAndPersistAreas($pdo, $d['responsibles'] ?? []);
    if (!$responsibles) fail(422, 'Seleccioná al menos un área responsable.');

    $involvesSystems = 0;
    foreach ($responsibles as $r) {
        if (normalizeAreaKey($r) === 'sistemas uca') $involvesSystems = 1;
    }

    $pdo->prepare(
        'UPDATE tickets SET estado = ?, encuadre = ?, prioridad = ?, responsable = ?, responsables_json = ?,
         imputacion_contractual = ?, involucra_aws_backups = ? WHERE id = ?'
    )->execute([
        'En ejecución',
        'mantenimiento',
        $priority,
        formatAreaListSpanish($responsibles),
        json_encode($responsibles, JSON_UNESCAPED_UNICODE),
        'bolsa',
        $involvesSystems,
        $id
    ]);

    $pdo->prepare(
        'INSERT INTO ticketera_actualizaciones (ticket_id, tipo, visibilidad, autor_id, autor_nombre, detalle, metadata_json, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )->execute([
        $id,
        'inicio',
        'public',
        (int)$user['id'],
        $user['name'],
        'El equipo de soporte inició la atención dentro del mantenimiento.',
        json_encode([
            'estado' => 'En ejecución',
            'prioridad' => $priority,
            'responsables' => $responsibles
        ], JSON_UNESCAPED_UNICODE),
        $nowDb
    ]);
} elseif ($action === 'derive_budget') {
    if ($oldStatus !== 'Pendiente de revisión') {
        fail(409, 'Solo podés derivar solicitudes en estado Pendiente de revisión.');
    }
    $areas = normalizeAndPersistAreas($pdo, $d['derivationAreas'] ?? []);
    if (!$areas) fail(422, 'Seleccioná al menos un área de derivación.');
    $reason = field($d, 'derivationReason', 4000, true);

    $involvesSystems = 0;
    foreach ($areas as $a) {
        if (normalizeAreaKey($a) === 'sistemas uca') $involvesSystems = 1;
    }

    $firstResp = $old['primera_respuesta_en'] ?: $nowDb;
    $pdo->prepare(
        'UPDATE tickets SET estado = ?, encuadre = ?, prioridad = NULL, responsable = ?, responsables_json = ?,
         areas_derivacion_json = ?, motivo_derivacion = ?, imputacion_contractual = ?, involucra_aws_backups = ?,
         cerrado_por_id = ?, cerrado_por_nombre = ?, cerrado_en = ?, primera_respuesta_en = ? WHERE id = ?'
    )->execute([
        'Derivada para presupuesto',
        'presupuesto_aparte',
        'No aplica',
        json_encode([]),
        json_encode($areas, JSON_UNESCAPED_UNICODE),
        $reason,
        'presupuesto_aparte',
        $involvesSystems,
        (int)$user['id'],
        $user['name'],
        $nowDb,
        $firstResp,
        $id
    ]);

    $pdo->prepare(
        'INSERT INTO ticketera_actualizaciones (ticket_id, tipo, visibilidad, autor_id, autor_nombre, detalle, metadata_json, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )->execute([
        $id,
        'derivacion',
        'public',
        (int)$user['id'],
        $user['name'],
        $reason,
        json_encode(['areasDerivacion' => $areas], JSON_UNESCAPED_UNICODE),
        $nowDb
    ]);
} elseif ($action === 'update_management') {
    if (!in_array($oldStatus, ['En ejecución', 'En espera'], true)) {
        fail(409, 'Solo podés modificar la gestión de tickets en ejecución o en espera.');
    }
    $newStatus = choice($d, 'status', ['En ejecución', 'En espera']);
    $newPriority = choice($d, 'priority', ALLOWED_PRIORITIES);
    $newCategory = choice($d, 'category', ALLOWED_CATEGORIES);
    $newResponsibles = normalizeAndPersistAreas($pdo, $d['responsibles'] ?? []);
    if (!$newResponsibles) fail(422, 'Seleccioná al menos un área responsable.');

    $waitingReason = $newStatus === 'En espera' ? field($d, 'waitingReason', 4000, true) : '';

    $oldPriority = $old['prioridad'] ?: null;
    $oldCategory = resolveCategory((string)$old['categoria_servicio']);
    $oldResponsibles = parseResponsibles($old);
    $oldWaitReason = (string)($old['motivo_espera'] ?? '');

    $sameResp = json_encode($oldResponsibles, JSON_UNESCAPED_UNICODE) === json_encode($newResponsibles, JSON_UNESCAPED_UNICODE);
    $sameWait = $newStatus !== 'En espera' || $waitingReason === $oldWaitReason;

    if ($newStatus === $oldStatus && $newPriority === $oldPriority && $newCategory === $oldCategory && $sameResp && $sameWait) {
        $noChanges = true;
    } else {
        $involvesSystems = 0;
        foreach ($newResponsibles as $r) {
            if (normalizeAreaKey($r) === 'sistemas uca') $involvesSystems = 1;
        }
        $firstResp = $old['primera_respuesta_en'];
        if ($newStatus === 'En espera' && !$firstResp) {
            $firstResp = $nowDb;
        }

        $pdo->prepare(
            'UPDATE tickets SET estado = ?, prioridad = ?, categoria_servicio = ?, responsable = ?, responsables_json = ?,
             motivo_espera = ?, involucra_aws_backups = ?, primera_respuesta_en = ? WHERE id = ?'
        )->execute([
            $newStatus,
            $newPriority,
            $newCategory,
            formatAreaListSpanish($newResponsibles),
            json_encode($newResponsibles, JSON_UNESCAPED_UNICODE),
            $newStatus === 'En espera' ? $waitingReason : null,
            $involvesSystems,
            $firstResp,
            $id
        ]);

        $changes = [];
        if ($newStatus !== $oldStatus) $changes['estado'] = ['from' => $oldStatus, 'to' => $newStatus];
        if ($newPriority !== $oldPriority) $changes['prioridad'] = ['from' => $oldPriority, 'to' => $newPriority];
        if ($newCategory !== $oldCategory) $changes['categoria'] = ['from' => $oldCategory, 'to' => $newCategory];
        if (!$sameResp) $changes['responsables'] = ['from' => $oldResponsibles, 'to' => $newResponsibles];

        $eventType = $newStatus === 'En espera' ? 'espera' : 'gestion';
        $eventText = $newStatus === 'En espera'
            ? $waitingReason
            : 'Se actualizó la gestión del ticket.';

        $pdo->prepare(
            'INSERT INTO ticketera_actualizaciones (ticket_id, tipo, visibilidad, autor_id, autor_nombre, detalle, metadata_json, creado_en)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $id,
            $eventType,
            'public',
            (int)$user['id'],
            $user['name'],
            $eventText,
            json_encode(['changes' => $changes], JSON_UNESCAPED_UNICODE),
            $nowDb
        ]);
    }
} elseif ($action === 'add_update') {
    if (!in_array($oldStatus, ['En ejecución', 'En espera'], true)) {
        fail(409, 'No se pueden registrar actualizaciones en un ticket cerrado o sin iniciar.');
    }
    $opKey = field($d, 'operationKey', 64, true);
    if (!preg_match('/^[a-f0-9-]{32,64}$/D', $opKey)) fail(422, 'Identificador de operación inválido.');

    $dupStmt = $pdo->prepare('SELECT id FROM ticketera_actualizaciones WHERE ticket_id = ? AND operation_key = ? LIMIT 1');
    $dupStmt->execute([$id, $opKey]);
    if (!$dupStmt->fetchColumn()) {
        $text = field($d, 'text', 8000, true);
        $visibility = choice($d, 'visibility', ['public', 'internal']);

        $hoursInt = filter_var($d['hours'] ?? 0, FILTER_VALIDATE_INT);
        $minsInt = filter_var($d['minutes'] ?? 0, FILTER_VALIDATE_INT);
        if ($hoursInt === false || $hoursInt < 0 || $hoursInt > 500 || $minsInt === false || $minsInt < 0 || $minsInt > 59) {
            fail(422, 'Ingresá horas enteras no negativas y minutos entre 0 y 59.');
        }
        $totalMinutes = $hoursInt * 60 + $minsInt;
        $workDate = null;
        $workCat = null;
        $workResp = null;

        if ($totalMinutes > 0) {
            $workDate = field($d, 'workDate', 10, true);
            $day = DateTimeImmutable::createFromFormat('!Y-m-d', $workDate);
            if (!$day || $day->format('Y-m-d') !== $workDate || $workDate > $today) {
                fail(422, 'Indicá una fecha de trabajo válida y no futura.');
            }
            checkDateWithinTerm($workDate);
            $workCat = resolveCategory((string)$old['categoria_servicio']);
            $workResp = json_encode(parseResponsibles($old), JSON_UNESCAPED_UNICODE);
        }

        $pdo->prepare(
            'INSERT INTO ticketera_actualizaciones (
                ticket_id, operation_key, tipo, visibilidad, autor_id, autor_nombre, detalle,
                trabajo_fecha, trabajo_minutos, trabajo_categoria, trabajo_responsables_json, trabajo_imputacion, creado_en
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $id, $opKey, 'actualizacion', $visibility, (int)$user['id'], $user['name'], $text,
            $workDate, $totalMinutes, $workCat, $workResp, 'bolsa', $nowDb
        ]);
        $newActId = (int)$pdo->lastInsertId();

        $stagedIds = $d['stagedAttachmentIds'] ?? [];
        if (is_array($stagedIds) && $stagedIds) {
            $cleanIds = array_values(array_filter(array_map('intval', $stagedIds), fn($v) => $v > 0));
            if ($cleanIds) {
                $marks = implode(',', array_fill(0, count($cleanIds), '?'));
                $pdo->prepare(
                    "UPDATE ticketera_adjuntos
                     SET estado_carga = 'confirmado', actualizacion_id = ?, visibilidad = ?
                     WHERE ticket_id = ? AND operation_key = ? AND id IN ($marks)"
                )->execute([$newActId, $visibility, $id, $opKey, ...$cleanIds]);
            }
        }

        if ($visibility === 'public' && !$old['primera_respuesta_en']) {
            $pdo->prepare('UPDATE tickets SET primera_respuesta_en = ? WHERE id = ?')->execute([$nowDb, $id]);
        }
        if ($totalMinutes > 0) {
            syncTicketHoursCache($pdo, $old, $oldUpd[$id] ?? []);
        }
    }
} elseif ($action === 'cancel_ticket') {
    if (!in_array($oldStatus, ['Pendiente de revisión', 'En ejecución', 'En espera'], true)) {
        fail(409, 'El ticket ya está cerrado.');
    }
    $reason = field($d, 'reason', 4000, true);
    $firstResp = $old['primera_respuesta_en'] ?: $nowDb;

    $pdo->prepare(
        'UPDATE tickets SET estado = ?, motivo_cancelacion = ?, cerrado_por_id = ?, cerrado_por_nombre = ?, cerrado_en = ?, primera_respuesta_en = ?
         WHERE id = ?'
    )->execute(['Cancelado', $reason, (int)$user['id'], $user['name'], $nowDb, $firstResp, $id]);

    $pdo->prepare(
        'INSERT INTO ticketera_actualizaciones (ticket_id, tipo, visibilidad, autor_id, autor_nombre, detalle, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?)'
    )->execute([$id, 'cancelacion', 'public', (int)$user['id'], $user['name'], $reason, $nowDb]);
} elseif ($action === 'finalize_ticket') {
    $opKey = field($d, 'operationKey', 64, true);
    if (!preg_match('/^[a-f0-9-]{32,64}$/D', $opKey)) fail(422, 'Identificador de operación inválido.');
    $dupStmt = $pdo->prepare('SELECT id FROM ticketera_actualizaciones WHERE ticket_id = ? AND operation_key = ? LIMIT 1');
    $dupStmt->execute([$id, $opKey]);
    if (!$dupStmt->fetchColumn()) {
        if (!in_array($oldStatus, ['En ejecución', 'En espera'], true)) {
            fail(409, 'Solo podés finalizar tickets en ejecución o en espera.');
        }
        $result = field($d, 'result', 8000, true);
        $firstResp = $old['primera_respuesta_en'] ?: $nowDb;

        $pdo->prepare(
            'UPDATE tickets SET estado = ?, resultado_cierre = ?, cerrado_por_id = ?, cerrado_por_nombre = ?, cerrado_en = ?, primera_respuesta_en = ?
             WHERE id = ?'
        )->execute(['Finalizado', $result, (int)$user['id'], $user['name'], $nowDb, $firstResp, $id]);

        $pdo->prepare(
            'INSERT INTO ticketera_actualizaciones (ticket_id, operation_key, tipo, visibilidad, autor_id, autor_nombre, detalle, creado_en)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([$id, $opKey, 'finalizacion', 'public', (int)$user['id'], $user['name'], $result, $nowDb]);
        $newActId = (int)$pdo->lastInsertId();

        $stagedIds = $d['stagedAttachmentIds'] ?? [];
        if (is_array($stagedIds) && $stagedIds) {
            $cleanIds = array_values(array_filter(array_map('intval', $stagedIds), fn($v) => $v > 0));
            if ($cleanIds) {
                $marks = implode(',', array_fill(0, count($cleanIds), '?'));
                $pdo->prepare(
                    "UPDATE ticketera_adjuntos
                     SET estado_carga = 'confirmado', actualizacion_id = ?, visibilidad = 'public'
                     WHERE ticket_id = ? AND operation_key = ? AND id IN ($marks)"
                )->execute([$newActId, $id, $opKey, ...$cleanIds]);
            }
        }
    }
} elseif ($action === 'correct_time') {
    if (!in_array($oldStatus, ['En ejecución', 'En espera', 'Finalizado', 'Cancelado'], true)) {
        fail(409, 'No hay registros de trabajo corregibles en este estado.');
    }
    $entryId = (int)($d['entryId'] ?? 0);
    if ($entryId <= 0) fail(422, 'Registro de horas inválido.');

    $eStmt = $pdo->prepare('SELECT * FROM ticketera_actualizaciones WHERE id = ? AND ticket_id = ? FOR UPDATE');
    $eStmt->execute([$entryId, $id]);
    $entry = $eStmt->fetch();
    if (!$entry) fail(404, 'No se encontró el registro de horas.');

    $prevMinutes = (int)$entry['trabajo_minutos'];
    $prevDate = (string)$entry['trabajo_fecha'];
    $prevCorrections = $entry['trabajo_correcciones_json'] ? (json_decode((string)$entry['trabajo_correcciones_json'], true) ?: []) : [];
    if ($prevMinutes === 0 && !$prevCorrections) {
        fail(422, 'Solo podés corregir entradas que originalmente registraron tiempo.');
    }

    $newDate = field($d, 'newDate', 10, true);
    $day = DateTimeImmutable::createFromFormat('!Y-m-d', $newDate);
    if (!$day || $day->format('Y-m-d') !== $newDate || $newDate > $today) {
        fail(422, 'Indicá una fecha de trabajo válida y no futura.');
    }
    if (($entry['trabajo_imputacion'] ?? 'bolsa') === 'bolsa') {
        checkDateWithinTerm($newDate);
    }

    $hoursInt = filter_var($d['newHours'] ?? 0, FILTER_VALIDATE_INT);
    $minsInt = filter_var($d['newMinutes'] ?? 0, FILTER_VALIDATE_INT);
    if ($hoursInt === false || $hoursInt < 0 || $hoursInt > 500 || $minsInt === false || $minsInt < 0 || $minsInt > 59) {
        fail(422, 'Ingresá horas enteras no negativas y minutos entre 0 y 59.');
    }
    $newMinutes = $hoursInt * 60 + $minsInt;
    $reason = field($d, 'reason', 1000, true);

    if ($newDate === $prevDate && $newMinutes === $prevMinutes) {
        fail(422, 'Modificá la fecha o la duración para registrar una corrección.');
    }

    $prevCorrections[] = [
        'prevDate' => $prevDate,
        'prevMinutes' => $prevMinutes,
        'newDate' => $newDate,
        'newMinutes' => $newMinutes,
        'reason' => $reason,
        'actorId' => (int)$user['id'],
        'actorName' => $user['name'],
        'correctedAt' => $nowDb
    ];

    $pdo->prepare('UPDATE ticketera_actualizaciones SET trabajo_fecha = ?, trabajo_minutos = ?, trabajo_correcciones_json = ? WHERE id = ?')
        ->execute([$newDate, $newMinutes, json_encode($prevCorrections, JSON_UNESCAPED_UNICODE), $entryId]);

    $pdo->prepare(
        'INSERT INTO ticketera_actualizaciones (ticket_id, tipo, visibilidad, autor_id, autor_nombre, detalle, metadata_json, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )->execute([
        $id,
        'correccion_horas',
        'public',
        (int)$user['id'],
        $user['name'],
        'Se corrigió un registro de horas.',
        json_encode([
            'workEntryId' => $entryId,
            'prevDate' => $prevDate,
            'newDate' => $newDate,
            'prevMinutes' => $prevMinutes,
            'newMinutes' => $newMinutes,
            'reason' => $reason,
            'actorName' => $user['name']
        ], JSON_UNESCAPED_UNICODE),
        $nowDb
    ]);

    syncTicketHoursCache($pdo, $old, $oldUpd[$id] ?? []);
} else {
    fail(422, 'Acción no reconocida.');
}

$find->execute([$id]);
$new = $find->fetch();
if (!$noChanges) {
    $pdo->prepare('INSERT INTO ticketera_historial (ticket_id, usuario_id, accion, anterior, posterior) VALUES (?, ?, ?, ?, ?)')
        ->execute([$id, (int)$user['id'], $action, json_encode($old, JSON_UNESCAPED_UNICODE), json_encode($new, JSON_UNESCAPED_UNICODE)]);
}
$pdo->commit();

$newAtt = loadAttachmentsGrouped($pdo, [$id]);
$newUpd = loadUpdatesGrouped($pdo, [$id]);

reply(200, [
    'success' => true,
    'noChanges' => $noChanges,
    'ticket' => ticketView($new, $role, $newAtt['initial'][$id] ?? [], $newUpd[$id] ?? [], $newAtt['byUpdate']),
    'areaCatalog' => loadAreaCatalog($pdo)
]);
