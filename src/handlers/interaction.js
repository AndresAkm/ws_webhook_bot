import { sendTextMessage } from '../services/whatsapp.js';
import { getInteractiveReply } from '../utils/messageText.js';

async function readChoice(from, message, options, resendPrompt) {
  const reply = getInteractiveReply(message);
  const selected = reply ? options.find((option) => option.id === reply.id) ?? null : null;

  if (selected) return selected;

  const reminder = reply
    ? 'Esa opción no está disponible en este paso. ¿Me ayudas eligiendo una de las opciones que te muestro?'
    : 'En este paso necesito que elijas una opción de los botones o de la lista.';

  await sendTextMessage(from, reminder);
  await resendPrompt(from);
  return null;
}

async function readText(from, message, resendPrompt) {
  if (message?.type === 'text') {
    return message.text?.body ?? '';
  }

  await sendTextMessage(
    from,
    'Cuando puedas, respóndeme con un mensaje de texto. Si quieres regresar, escribe *volver*.'
  );
  await resendPrompt(from);
  return null;
}

export { readChoice, readText };
