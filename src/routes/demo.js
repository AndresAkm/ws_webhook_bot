import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config } from '../config/env.js';
import { readDatabase } from '../store/jsonDb.js';
import { TEST_NUMBERS } from '../store/mockHub.js';
import {
  normalizePhone,
  parseB2BPatientInput,
  registerAndNotifyB2BPatient,
  validateB2BPhone
} from '../services/b2bRegistration.js';
import { redactString } from '../utils/redact.js';

const router = express.Router();
const DEMO_ASSETS_DIR = fileURLToPath(new URL('../../public/demo-assets/', import.meta.url));

const DEMO_PAGES = Object.freeze({
  home: fileURLToPath(new URL('../../public/demo/index.html', import.meta.url)),
  empresas: fileURLToPath(new URL('../../public/demo/empresas.html', import.meta.url)),
  particulares: fileURLToPath(new URL('../../public/demo/particulares.html', import.meta.url)),
  pruebas: fileURLToPath(new URL('../../public/demo/pruebas.html', import.meta.url))
});

const TEST_NUMBER_CASES = Object.freeze([
  {
    key: 'unProceso',
    label: 'Paciente activo · 1 proceso',
    description: 'Colaborador con convenio, cupo disponible y cita pendiente de pago.'
  },
  {
    key: 'dosProcesosSimultaneos',
    label: 'Paciente activo · 2 procesos en paralelo',
    description: 'Un proceso colaborador y otro particular; muestra selector de proceso.'
  },
  {
    key: 'b2bEnLista',
    label: 'Empleado B2B en lista de espera',
    description: 'Convenio empresarial activo sin proceso creado todavía.'
  },
  {
    key: 'cupoEnCero',
    label: 'Colaborador con cupo agotado',
    description: 'Permite continuar como particular al intentar agendar.'
  },
  {
    key: 'usuarioNuevoB2C',
    label: 'Usuario nuevo B2C',
    description: 'Sin registro previo; el bot pregunta por empresa o cuenta propia.'
  },
  {
    key: 'crisis',
    label: 'Mensaje de crisis',
    description: 'Cualquier número con mensaje de crisis (por ejemplo "quiero morir").'
  }
]);

function getDemoToken(req) {
  const headerToken = req.get('x-admin-token');
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
  if (typeof req.query.token === 'string' && req.query.token.trim()) return req.query.token.trim();
  if (typeof req.body?.token === 'string' && req.body.token.trim()) return req.body.token.trim();
  return '';
}

function isAuthorized(req) {
  if (!config.adminToken) return config.isDevelopment;

  const supplied = Buffer.from(getDemoToken(req), 'utf8');
  const expected = Buffer.from(config.adminToken, 'utf8');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function requireDemoAuth(req, res, next) {
  res.set('Cache-Control', 'no-store');
  if (isAuthorized(req)) return next();

  const error = config.adminToken
    ? 'Token de administración inválido. Revisa ADMIN_TOKEN.'
    : 'El hub de pruebas está deshabilitado en producción. Configura ADMIN_TOKEN para usarlo.';
  return res.status(403).json({ error });
}

function serializePatient(db, user) {
  const waId = normalizePhone(user.waId);
  return {
    waId,
    name: user.name ?? null,
    company: user.company ?? user.b2b?.company ?? null,
    email: user.correo ?? user.b2b?.correo ?? null,
    userType: user.userType ?? null,
    registeredAt: user.b2b?.registeredAt ?? null,
    initialMessage: user.b2b?.initialMessage ?? null,
    sessionState: db.sessions?.[waId]?.state ?? null
  };
}

router.use('/assets', express.static(DEMO_ASSETS_DIR, { maxAge: 0 }));

router.get('/', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(DEMO_PAGES.home);
});

router.get('/empresas', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(DEMO_PAGES.empresas);
});

router.get('/particulares', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(DEMO_PAGES.particulares);
});

router.get('/pruebas', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(DEMO_PAGES.pruebas);
});

router.get('/api/config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    botNumber: config.whatsappBotNumber,
    template: config.whatsappTemplateB2bInit
  });
});

router.get('/api/test-numbers', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const numbers = TEST_NUMBER_CASES.map((item) => ({
    key: item.key,
    label: item.label,
    description: item.description,
    waId: TEST_NUMBERS[item.key] ?? null
  }));
  res.json({ numbers });
});

router.get('/api/b2b', requireDemoAuth, (req, res) => {
  const db = readDatabase();
  const users = (db.users ?? [])
    .filter(
      (user) =>
        user.userType === 'b2b_waitlist' || user.b2b?.registrationSource === 'company_form'
    )
    .map((user) => serializePatient(db, user))
    .sort((a, b) => String(b.registeredAt ?? '').localeCompare(String(a.registeredAt ?? '')));

  res.json({ template: config.whatsappTemplateB2bInit, users });
});

router.post('/api/b2b-register', requireDemoAuth, async (req, res) => {
  const input = parseB2BPatientInput(req.body ?? {});

  if (!validateB2BPhone(input.telefono)) {
    return res.status(400).json({ error: 'Teléfono inválido (10 a 15 dígitos con indicativo).' });
  }
  if (!input.nombre_completo) {
    return res.status(400).json({ error: 'El nombre completo del paciente es obligatorio.' });
  }
  if (!input.empresa) {
    return res.status(400).json({ error: 'La empresa es obligatoria.' });
  }

  try {
    const result = await registerAndNotifyB2BPatient(input);
    return res.status(result.sent ? 200 : 202).json({
      ...result,
      patient: {
        telefono: input.telefono,
        nombre_completo: input.nombre_completo,
        empresa: input.empresa,
        correo: input.correo
      }
    });
  } catch (error) {
    console.error('[demo] No se pudo registrar el paciente de convenio', {
      waId: input.telefono,
      message: redactString(error?.message ?? String(error))
    });
    return res.status(500).json({ error: 'No se pudo registrar el paciente. Inténtalo de nuevo.' });
  }
});

export default router;
