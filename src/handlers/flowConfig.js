const STATES = Object.freeze({
  START: 'START',
  ASK_PROCESS_SELECT: 'ASK_PROCESS_SELECT',
  ASK_USER_SOURCE: 'ASK_USER_SOURCE',
  AWAITING_POLICY: 'AWAITING_POLICY',
  ASK_PROCESS_NAME: 'ASK_PROCESS_NAME',
  ASK_PROCESS_THERAPY: 'ASK_PROCESS_THERAPY',
  CONFIRM_FORM_DATA: 'CONFIRM_FORM_DATA',
  WEB_FORM_PENDING: 'WEB_FORM_PENDING',
  OPERATION_HANDOFF: 'OPERATION_HANDOFF',
  WAITING_DAVID_MATCH: 'WAITING_DAVID_MATCH',
  PATIENT_MENU: 'PATIENT_MENU',
  ASK_CONTINUE_PARTICULAR: 'ASK_CONTINUE_PARTICULAR',
  AWAITING_SCHEDULE_REQUEST: 'AWAITING_SCHEDULE_REQUEST',
  PATIENT_PAYMENT_MENU: 'PATIENT_PAYMENT_MENU',
  AWAITING_RECEIPT: 'AWAITING_RECEIPT',
  HUMAN_HANDOFF: 'HUMAN_HANDOFF',
  CRISIS_ESCALATED: 'CRISIS_ESCALATED'
});

const POLICY_OPTIONS = [
  { id: 'accept_policy', title: 'Acepto', label: 'Acepto' },
  { id: 'reject_policy', title: 'No acepto', label: 'No acepto' }
];

const USER_SOURCE_OPTIONS = [
  { id: 'source_company', title: 'Empresa (convenio)', label: 'Empresa (convenio)' },
  { id: 'source_self', title: 'Por cuenta propia', label: 'Por cuenta propia' }
];

const TERAPIA_OPTIONS = [
  { id: 'terapia_individual', title: 'Terapia Individual', label: 'Terapia Individual' },
  { id: 'terapia_pareja', title: 'Terapia de Pareja', label: 'Terapia de Pareja' },
  { id: 'terapia_familia', title: 'Terapia de Familia', label: 'Terapia de Familia' },
  {
    id: 'terapia_ninos_adolescentes',
    title: 'Niños y Adolescentes',
    label: 'Terapia para Niños y Adolescentes'
  }
];

const CONTINUE_PARTICULAR_OPTIONS = [
  { id: 'continue_particular', title: 'Continuar particular', label: 'Continuar particular' },
  { id: 'back', title: 'Volver al menú', label: 'Volver al menú' }
];

const PAYMENT_METHOD_OPTIONS = [
  { id: 'pay_bre_b', title: 'Llave Bre-B', label: 'Llave Bre-B' },
  { id: 'pay_transfer', title: 'Transferencia', label: 'Transferencia' },
  { id: 'pay_wompi', title: 'Wompi', label: 'Wompi' }
];

const BACK_OPTION = {
  id: 'back',
  title: 'Volver',
  label: 'Volver'
};

const BACK_HINT = 'Si quieres regresar, escribe *volver*.';

const POLICY_TEXT =
  'Autorización para el tratamiento de datos personales\n\n' +
  'Mindora (VELANJO S.A.S.), en cumplimiento de la Ley 1581 de 2012 y sus decretos reglamentarios, ' +
  'solicita tu autorización previa, expresa e informada para tratar tus datos personales con la finalidad ' +
  'de gestionar solicitudes, agendamiento y atención administrativa en salud mental.\n\n' +
  'Autorizas de forma libre y voluntaria el tratamiento de tus datos. Como titular puedes conocer, ' +
  'actualizar, rectificar y suprimir tu información, así como revocar esta autorización escribiendo ' +
  'a nuestro canal de atención.\n\n' +
  '¿Aceptas la autorización de tratamiento de datos personales?';

export {
  STATES,
  POLICY_OPTIONS,
  USER_SOURCE_OPTIONS,
  TERAPIA_OPTIONS,
  CONTINUE_PARTICULAR_OPTIONS,
  PAYMENT_METHOD_OPTIONS,
  BACK_OPTION,
  BACK_HINT,
  POLICY_TEXT
};
