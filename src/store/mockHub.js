// Mock local de Mindora Hub (Supabase/PostgreSQL).
// Modela patients[] y b2bWaitlist[] con la estructura real acordada.
// En producción estas funciones se reemplazan por consultas a Supabase.

import { readDatabase, updateDatabase } from './jsonDb.js';

function normalizeWaId(waId) {
  return String(waId ?? '').replace(/\D/g, '');
}

const patients = [
  // 1 proceso activo (colaborador con cupo disponible)
  {
    id: 'pat_001',
    telefono: '573001112233',
    nombre_completo: 'Laura Martínez',
    tipo_paciente: 'colaborador',
    company_id: 'cmp_demo',
    empresa: 'Empresa Demo S.A.S.',
    therapist_id: 'thr_001',
    tipo_terapia: 'Terapia Individual',
    modalidad: 'Virtual',
    estado_proceso: 'activo',
    citas_autorizadas: 12,
    tipo_cuota: 'convenio',
    ejecutadas_periodo: 3,
    ejecutadas_total: 5,
    periodo_label: 'Diciembre 2026',
    valor_cita: 150000
  },
  // 2 procesos activos en paralelo: colaborador + particular
  {
    id: 'pat_002_colab',
    telefono: '573002223344',
    nombre_completo: 'Andrés Ramírez',
    tipo_paciente: 'colaborador',
    company_id: 'cmp_demo',
    empresa: 'Empresa Demo S.A.S.',
    therapist_id: 'thr_001',
    tipo_terapia: 'Terapia Individual',
    modalidad: 'Virtual',
    estado_proceso: 'activo',
    citas_autorizadas: 12,
    tipo_cuota: 'convenio',
    ejecutadas_periodo: 2,
    ejecutadas_total: 4,
    periodo_label: 'Diciembre 2026',
    valor_cita: 150000
  },
  {
    id: 'pat_002_part',
    telefono: '573002223344',
    nombre_completo: 'Andrés Ramírez',
    tipo_paciente: 'particular',
    company_id: null,
    empresa: null,
    therapist_id: 'thr_002',
    tipo_terapia: 'Terapia Individual',
    modalidad: 'Virtual',
    estado_proceso: 'activo',
    citas_autorizadas: 4,
    tipo_cuota: 'particular',
    ejecutadas_periodo: 1,
    ejecutadas_total: 1,
    periodo_label: 'Diciembre 2026',
    valor_cita: 150000
  },
  // 1 proceso colaborador con cupo agotado (restantes === 0)
  {
    id: 'pat_003',
    telefono: '573007778899',
    nombre_completo: 'Mariana López',
    tipo_paciente: 'colaborador',
    company_id: 'cmp_demo',
    empresa: 'Empresa Demo S.A.S.',
    therapist_id: 'thr_003',
    tipo_terapia: 'Terapia Individual',
    modalidad: 'Presencial',
    estado_proceso: 'activo',
    citas_autorizadas: 8,
    tipo_cuota: 'convenio',
    ejecutadas_periodo: 8,
    ejecutadas_total: 12,
    periodo_label: 'Diciembre 2026',
    valor_cita: 150000
  }
];

const b2bWaitlist = [
  // Empleado B2B en lista de espera (primera vez)
  {
    id: 'b2b_001',
    telefono: '573004445566',
    nombre_completo: 'Carlos Gómez',
    company_id: 'cmp_demo',
    empresa: 'Empresa Demo S.A.S.',
    correo: 'carlos.gomez@empresademo.example',
    estado: 'en_espera',
    creado_en: '2026-12-01T10:00:00.000Z'
  }
];

export const TEST_NUMBERS = Object.freeze({
  unProceso: '573001112233',
  dosProcesosSimultaneos: '573002223344',
  b2bEnLista: '573004445566',
  cupoEnCero: '573007778899',
  usuarioNuevoB2C: '573232273483',
  crisis: 'cualquier número con mensaje de crisis'
});

function clonePatient(patient) {
  return patient ? { ...patient } : null;
}

export function findPatientsByPhone(waId) {
  const normalized = normalizeWaId(waId);
  if (!normalized) return [];

  return patients
    .filter((patient) => normalizeWaId(patient.telefono) === normalized)
    .map((patient) => clonePatient(patient));
}

export function findPatientById(patientId) {
  const patient = patients.find((item) => item.id === patientId);
  return clonePatient(patient);
}

export function findB2BWaitlistByPhone(waId) {
  const normalized = normalizeWaId(waId);
  if (!normalized) return null;

  const entry = b2bWaitlist.find((item) => normalizeWaId(item.telefono) === normalized);
  if (entry) return { ...entry };

  // Registered from the company form and persisted in data/db.json.
  const db = readDatabase();
  const user = (db.users ?? []).find(
    (item) =>
      normalizeWaId(item.waId) === normalized &&
      (item.userType === 'b2b_waitlist' || item.b2b?.registrationSource === 'company_form')
  );
  if (!user) return null;

  return {
    id: user.b2b?.waitlistId ?? `b2b_db_${normalized}`,
    telefono: normalized,
    nombre_completo: user.name ?? null,
    company_id: user.b2b?.companyId ?? user.companyId ?? null,
    empresa: user.company ?? user.b2b?.company ?? null,
    correo: user.correo ?? user.b2b?.correo ?? null,
    estado: 'en_espera',
    creado_en: user.b2b?.registeredAt ?? null
  };
}

