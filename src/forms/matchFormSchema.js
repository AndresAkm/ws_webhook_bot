// Esquema de validación (JSON) del Formulario Web Privado - Cuestionario de Match.
// Las respuestas se guardan en el backend privado de la web (Ley 1581) y NO
// viajan ni se registran en el bot de WhatsApp. El bot solo recibe la
// confirmación de que el formulario fue completado mediante un token de un solo uso.

export const FOCUS_MAPPING = Object.freeze({
  psicoanalitico_psicodinamico: 'psicoanalitico_psicodinamico',
  cognitivo_conductual: 'cognitivo_conductual',
  humanista: 'humanista'
});

export const MATCH_FORM_QUESTIONS = [
  {
    id: 'razones_principales',
    order: 1,
    block: 'A',
    type: 'multi_select',
    required: true,
    minSelected: 1,
    question: '¿Cuáles son las razones principales por las que quieres iniciar un proceso de psicoterapia?',
    options: [
      'Estoy teniendo dificultades en mis relaciones',
      'Creo que puedo tener alguna condición psicológica (p. ej. depresión, ansiedad, etc.)',
      'Me han diagnosticado una condición psicológica (p. ej. depresión, ansiedad, etc.)',
      'He vivido eventos traumáticos',
      'Me gustaría conocerme mejor y cuidar mi salud mental',
      'Estoy en un proceso de duelo'
    ]
  },
  {
    id: 'razon_identificada',
    order: 2,
    block: 'A',
    type: 'single_select',
    required: true,
    question: 'Sobre tus razones para iniciar un proceso de psicoterapia, ¿cuál de estas te identifica mejor?',
    options: [
      'Me gustaría comprender cómo mis experiencias y relaciones pasadas siguen influyendo inconscientemente en mis relaciones y emociones actuales, para así transformarlas en aprendizajes útiles para mi presente.',
      'Me gustaría identificar y modificar pensamientos y conductas que me generan malestar, así como desarrollar estrategias concretas y efectivas para manejar mis dificultades presentes.',
      'Me gustaría explorar mis experiencias de vida, conocerme mejor y potenciar mi autenticidad, mi libertad personal y la capacidad de vivir de acuerdo con mis valores.'
    ],
    scoring: {
      dimension: 'enfoque_terapeutico',
      mapping: ['psicoanalitico_psicodinamico', 'cognitivo_conductual', 'humanista']
    }
  },
  {
    id: 'expectativas_terapia',
    order: 3,
    block: 'A',
    type: 'single_select',
    required: true,
    question: 'Tus expectativas con la terapia son...',
    options: [
      'Quiero entender los patrones invisibles que repito en mis relaciones y emociones, y encontrar nuevas formas de vivirlas en el presente.',
      'Espero aprender técnicas claras y prácticas para manejar mejor mis pensamientos, emociones y comportamientos del día a día.',
      'Busco un lugar donde pueda ser yo mismo(a), explorar lo que siento y crecer hacia una vida más auténtica y feliz.'
    ],
    scoring: {
      dimension: 'enfoque_terapeutico',
      mapping: ['psicoanalitico_psicodinamico', 'cognitivo_conductual', 'humanista']
    }
  },
  {
    id: 'afirmacion_estilo_personal',
    order: 4,
    block: 'A',
    type: 'single_select',
    required: true,
    question: '¿Con cuál de las siguientes afirmaciones te sientes más identificado(a)?',
    options: [
      'Soy analítico, creo que las personas siempre tienen un motivo oculto detrás de lo que dicen o hacen y me gusta llegar al fondo de las cosas.',
      'Es importante para mí que las cosas sean lógicas y entiendo que mis problemas requieren soluciones puntuales y prácticas.',
      'Siento que las emociones y el cuerpo son una parte importante de mi vida; en últimas, solo yo tengo las respuestas.'
    ],
    scoring: {
      dimension: 'enfoque_terapeutico',
      mapping: ['psicoanalitico_psicodinamico', 'cognitivo_conductual', 'humanista']
    }
  },
  {
    id: 'afirmacion_proceso_terapia',
    order: 5,
    block: 'A',
    type: 'single_select',
    required: true,
    question: '¿Con cuál de las siguientes afirmaciones te sientes más identificado(a)?',
    options: [
      'La terapia es un proceso profundo que puede tomar tiempo, porque busca cambios duraderos en mi forma de vivir y relacionarme.',
      'La terapia debería ser práctica y enfocada, con resultados visibles en poco tiempo que me ayuden a resolver lo que enfrento hoy.',
      'La terapia es un camino abierto de autoconocimiento que no siempre tiene un final fijo porque cada etapa de la vida trae nuevas formas de crecer.'
    ],
    scoring: {
      dimension: 'enfoque_terapeutico',
      mapping: ['psicoanalitico_psicodinamico', 'cognitivo_conductual', 'humanista']
    }
  },
  {
    id: 'afirmacion_rol_terapeuta',
    order: 6,
    block: 'A',
    type: 'single_select',
    required: true,
    question: '¿Con cuál de las siguientes afirmaciones te sientes más identificado(a)?',
    options: [
      'Me parece importante que mi terapeuta me ayude a descubrir patrones que yo mismo(a) no veo.',
      'Me parece importante que mi terapeuta me guíe y me dé técnicas claras para aplicar.',
      'Me parece importante que mi terapeuta me acompañe a explorar lo que siento y me dé libertad para encontrar mis propias respuestas.'
    ],
    scoring: {
      dimension: 'enfoque_terapeutico',
      mapping: ['psicoanalitico_psicodinamico', 'cognitivo_conductual', 'humanista']
    }
  },
  {
    id: 'cambios_esperados',
    order: 7,
    block: 'A',
    type: 'textarea',
    required: true,
    minLength: 1,
    maxLength: 1000,
    question: '¿Qué cambios esperas lograr con la terapia?'
  },
  {
    id: 'preferencia_sexo_terapeuta',
    order: 8,
    block: 'B',
    type: 'single_select',
    required: true,
    question: 'Si es importante para ti elegir el sexo de tu psicoterapeuta, cuéntanos tu preferencia:',
    options: ['Hombre', 'Mujer', 'No tengo preferencia']
  },
  {
    id: 'enfoque_preferido',
    order: 9,
    block: 'B',
    type: 'text',
    required: false,
    maxLength: 200,
    question: '¿Tienes algún enfoque de psicoterapia preferido?',
    placeholder: 'Ej: Cognitivo-conductual, Psicoanalítico, Humanista...',
    note: 'Este campo es opcional. Si no conoces los enfoques, puedes dejarlo en blanco.'
  },
  {
    id: 'idioma_preferido',
    order: 10,
    block: 'B',
    type: 'select',
    required: true,
    question: '¿En qué idioma prefieres tu terapia?',
    defaultValue: 'Español',
    options: ['Español', 'Inglés', 'Portugués', 'Francés']
  },
  {
    id: 'modalidad_preferida',
    order: 11,
    block: 'B',
    type: 'single_select',
    required: true,
    question: '¿Qué modalidad de terapia prefieres?',
    options: [
      { value: 'Virtual', description: 'Sesiones por videollamada desde cualquier lugar' },
      { value: 'Presencial', description: 'Solo disponible en Medellín, Colombia' }
    ]
  }
];

