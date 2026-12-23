const REQUEST_STATUSES = Object.freeze([
  Object.freeze({
    id: 'PENDING_REVIEW',
    label: 'En revisión',
    description:
      'La solicitud fue radicada y el equipo de Mindora aún debe revisarla. El bot muestra «En revisión» y no asigna cita automáticamente.',
    notification:
      'Tu solicitud{radicado} está en revisión por nuestro equipo. Te escribiremos cuando tengamos novedades.'
  }),
  Object.freeze({
    id: 'CONTEXT_RECEIVED',
    label: 'Contexto recibido',
    description:
      'Mindora ya recibió el contexto de la solicitud. El bot muestra «Contexto recibido»; la solicitud sigue pendiente de aprobación y agendamiento.',
    notification:
      'Recibimos el contexto de tu solicitud{radicado}. Nuestro equipo continúa revisándola y te escribiremos cuando tengamos novedades.'
  }),
  Object.freeze({
    id: 'APPROVED',
    label: 'Aprobada',
    description:
      'La solicitud quedó aprobada. El bot muestra «Aprobada» y mantiene disponibles las opciones de consultar la solicitud, cita y pagos, y actualizar datos.',
    notification:
      'Tu solicitud{radicado} fue aprobada. Puedes consultar tu solicitud y tu cita desde el menú principal.'
  }),
  Object.freeze({
    id: 'REJECTED',
    label: 'Rechazada',
    description:
      'La solicitud quedó rechazada. El bot muestra «Rechazada» y el usuario aún puede consultar o actualizar sus datos desde el menú.',
    notification:
      'Tu solicitud{radicado} fue rechazada. Si tienes dudas o deseas actualizar tus datos, puedes hacerlo desde el menú principal.'
  })
]);

const REQUEST_STATUS_LABELS = Object.freeze(
  Object.fromEntries(REQUEST_STATUSES.map(({ id, label }) => [id, label]))
);

function isValidRequestStatus(status) {
  return REQUEST_STATUSES.some(({ id }) => id === status);
}

function buildRequestStatusMessage(user, status) {
  const metadata = REQUEST_STATUSES.find(({ id }) => id === status);
  if (!metadata) return null;

  const name = String(user?.name ?? '').trim();
  const requestId = String(user?.request?.id ?? '').trim();
  const radicado = requestId ? ` (radicado ${requestId})` : '';
  const greeting = name ? `Hola, ${name}.` : 'Hola.';
  const body = metadata.notification.replace('{radicado}', radicado);

  return `${greeting}\n\n${body}`;
}

export {
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  isValidRequestStatus,
  buildRequestStatusMessage
};
