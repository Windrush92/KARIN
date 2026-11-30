// Aplicar la preferencia de tema antes del primer render.
(function () {
  try {
    var savedScheme = localStorage.getItem('color-scheme');
    var effective = savedScheme || 'light';
    document.querySelector('meta[name="color-scheme"]').content = effective;
    if (effective === 'dark' || effective === 'light') {
      document.documentElement.setAttribute('data-theme', effective);
    }
  } catch (e) {}
})();

/**
 * Configuración centralizada — Ticketera de Mantenimiento El Derecho (UCA)
 */
window.UCA_TICKETERA_CONFIG = {
  brand: {
    providerName: 'KARÍN',
    portalTitle: 'TICKETERA EL DERECHO',
    clientName: 'El Derecho · UCA',
    clientFullName: 'Pontificia Universidad Católica Argentina — El Derecho',
    karinLogoLightUrl: 'https://assets.zyrosite.com/cdn-cgi/image/format=auto,w=375,fit=crop,q=95/mv0lGExe8ySg27l9/mesa-de-trabajo-1-AoP487wzX7uWODk9.png',
    karinLogoDarkUrl: 'assets/karin-oscuro.png',
    karinFaviconUrl: 'https://assets.zyrosite.com/cdn-cgi/image/format=auto,w=32,h=32,fit=crop,f=png/mv0lGExe8ySg27l9/favicon-karin-AR0VG83LXwT9lnw8.png',
    ucaLogoPath: 'assets/logo-uca.png'
  },

  demoStartMonth: '2026-10',
  auth: {
    loginEndpoint: 'api/login.php',
    ticketsEndpoint: 'api/tickets.php',
    attachmentsEndpoint: 'api/adjuntos.php',
    balanceEndpoint: 'api/bolsa.php'
  },

  attachments: {
    maxFiles: 5,
    maxBytesPerFile: 5 * 1024 * 1024,
    allowedCreationMimes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
    allowedUpdateMimes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf']
  },

  contract: {
    monthlyHoursIncluded: 30,
    maxCarryoverHours: 30,
    carryoverConsumedFirst: true,
    monthlyFeeArs: 1600000,
    hourlyReferenceArs: 53333.33,
    contractDurationMonths: 12,
    storageKeys: {
      tickets: 'uca_elderecho_tickets_v2',
      carryoverByMonth: 'uca_elderecho_carryover_v2',
      balanceAdjustments: 'uca_elderecho_balance_adjustments_v2',
      areaCatalog: 'uca_elderecho_area_catalog_v2',
      demoRole: 'uca_elderecho_demo_role_v2',
      theme: 'color-scheme'
    }
  },

  /**
   * 5 áreas de atención visibles en el formulario, gestión y reporte mensual
   */
  serviceCategories: [
    {
      id: 'gestion_soporte',
      label: 'Gestión y soporte',
      fullName: 'Gestión y soporte',
      description: 'Atención y seguimiento de consultas, solicitudes e inconvenientes con la plataforma.',
      icon: 'headset'
    },
    {
      id: 'diseno_navegacion',
      label: 'Diseño y navegación',
      fullName: 'Diseño y navegación',
      description: 'Inconvenientes con la visualización, los botones y la navegación entre secciones.',
      icon: 'window'
    },
    {
      id: 'busquedas',
      label: 'Búsquedas',
      fullName: 'Búsquedas',
      description: 'Inconvenientes con las búsquedas, los filtros y los resultados al consultar documentos.',
      icon: 'search'
    },
    {
      id: 'pagos_accesos',
      label: 'Pagos y accesos',
      fullName: 'Pagos y accesos',
      description: 'Consultas e inconvenientes con pagos, suscripciones y acceso a la plataforma.',
      icon: 'link'
    },
    {
      id: 'informes_actividad',
      label: 'Informes y actividad',
      fullName: 'Informes y actividad',
      description: 'Solicitudes de informes sobre el uso de la plataforma, los ingresos de usuarios y la actividad registrada.',
      icon: 'bars'
    }
  ],

  /**
   * Compatibilidad con registros históricos cargados con identificadores anteriores
   */
  legacyCategoryMap: {
    ux_ui_menor: 'diseno_navegacion',
    buscador_documental: 'busquedas',
    integraciones_operativas: 'pagos_accesos',
    monitoreo_rendimiento: 'informes_actividad',
    tecnico_seguridad: 'gestion_soporte',
    infra_aws_uca: 'gestion_soporte'
  },

  /**
   * Catálogo inicial de áreas responsables / derivación (extensible desde el drawer)
   */
  baseResponsibleAreas: [
    'Karín',
    'Sistemas UCA',
    'Biblioteca'
  ],

  priorities: [
    {
      id: 'critica',
      label: 'Crítica',
      sla: '2 h hábiles',
      example: 'Plataforma caída / usuarios no pueden ingresar',
      badgeClass: 'prio-critica'
    },
    {
      id: 'alta',
      label: 'Alta',
      sla: '4 h hábiles',
      example: 'Pagos, suscripciones o buscador con falla importante',
      badgeClass: 'prio-alta'
    },
    {
      id: 'normal',
      label: 'Normal',
      sla: '1 día hábil',
      example: 'Error sin bloqueo operativo',
      badgeClass: 'prio-normal'
    },
    {
      id: 'baja',
      label: 'Baja',
      sla: '2 días hábiles',
      example: 'Ajustes de diseño o navegación',
      badgeClass: 'prio-baja'
    }
  ],

  statuses: [
    { id: 'Pendiente de revisión', badgeClass: 'status-pendiente' },
    { id: 'En ejecución', badgeClass: 'status-ejecucion' },
    { id: 'En espera', badgeClass: 'status-espera' },
    { id: 'Finalizado', badgeClass: 'status-finalizado' },
    { id: 'Cancelado', badgeClass: 'status-cancelado' },
    { id: 'Derivada para presupuesto', badgeClass: 'status-derivada' }
  ],

  seedCarryoverByMonth: {
    '2026-10': 0
  },

  seedTickets: [
    {
      id: 'ED-001',
      title: 'Documentos recientes no aparecen en el filtro por tribunal',
      category: 'busquedas',
      originalCategory: 'busquedas',
      priority: 'alta',
      status: 'En ejecución',
      scopeFrame: 'mantenimiento',
      requesterName: 'María González',
      requesterEmail: 'maria.gonzalez@elderecho.uca.edu.ar',
      description: 'Al filtrar los fallos cargados en las últimas 48 horas por cámara comercial, algunos documentos no aparecen en los resultados del buscador.',
      responsibles: ['Karín', 'Sistemas UCA'],
      derivationAreas: [],
      derivationReason: '',
      waitingReason: '',
      cancellationReason: '',
      closureResult: '',
      closedBy: '',
      closedAt: '',
      involvesAwsOrBackups: true,
      billingMode: 'bolsa',
      separateQuoteRef: '',
      billingMonth: '2026-11',
      createdAt: '2026-11-25T09:00',
      firstResponseAt: '2026-11-25T10:00',
      attachments: [],
      timeline: [
        {
          id: 104,
          type: 'actualizacion',
          visibility: 'internal',
          authorName: 'Karín',
          text: 'Coordinar la validación con Sistemas UCA.',
          createdAt: '2026-11-25T12:00',
          attachments: []
        },
        {
          id: 103,
          type: 'actualizacion',
          visibility: 'public',
          authorName: 'Karín',
          text: 'Aplicamos una corrección y estamos verificando los resultados.',
          createdAt: '2026-11-25T11:45',
          workDate: '2026-11-25',
          durationMinutes: 75,
          workCategory: 'busquedas',
          workResponsibles: ['Karín', 'Sistemas UCA'],
          workBillingMode: 'bolsa',
          corrections: [],
          attachments: []
        },
        {
          id: 102,
          type: 'actualizacion',
          visibility: 'public',
          authorName: 'Karín',
          text: 'Revisamos el filtro y detectamos el origen del problema.',
          createdAt: '2026-11-25T10:00',
          workDate: '2026-11-25',
          durationMinutes: 45,
          workCategory: 'busquedas',
          workResponsibles: ['Karín', 'Sistemas UCA'],
          workBillingMode: 'bolsa',
          corrections: [],
          attachments: []
        },
        {
          id: 101,
          type: 'inicio',
          visibility: 'public',
          authorName: 'Karín',
          text: 'El equipo de soporte inició la atención dentro del mantenimiento.',
          metadata: { estado: 'En ejecución', prioridad: 'alta', responsables: ['Karín', 'Sistemas UCA'] },
          createdAt: '2026-11-25T09:15',
          attachments: []
        },
        {
          id: 100,
          type: 'alta',
          visibility: 'public',
          authorName: 'María González',
          text: 'María González envió la solicitud.',
          metadata: { estadoInicial: 'Pendiente de revisión' },
          createdAt: '2026-11-25T09:00',
          attachments: []
        }
      ]
    },
    {
      id: 'ED-002',
      title: 'Error al descargar fallos en PDF',
      category: 'gestion_soporte',
      originalCategory: 'gestion_soporte',
      priority: null,
      status: 'Pendiente de revisión',
      scopeFrame: null,
      requesterName: 'Leonardo Pérez',
      requesterEmail: 'leonardo.perez@elderecho.uca.edu.ar',
      description: 'Al intentar descargar un fallo desde la vista de jurisprudencia, se muestra un error 500 y no se genera el archivo PDF.',
      responsibles: [],
      derivationAreas: [],
      derivationReason: '',
      waitingReason: '',
      cancellationReason: '',
      closureResult: '',
      closedBy: '',
      closedAt: '',
      involvesAwsOrBackups: false,
      billingMode: 'bolsa',
      separateQuoteRef: '',
      billingMonth: '2026-11',
      createdAt: '2026-11-24T16:32',
      firstResponseAt: '',
      attachments: [],
      timeline: [
        {
          id: 200,
          type: 'alta',
          visibility: 'public',
          authorName: 'Leonardo Pérez',
          text: 'Leonardo Pérez envió la solicitud.',
          metadata: { estadoInicial: 'Pendiente de revisión' },
          createdAt: '2026-11-24T16:32',
          attachments: []
        }
      ]
    },
    {
      id: 'ED-003',
      title: 'Ajuste de textos y espaciado en mensajes de renovación',
      category: 'diseno_navegacion',
      originalCategory: 'diseno_navegacion',
      priority: 'baja',
      status: 'Finalizado',
      scopeFrame: 'mantenimiento',
      requesterName: 'Ana Ruiz',
      requesterEmail: 'ana.ruiz@elderecho.uca.edu.ar',
      description: 'Actualizar el texto informativo de vencimiento y ajustar el espaciado del botón de confirmación en la pantalla actual de cuenta.',
      responsibles: ['Karín'],
      derivationAreas: [],
      derivationReason: '',
      waitingReason: '',
      cancellationReason: '',
      closureResult: 'Se actualizaron los textos de renovación y se ajustó el contraste y espaciado en escritorio y móvil.',
      closedBy: 'Karín',
      closedAt: '2026-11-08T17:30',
      involvesAwsOrBackups: false,
      billingMode: 'bolsa',
      separateQuoteRef: '',
      billingMonth: '2026-11',
      createdAt: '2026-11-06T14:10',
      firstResponseAt: '2026-11-07T10:00',
      attachments: [],
      timeline: [
        {
          id: 303,
          type: 'finalizacion',
          visibility: 'public',
          authorName: 'Karín',
          text: 'Se actualizaron los textos de renovación y se ajustó el contraste y espaciado en escritorio y móvil.',
          createdAt: '2026-11-08T17:30',
          attachments: []
        },
        {
          id: 302,
          type: 'actualizacion',
          visibility: 'public',
          authorName: 'Karín',
          text: 'Ajustes aplicados sobre la vista de renovación y validados en desktop y móvil.',
          createdAt: '2026-11-07T10:00',
          workDate: '2026-11-07',
          durationMinutes: 120,
          workCategory: 'diseno_navegacion',
          workResponsibles: ['Karín'],
          workBillingMode: 'bolsa',
          corrections: [],
          attachments: []
        },
        {
          id: 301,
          type: 'inicio',
          visibility: 'public',
          authorName: 'Karín',
          text: 'El equipo de soporte inició la atención dentro del mantenimiento.',
          metadata: { estado: 'En ejecución', prioridad: 'baja', responsables: ['Karín'] },
          createdAt: '2026-11-06T15:00',
          attachments: []
        },
        {
          id: 300,
          type: 'alta',
          visibility: 'public',
          authorName: 'Ana Ruiz',
          text: 'Ana Ruiz envió la solicitud.',
          metadata: { estadoInicial: 'Pendiente de revisión' },
          createdAt: '2026-11-06T14:10',
          attachments: []
        }
      ]
    },
    {
      id: 'ED-004',
      title: 'Resúmenes de fallos con inteligencia artificial',
      category: 'busquedas',
      originalCategory: 'busquedas',
      priority: null,
      status: 'Derivada para presupuesto',
      scopeFrame: 'presupuesto_aparte',
      requesterName: 'Dirección El Derecho',
      requesterEmail: 'direccion@elderecho.uca.edu.ar',
      description: 'Solicitamos incorporar una función que genere un resumen automático de cada fallo mediante inteligencia artificial.',
      responsibles: [],
      derivationAreas: ['Karín'],
      derivationReason: 'La funcionalidad solicitada requiere un desarrollo adicional y una evaluación de alcance y presupuesto.',
      waitingReason: '',
      cancellationReason: '',
      closureResult: '',
      closedBy: 'Karín',
      closedAt: '2026-11-13T10:30',
      involvesAwsOrBackups: false,
      billingMode: 'presupuesto_aparte',
      separateQuoteRef: '',
      billingMonth: '2026-11',
      createdAt: '2026-11-12T16:00',
      firstResponseAt: '2026-11-13T10:30',
      attachments: [],
      timeline: [
        {
          id: 401,
          type: 'derivacion',
          visibility: 'public',
          authorName: 'Karín',
          text: 'La funcionalidad solicitada requiere un desarrollo adicional y una evaluación de alcance y presupuesto.',
          metadata: { areasDerivacion: ['Karín'] },
          createdAt: '2026-11-13T10:30',
          attachments: []
        },
        {
          id: 400,
          type: 'alta',
          visibility: 'public',
          authorName: 'Dirección El Derecho',
          text: 'Dirección El Derecho envió la solicitud.',
          metadata: { estadoInicial: 'Pendiente de revisión' },
          createdAt: '2026-11-12T16:00',
          attachments: []
        }
      ]
    },
    {
      id: 'ED-000',
      title: 'Mantenimiento preventivo y reindexación documental de octubre',
      category: 'busquedas',
      originalCategory: 'busquedas',
      priority: 'normal',
      status: 'Finalizado',
      scopeFrame: 'mantenimiento',
      requesterName: 'Mesa Operativa El Derecho',
      requesterEmail: 'operaciones@elderecho.uca.edu.ar',
      description: 'Control mensual de indexación en Elasticsearch, actualizaciones de WordPress y monitoreo preventivo de octubre.',
      responsibles: ['Karín'],
      derivationAreas: [],
      derivationReason: '',
      waitingReason: '',
      cancellationReason: '',
      closureResult: 'Mantenimiento preventivo de octubre completado sin incidencias pendientes.',
      closedBy: 'Karín',
      closedAt: '2026-10-28T18:00',
      involvesAwsOrBackups: false,
      billingMode: 'bolsa',
      separateQuoteRef: '',
      billingMonth: '2026-10',
      createdAt: '2026-10-05T09:30',
      firstResponseAt: '2026-10-05T11:00',
      attachments: [],
      timeline: [
        {
          id: 502,
          type: 'finalizacion',
          visibility: 'public',
          authorName: 'Karín',
          text: 'Mantenimiento preventivo de octubre completado sin incidencias pendientes.',
          createdAt: '2026-10-28T18:00',
          attachments: []
        },
        {
          id: 501,
          type: 'actualizacion',
          visibility: 'public',
          authorName: 'Karín',
          text: 'Actualizaciones de seguridad, revisión de índices Elasticsearch y optimización de consultas.',
          createdAt: '2026-10-20T16:00',
          workDate: '2026-10-20',
          durationMinutes: 900,
          workCategory: 'busquedas',
          workResponsibles: ['Karín'],
          workBillingMode: 'bolsa',
          corrections: [],
          attachments: []
        },
        {
          id: 500,
          type: 'alta',
          visibility: 'public',
          authorName: 'Mesa Operativa El Derecho',
          text: 'Mesa Operativa El Derecho envió la solicitud.',
          metadata: { estadoInicial: 'Pendiente de revisión' },
          createdAt: '2026-10-05T09:30',
          attachments: []
        }
      ]
    }
  ]
};
