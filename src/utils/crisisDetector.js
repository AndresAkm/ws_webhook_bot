import { isWithinBusinessHours, BUSINESS_HOURS_LABEL } from './businessHours.js';

const CRISIS_PATTERNS = [
  /suicid/,
  /quitarme la vida/,
  /quiero morir/,
  /no quiero vivir/,
  /no quiero seguir viviendo/,
  /acabar con (mi vida|todo)/,
  /autolesi/,
  /cortarme/,
  /lastimarme/,
  /matarme/,
  /desaparecer para siempre/
];

export const CRISIS_ALERTS = Object.freeze({
  IN_HOURS: '[alert] CRISIS DETECTED - IN HOURS',
  OUT_OF_HOURS: '[alert] CRISIS DETECTED - OUT OF HOURS'
});

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isCrisisMessage(text) {
  const normalized = normalize(text);
  if (!normalized) return false;
  return CRISIS_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function getCrisisMode(date = new Date()) {
  const withinHours = isWithinBusinessHours(date);
  return {
    withinHours,
    alertLog: withinHours ? CRISIS_ALERTS.IN_HOURS : CRISIS_ALERTS.OUT_OF_HOURS
  };
}

export function buildCrisisResponse(withinHours) {
  if (withinHours) {
    return (
      'Gracias por confiarnos lo que sientes. Tu bienestar es lo más importante.\n\n' +
      'En este momento hay un miembro del equipo de Mindora disponible y vamos a contactarte lo antes posible.\n\n' +
      'Si sientes que estás en peligro inmediato, por favor llama ahora al 123 (líneas de emergencia en Colombia) ' +
      'o a la Línea 106 de atención en salud mental. No estás solo/a.'
    );
  }

  return (
    'Gracias por confiarnos lo que sientes. Tu bienestar es lo más importante.\n\n' +
    `Nuestro horario de atención es ${BUSINESS_HOURS_LABEL}. ` +
    'Tu mensaje quedó registrado como prioritario y el equipo lo revisará al abrir.\n\n' +
    'Si sientes que estás en peligro inmediato, por favor no esperes: llama ahora al 123 ' +
    '(líneas de emergencia en Colombia, disponibles 24 horas) o a la Línea 106 de atención en salud mental ' +
    '(disponible 24 horas).'
  );
}