export const MATCH_FORM_SCHEMA = Object.freeze({
  id: 'mindora_match_form',
  version: 1,
  blocks: {
    A: 'Motivo y enfoque (Perfilamiento clínico/match)',
    B: 'Preferencias adicionales'
  },
  questions: MATCH_FORM_QUESTIONS
});

function getOptionValues(question) {
  return (question.options ?? []).map((option) =>
    typeof option === 'string' ? option : option.value
  );
}

export function validateMatchForm(payload) {
  const errors = {};
  const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};

  for (const question of MATCH_FORM_QUESTIONS) {
    const value = data[question.id];

    if (question.type === 'multi_select') {
      if (!Array.isArray(value) || value.length < (question.minSelected ?? 1)) {
        errors[question.id] = 'Selecciona al menos una opción.';
        continue;
      }
      const allowed = new Set(getOptionValues(question));
      if (value.some((item) => !allowed.has(item))) {
        errors[question.id] = 'Hay opciones no válidas.';
      }
      continue;
    }

    if (question.type === 'single_select') {
      const allowed = getOptionValues(question);
      if (question.required && (typeof value !== 'string' || !value)) {
        errors[question.id] = 'Selecciona una opción.';
      } else if (value && !allowed.includes(value)) {
        errors[question.id] = 'Opción no válida.';
      }
      continue;
    }

    if (question.type === 'select') {
      const allowed = getOptionValues(question);
      const effective = value ?? question.defaultValue;
      if (question.required && (typeof effective !== 'string' || !effective)) {
        errors[question.id] = 'Selecciona una opción.';
      } else if (effective && !allowed.includes(effective)) {
        errors[question.id] = 'Opción no válida.';
      }
      continue;
    }

    if (question.type === 'textarea' || question.type === 'text') {
      const text = typeof value === 'string' ? value.trim() : '';
      if (question.required && text.length === 0) {
        errors[question.id] = 'Este campo es obligatorio.';
        continue;
      }
      if (text && question.maxLength && text.length > question.maxLength) {
        errors[question.id] = `Máximo ${question.maxLength} caracteres.`;
      }
    }
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function scoreMatchFocus(data) {
  const scores = {
    psicoanalitico_psicodinamico: 0,
    cognitivo_conductual: 0,
    humanista: 0
  };

  for (const question of MATCH_FORM_QUESTIONS) {
    if (!question.scoring) continue;
    const selected = data?.[question.id];
    if (typeof selected !== 'string') continue;
    const index = getOptionValues(question).indexOf(selected);
    if (index >= 0) {
      const key = question.scoring.mapping[index];
      if (key && key in scores) scores[key] += 1;
    }
  }

  return scores;
}
