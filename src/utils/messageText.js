function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const START_TRIGGER_PATTERN = /\b(solicito servicio|hola|buenas|buenos dias|buenas tardes|buenas noches|hey)\b/;

function isStartTrigger(text) {
  return START_TRIGGER_PATTERN.test(normalize(text));
}

function withPrefix(prefix, message) {
  return prefix ? `${prefix} ${message}` : message;
}

function getOptionLabel(option) {
  return String(option?.label ?? option?.title ?? '')
    .split(/\r?\n/)[0]
    .trim();
}

function getInteractiveReply(message) {
  if (message?.type !== 'interactive') return null;
  const interactive = message.interactive ?? {};
  return interactive.button_reply ?? interactive.list_reply ?? null;
}

function getMessageText(message) {
  switch (message.type) {
    case 'text':
      return message.text?.body ?? '';
    case 'button':
      return message.button?.text ?? '';
    case 'interactive':
      return message.interactive?.button_reply?.title ?? message.interactive?.list_reply?.title ?? '';
    default:
      return message.caption ?? '';
  }
}

export {
  normalize,
  isStartTrigger,
  withPrefix,
  getOptionLabel,
  getInteractiveReply,
  getMessageText
};