export function ensureB2BWaitlistEntry({
  telefono,
  nombre_completo,
  empresa,
  company_id,
  correo = null
}) {
  const normalized = normalizeWaId(telefono);
  if (!normalized) return null;

  let entry;
  const existing = b2bWaitlist.find((item) => normalizeWaId(item.telefono) === normalized);
  if (existing) {
    existing.nombre_completo = nombre_completo || existing.nombre_completo;
    existing.empresa = empresa || existing.empresa;
    existing.company_id = company_id || existing.company_id;
    existing.correo = correo || existing.correo;
    entry = { ...existing };
  } else {
    entry = {
      id: `b2b_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      telefono: normalized,
      nombre_completo: nombre_completo || null,
      company_id: company_id || null,
      empresa: empresa || null,
      correo: correo || null,
      estado: 'en_espera',
      creado_en: new Date().toISOString()
    };
    b2bWaitlist.push(entry);
  }

  // Persist as a Mindora user so the bot flow survives server restarts.
  const now = new Date().toISOString();
  updateDatabase((db) => {
    let user = db.users.find((item) => normalizeWaId(item.waId) === normalized);
    if (!user) {
      user = {
        waId: normalized,
        userType: 'b2b_waitlist',
        name: nombre_completo || entry.nombre_completo || null,
        company: empresa || entry.empresa || null,
        correo: correo || entry.correo || null,
        therapist: null,
        nextAppointment: null,
        b2b: { status: 'ACTIVE', waitlist: true, company: empresa || entry.empresa || null }
      };
      db.users.push(user);
    } else {
      if (nombre_completo) user.name = nombre_completo;
      if (empresa) user.company = empresa;
      if (correo) user.correo = correo;
    }

    user.b2b = {
      ...(user.b2b ?? {}),
      status: 'ACTIVE',
      waitlist: true,
      company: user.company ?? empresa ?? entry.empresa ?? null,
      companyId: company_id ?? user.b2b?.companyId ?? entry.company_id ?? null,
      registrationSource: 'company_form',
      registeredAt: user.b2b?.registeredAt ?? now
    };
  });

  return { ...entry };
}

export function recordB2BInitialMessage(telefono, info) {
  const normalized = normalizeWaId(telefono);
  if (!normalized) return;

  updateDatabase((db) => {
    const user = db.users.find((item) => normalizeWaId(item.waId) === normalized);
    if (!user) return;
    user.b2b = {
      ...(user.b2b ?? {}),
      initialMessage: info
    };
  });
}

// Réplica del JSON oficial de get_patient_cupo_status(patientId):
// { tipo, cupo_total, ejecutadas_periodo, ejecutadas_total, restantes, excedente, periodo_label, fuente }
export function getPatientCupoStatus(patientId) {
  const patient = patients.find((item) => item.id === patientId);
  if (!patient) return null;

  const cupoTotal = Number(patient.citas_autorizadas) || 0;
  const ejecutadasPeriodo = Number(patient.ejecutadas_periodo) || 0;
  const ejecutadasTotal = Number(patient.ejecutadas_total) || 0;

  return {
    tipo: patient.tipo_paciente,
    cupo_total: cupoTotal,
    ejecutadas_periodo: ejecutadasPeriodo,
    ejecutadas_total: ejecutadasTotal,
    restantes: Math.max(0, cupoTotal - ejecutadasPeriodo),
    excedente: Math.max(0, ejecutadasPeriodo - cupoTotal),
    periodo_label: patient.periodo_label ?? 'Periodo actual',
    fuente: 'get_patient_cupo_status'
  };
}

export function createParticularProcess({
  telefono,
  nombre_completo,
  tipo_terapia = 'Terapia Individual',
  modalidad = 'Virtual',
  therapist_id = null
}) {
  const normalized = normalizeWaId(telefono);
  if (!normalized) return null;

  const patient = {
    id: `pat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    telefono: normalized,
    nombre_completo: nombre_completo || null,
    tipo_paciente: 'particular',
    company_id: null,
    empresa: null,
    therapist_id,
    tipo_terapia,
    modalidad,
    estado_proceso: 'activo',
    citas_autorizadas: 4,
    tipo_cuota: 'particular',
    ejecutadas_periodo: 0,
    ejecutadas_total: 0,
    periodo_label: 'Periodo actual',
    valor_cita: 150000
  };

  patients.push(patient);
  return clonePatient(patient);
}
