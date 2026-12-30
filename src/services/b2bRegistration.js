import { config } from '../config/env.js';
import { sendTemplateMessage } from './whatsapp.js';
import {
  ensureB2BWaitlistEntry,
  recordB2BInitialMessage
} from '../store/mockHub.js';
import { redactString } from '../utils/redact.js';

export function normalizePhone(value) {
  return String(value ?? '').replace(/\D/g, '');
}

export function parseB2BPatientInput(body = {}) {
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const asText = (value) => (typeof value === 'string' ? value.trim() : null);

  return {
    telefono: normalizePhone(source.telefono ?? source.waId ?? source.phone),
    nombre_completo: asText(source.nombre_completo ?? source.nombre) || null,
    empresa: asText(source.empresa) || null,
    company_id: asText(source.company_id) || null,
    correo: asText(source.correo ?? source.email) || null
  };
}

export function validateB2BPhone(telefono) {
  return /^\d{10,15}$/.test(String(telefono ?? ''));
}

// Registra al paciente de convenio en la "tabla" local (mock de DB de Mindora)
// y dispara el mensaje inicial por WhatsApp con la plantilla Utility aprobada.
export async function registerAndNotifyB2BPatient(input) {
  const { telefono, nombre_completo, empresa, company_id, correo } = input;

  ensureB2BWaitlistEntry({
    telefono,
    nombre_completo,
    empresa,
    company_id,
    correo
  });

  const templateName = config.whatsappTemplateB2bInit;
  const attemptedAt = new Date().toISOString();

  try {
    const result = await sendTemplateMessage(
      telefono,
      templateName,
      config.whatsappTemplateLang,
      [nombre_completo ?? 'hola', empresa ?? 'tu empresa']
    );
    const messageId = result?.messages?.[0]?.id ?? null;

    recordB2BInitialMessage(telefono, {
      sent: true,
      template: templateName,
      sentAt: attemptedAt,
      messageId
    });

    return {
      ok: true,
      sent: true,
      template: templateName,
      messageId
    };
  } catch (error) {
    // Fallback: if the template is not approved yet in Meta, keep a log for
    // operations instead of crashing the registration flow.
    console.warn('[b2b] No se pudo enviar la plantilla inicial; fallback registrado', {
      template: templateName,
      waId: telefono,
      code: error?.code,
      status: error?.status,
      message: redactString(error?.message ?? String(error))
    });
    console.log(
      `[b2b] FALLBACK B2B INIT -> ${telefono}: plantilla "${templateName}" no disponible/aprobada en Meta.`
    );

    recordB2BInitialMessage(telefono, {
      sent: false,
      template: templateName,
      sentAt: attemptedAt,
      errorCode: error?.code ?? null
    });

    return {
      ok: true,
      sent: false,
      template: templateName,
      fallbackLogged: true,
      warning:
        'La plantilla no está aprobada o el envío falló. Se registró el fallback en logs para operación.'
    };
  }
}
