import {
  isAdultBirthDate,
  isValidBirthDate,
  isValidDocumentNumber,
  isValidEmail,
  isValidFullName,
  isValidPhone
} from '../utils/validators.js';

export const PERSONAL_DATA_OPTIONS = Object.freeze({
  TIPOS_DOCUMENTO: Object.freeze(['Cédula', 'Cédula de Extranjería', 'Pasaporte']),
  GENEROS: Object.freeze(['Femenino', 'Masculino', 'No binario', 'Otro', 'Prefiero no decir']),
  PAISES: Object.freeze([
    'Colombia',
    'Venezuela',
    'Ecuador',
    'Perú',
    'México',
    'Argentina',
    'Chile',
    'Estados Unidos',
    'España',
    'Canadá'
  ])
});

function asText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function isMinorTherapy(terapiaId, terapia) {
  const source = `${terapiaId ?? ''} ${terapia ?? ''}`;
  return /ninos|adolescentes|niños/i.test(source.normalize('NFC'));
}

export function datosDeLabel(esNinosAdolescentes) {
  return esNinosAdolescentes ? 'Acompañante o pariente' : 'Persona titular';
}

/**
 * Validates the personal data block of the private web form.
 * Never includes the rejected values in the returned errors.
 */
export function validatePersonalData(personal, { requireAdult = false } = {}) {
  const data = personal && typeof personal === 'object' && !Array.isArray(personal)
    ? personal
    : {};
  const errors = {};

  const nombre = asText(data.nombre_completo);
  if (!isValidFullName(nombre)) {
    errors.nombre_completo = 'Escribe nombres y apellidos (solo letras y espacios).';
  }

  const tipoDocumento = asText(data.tipo_documento);
  if (!PERSONAL_DATA_OPTIONS.TIPOS_DOCUMENTO.includes(tipoDocumento)) {
    errors.tipo_documento = 'Selecciona un tipo de documento válido.';
  }

  const numeroDocumento = asText(data.numero_documento);
  if (!isValidDocumentNumber(numeroDocumento, tipoDocumento)) {
    errors.numero_documento =
      tipoDocumento === 'Pasaporte'
        ? 'El pasaporte debe tener entre 5 y 15 caracteres alfanuméricos.'
        : 'El número de documento debe tener entre 6 y 10 dígitos.';
  }

  const fechaNacimiento = asText(data.fecha_nacimiento);
  const validDate = requireAdult
    ? isAdultBirthDate(fechaNacimiento)
    : isValidBirthDate(fechaNacimiento);
  if (!validDate) {
    errors.fecha_nacimiento = requireAdult
      ? 'Fecha inválida (DD/MM/AAAA). El acompañante o pariente debe ser mayor de edad.'
      : 'Fecha inválida (DD/MM/AAAA). Revisa que sea una fecha real y no futura.';
  }

  const genero = asText(data.genero);
  if (!PERSONAL_DATA_OPTIONS.GENEROS.includes(genero)) {
    errors.genero = 'Selecciona una opción válida.';
  }

  const celular = asText(data.celular);
  if (!isValidPhone(celular)) {
    errors.celular = 'Escribe un número de celular válido (10 a 15 dígitos).';
  }

  const correo = asText(data.correo);
  if (!isValidEmail(correo)) {
    errors.correo = 'Escribe un correo electrónico válido.';
  }

  const pais = asText(data.pais);
  if (!PERSONAL_DATA_OPTIONS.PAISES.includes(pais)) {
    errors.pais = 'Selecciona un país válido.';
  }

  const valid = Object.keys(errors).length === 0;
  const normalized = valid
    ? {
        nombre_completo: nombre.normalize('NFC').replace(/\s+/g, ' '),
        tipo_documento: tipoDocumento,
        numero_documento: numeroDocumento,
        fecha_nacimiento: fechaNacimiento,
        genero,
        celular,
        correo,
        pais
      }
    : null;

  return { valid, errors, data: normalized };
}
