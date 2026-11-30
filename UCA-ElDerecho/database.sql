-- Esquema MySQL / MariaDB para Hostinger (phpMyAdmin)
-- Proyecto: Ticketera de Mantenimiento El Derecho (UCA) — Operada por Karín

CREATE TABLE IF NOT EXISTS `usuarios` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `nombre` VARCHAR(120) NOT NULL,
  `email` VARCHAR(160) NOT NULL UNIQUE,
  `password` VARCHAR(255) NOT NULL,
  `rol` ENUM('admin', 'el_derecho', 'sistemas_uca') NOT NULL DEFAULT 'el_derecho',
  `creado_en` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `bolsa_mensual_horas` (
  `periodo_mes` CHAR(7) PRIMARY KEY COMMENT 'Formato YYYY-MM, ej. 2026-11',
  `horas_bolsa_mes` DECIMAL(5,2) NOT NULL DEFAULT 30.00,
  `horas_trasladadas_anterior` DECIMAL(5,2) NOT NULL DEFAULT 0.00 COMMENT 'Tope contractual: 30.00 h; se consumen primero y vencen a fin de mes',
  `observaciones` VARCHAR(255) NULL,
  `actualizado_en` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `bolsa_mensual_ajustes` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `periodo_mes` CHAR(7) NOT NULL,
  `horas_anterior` DECIMAL(5,2) NULL,
  `horas_nueva` DECIMAL(5,2) NOT NULL,
  `motivo` VARCHAR(255) NOT NULL,
  `usuario_id` INT NOT NULL,
  `usuario_nombre` VARCHAR(120) NOT NULL,
  `fecha` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_ajustes_periodo` (`periodo_mes`, `fecha`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ticketera_catalogo_areas` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `nombre` VARCHAR(100) NOT NULL,
  `nombre_normalizado` VARCHAR(100) NOT NULL UNIQUE,
  `es_base` TINYINT(1) NOT NULL DEFAULT 0,
  `creado_en` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `ticketera_catalogo_areas` (`nombre`, `nombre_normalizado`, `es_base`) VALUES
  ('Karín', 'karin', 1),
  ('Sistemas UCA', 'sistemas uca', 1),
  ('Biblioteca', 'biblioteca', 1);

CREATE TABLE IF NOT EXISTS `tickets` (
  `id` VARCHAR(20) PRIMARY KEY COMMENT 'Formato ED-001',
  `asunto` VARCHAR(255) NOT NULL,
  `naturaleza` ENUM('mantenimiento', 'mejora') NOT NULL DEFAULT 'mantenimiento',
  `categoria_servicio` VARCHAR(60) NOT NULL,
  `categoria_original` VARCHAR(60) NULL,
  `prioridad` ENUM('critica', 'alta', 'normal', 'baja') NULL DEFAULT NULL,
  `estado` VARCHAR(50) NOT NULL DEFAULT 'Pendiente de revisión',
  `encuadre` ENUM('mantenimiento', 'presupuesto_aparte') NULL DEFAULT NULL,
  `solicitante_id` INT NULL,
  `solicitante_nombre` VARCHAR(150) NOT NULL,
  `solicitante_email` VARCHAR(160) NOT NULL,
  `solicitante_area` VARCHAR(120) NULL,
  `url_afectada` TEXT NULL,
  `evidencia_url` TEXT NULL,
  `descripcion` TEXT NOT NULL,
  `mejora_vinculada` VARCHAR(160) NULL,
  `involucra_aws_backups` TINYINT(1) NOT NULL DEFAULT 0,
  `criterios_alcance_json` JSON NULL,
  `horas_estimadas` DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  `horas_consumidas` DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  `imputacion_contractual` ENUM('bolsa', 'presupuesto_aparte', 'sin_cargo_uca') NOT NULL DEFAULT 'bolsa',
  `referencia_presupuesto` VARCHAR(160) NULL,
  `responsable` VARCHAR(255) NOT NULL DEFAULT 'Pendiente de asignación',
  `responsables_json` JSON NULL,
  `areas_derivacion_json` JSON NULL,
  `motivo_derivacion` TEXT NULL,
  `motivo_espera` TEXT NULL,
  `motivo_cancelacion` TEXT NULL,
  `resultado_cierre` TEXT NULL,
  `cerrado_por_id` INT NULL,
  `cerrado_por_nombre` VARCHAR(150) NULL,
  `cerrado_en` DATETIME NULL,
  `adjuntos_esperados` INT UNSIGNED NOT NULL DEFAULT 0,
  `mes_imputacion` CHAR(7) NOT NULL COMMENT 'Formato YYYY-MM',
  `primera_respuesta_en` DATETIME NULL,
  `notas_tecnicas` TEXT NULL,
  `creado_en` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `actualizado_en` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_tickets_mes` (`mes_imputacion`),
  INDEX `idx_tickets_estado` (`estado`),
  INDEX `idx_tickets_prioridad` (`prioridad`),
  INDEX `idx_tickets_solicitante` (`solicitante_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Actualización idempotente sobre esquemas existentes
ALTER TABLE `tickets` MODIFY COLUMN `prioridad` ENUM('critica', 'alta', 'normal', 'baja') NULL DEFAULT NULL;
ALTER TABLE `tickets` MODIFY COLUMN `estado` VARCHAR(50) NOT NULL DEFAULT 'Pendiente de revisión';
ALTER TABLE `tickets` MODIFY COLUMN `responsable` VARCHAR(255) NOT NULL DEFAULT 'Pendiente de asignación';

SET @has_sol_id = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'solicitante_id');
SET @sql = IF(@has_sol_id = 0, 'ALTER TABLE `tickets` ADD COLUMN `solicitante_id` INT NULL AFTER `estado`, ADD INDEX `idx_tickets_solicitante` (`solicitante_id`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'categoria_original');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `tickets` ADD COLUMN `categoria_original` VARCHAR(60) NULL AFTER `categoria_servicio`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'encuadre');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `tickets` ADD COLUMN `encuadre` ENUM(\'mantenimiento\', \'presupuesto_aparte\') NULL DEFAULT NULL AFTER `estado`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'responsables_json');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `tickets` ADD COLUMN `responsables_json` JSON NULL AFTER `responsable`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'areas_derivacion_json');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `tickets` ADD COLUMN `areas_derivacion_json` JSON NULL AFTER `responsables_json`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'motivo_derivacion');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `tickets` ADD COLUMN `motivo_derivacion` TEXT NULL AFTER `areas_derivacion_json`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'motivo_espera');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `tickets` ADD COLUMN `motivo_espera` TEXT NULL AFTER `motivo_derivacion`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'motivo_cancelacion');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `tickets` ADD COLUMN `motivo_cancelacion` TEXT NULL AFTER `motivo_espera`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'resultado_cierre');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `tickets` ADD COLUMN `resultado_cierre` TEXT NULL AFTER `motivo_cancelacion`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'cerrado_por_id');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `tickets` ADD COLUMN `cerrado_por_id` INT NULL AFTER `resultado_cierre`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'cerrado_por_nombre');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `tickets` ADD COLUMN `cerrado_por_nombre` VARCHAR(150) NULL AFTER `cerrado_por_id`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'cerrado_en');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `tickets` ADD COLUMN `cerrado_en` DATETIME NULL AFTER `cerrado_por_nombre`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'adjuntos_esperados');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `tickets` ADD COLUMN `adjuntos_esperados` INT UNSIGNED NOT NULL DEFAULT 0 AFTER `cerrado_en`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- NULL distingue un agregado anterior todavía sin conciliar de una base de cero.
SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'minutos_base_historicos');
SET @sql = IF(@has_col = 0, 'ALTER TABLE tickets ADD COLUMN minutos_base_historicos INT UNSIGNED NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

CREATE TABLE IF NOT EXISTS `ticketera_actualizaciones` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `ticket_id` VARCHAR(20) NOT NULL,
  `operation_key` VARCHAR(64) NULL UNIQUE,
  `tipo` VARCHAR(32) NOT NULL,
  `visibilidad` ENUM('public', 'internal') NOT NULL DEFAULT 'internal',
  `autor_id` INT NOT NULL,
  `autor_nombre` VARCHAR(150) NOT NULL,
  `detalle` TEXT NULL,
  `metadata_json` JSON NULL,
  `trabajo_fecha` DATE NULL,
  `trabajo_minutos` INT UNSIGNED NOT NULL DEFAULT 0,
  `trabajo_categoria` VARCHAR(60) NULL,
  `trabajo_responsables_json` JSON NULL,
  `trabajo_imputacion` ENUM('bolsa', 'presupuesto_aparte', 'sin_cargo_uca') NOT NULL DEFAULT 'bolsa',
  `trabajo_correcciones_json` JSON NULL,
  `creado_en` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_act_ticket` (`ticket_id`, `id`),
  CONSTRAINT `fk_act_ticket` FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ticketera_adjuntos` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `ticket_id` VARCHAR(20) NOT NULL,
  `actualizacion_id` BIGINT UNSIGNED NULL,
  `visibilidad` ENUM('public', 'internal') NOT NULL DEFAULT 'public',
  `estado_carga` ENUM('confirmado', 'pendiente') NOT NULL DEFAULT 'confirmado',
  `operation_key` VARCHAR(64) NULL,
  `nombre_archivo` VARCHAR(180) NOT NULL,
  `mime_type` VARCHAR(64) NOT NULL,
  `tamano_bytes` INT UNSIGNED NOT NULL,
  `contenido` MEDIUMBLOB NOT NULL,
  `subido_por` INT NOT NULL,
  `creado_en` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_adjuntos_ticket` (`ticket_id`),
  INDEX `idx_adjuntos_op` (`ticket_id`, `operation_key`),
  CONSTRAINT `fk_adjuntos_ticket` FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ticketera_adjuntos' AND COLUMN_NAME = 'actualizacion_id');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `ticketera_adjuntos` ADD COLUMN `actualizacion_id` BIGINT UNSIGNED NULL AFTER `ticket_id`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ticketera_adjuntos' AND COLUMN_NAME = 'visibilidad');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `ticketera_adjuntos` ADD COLUMN `visibilidad` ENUM(\'public\', \'internal\') NOT NULL DEFAULT \'public\' AFTER `actualizacion_id`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ticketera_adjuntos' AND COLUMN_NAME = 'estado_carga');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `ticketera_adjuntos` ADD COLUMN `estado_carga` ENUM(\'confirmado\', \'pendiente\') NOT NULL DEFAULT \'confirmado\' AFTER `visibilidad`', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ticketera_adjuntos' AND COLUMN_NAME = 'operation_key');
SET @sql = IF(@has_col = 0, 'ALTER TABLE `ticketera_adjuntos` ADD COLUMN `operation_key` VARCHAR(64) NULL AFTER `estado_carga`, ADD INDEX `idx_adjuntos_op` (`ticket_id`, `operation_key`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

CREATE TABLE IF NOT EXISTS `ticketera_intentos` (
  `origen` CHAR(64) PRIMARY KEY,
  `ventana` BIGINT NOT NULL,
  `cantidad` INT UNSIGNED NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `ticketera_historial` (
  `evento` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `ticket_id` VARCHAR(20) NOT NULL,
  `usuario_id` INT NOT NULL,
  `accion` VARCHAR(32) NOT NULL,
  `anterior` JSON NULL,
  `posterior` JSON NULL,
  `fecha` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_historial_ticket` (`ticket_id`, `evento`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `ticketera_control` (
  `id` TINYINT PRIMARY KEY
) ENGINE=InnoDB;
INSERT IGNORE INTO `ticketera_control` (`id`) VALUES (1);

CREATE TABLE IF NOT EXISTS `ticketera_partes` (
  `ticket_id` VARCHAR(20) PRIMARY KEY,
  `registros` JSON NOT NULL,
  CONSTRAINT `fk_partes_ticket` FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Los envíos existentes ya estaban publicados, salvo reservas que aún esperan archivos.
SET @has_col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'envio_pendiente');
SET @sql = IF(@has_col = 0, 'ALTER TABLE tickets ADD COLUMN envio_pendiente TINYINT(1) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
UPDATE tickets t SET envio_pendiente = 1
WHERE @has_col = 0 AND estado = 'Pendiente de revisión' AND adjuntos_esperados >
  (SELECT COUNT(*) FROM ticketera_adjuntos a WHERE a.ticket_id = t.id AND a.actualizacion_id IS NULL AND a.estado_carga = 'confirmado');

-- Recuperar el agregado original de la auditoría si el código anterior ya sobrescribió la caché.
-- Los partes detallados siempre tienen precedencia sobre el agregado.
UPDATE tickets t SET minutos_base_historicos = CASE
  WHEN EXISTS (SELECT 1 FROM ticketera_actualizaciones a WHERE a.ticket_id = t.id AND
    (a.trabajo_minutos > 0 OR JSON_LENGTH(a.trabajo_correcciones_json) > 0))
  THEN COALESCE((SELECT ROUND(CAST(JSON_UNQUOTE(JSON_EXTRACT(h.anterior,'$.horas_consumidas')) AS DECIMAL(10,2)) * 60)
    FROM ticketera_historial h WHERE h.ticket_id = t.id COLLATE utf8mb4_unicode_ci AND h.accion IN ('add_update','correct_time')
      AND JSON_EXTRACT(h.anterior,'$.horas_consumidas') IS NOT NULL ORDER BY h.evento LIMIT 1), 0)
  ELSE ROUND(t.horas_consumidas * 60) END
WHERE t.minutos_base_historicos IS NULL;

UPDATE tickets SET categoria_original = categoria_servicio WHERE categoria_original IS NULL;
-- Un nombre anterior por sí solo no prueba que se haya revisado, resuelto o derivado el pedido.
UPDATE tickets t SET estado = 'Pendiente de revisión'
WHERE estado = 'Nuevo' AND prioridad IS NULL AND primera_respuesta_en IS NULL AND horas_consumidas = 0
  AND COALESCE(JSON_LENGTH(responsables_json),0) = 0 AND responsable IN ('Pendiente de asignación','Sin asignar')
  AND NOT EXISTS (SELECT 1 FROM ticketera_partes p WHERE p.ticket_id = t.id)
  AND NOT EXISTS (SELECT 1 FROM ticketera_actualizaciones a WHERE a.ticket_id = t.id AND a.tipo <> 'alta')
  AND NOT EXISTS (SELECT 1 FROM ticketera_historial h WHERE h.ticket_id = t.id COLLATE utf8mb4_unicode_ci AND h.accion <> 'alta');
UPDATE tickets SET estado = 'Finalizado' WHERE estado = 'Resuelto' AND cerrado_en IS NOT NULL AND TRIM(COALESCE(resultado_cierre,'')) <> '';
UPDATE tickets SET estado = 'En espera' WHERE estado = 'Esperando El Derecho' AND TRIM(COALESCE(motivo_espera,'')) <> '';
UPDATE tickets SET involucra_aws_backups = 1 WHERE estado = 'Derivado a Sistemas UCA';

-- Recuperar desarrollos con trabajo que la migración anterior rotuló como derivaciones sin evidencia de cierre.
UPDATE tickets t SET estado = 'Presupuesto aparte'
WHERE estado = 'Derivada para presupuesto' AND cerrado_en IS NULL AND TRIM(COALESCE(motivo_derivacion,'')) = ''
  AND (horas_consumidas > 0 OR EXISTS (SELECT 1 FROM ticketera_partes p WHERE p.ticket_id = t.id AND JSON_LENGTH(p.registros) > 0))
  AND NOT EXISTS (SELECT 1 FROM ticketera_actualizaciones a WHERE a.ticket_id = t.id AND a.tipo = 'derivacion');
UPDATE tickets SET imputacion_contractual = 'presupuesto_aparte' WHERE estado = 'Presupuesto aparte';
UPDATE tickets t SET estado = 'Derivada para presupuesto', encuadre = 'presupuesto_aparte'
WHERE estado = 'Presupuesto aparte' AND cerrado_en IS NOT NULL AND TRIM(COALESCE(motivo_derivacion,'')) <> ''
  AND JSON_LENGTH(areas_derivacion_json) > 0 AND horas_consumidas = 0 AND COALESCE(minutos_base_historicos,0) = 0
  AND NOT EXISTS (SELECT 1 FROM ticketera_partes p WHERE p.ticket_id = t.id AND JSON_LENGTH(p.registros) > 0)
  AND NOT EXISTS (SELECT 1 FROM ticketera_actualizaciones a WHERE a.ticket_id = t.id AND a.trabajo_minutos > 0);
