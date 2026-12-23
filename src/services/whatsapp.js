import axios from 'axios';
import { config } from '../config/env.js';
import { redactString, summarizeForLog } from '../utils/redact.js';

const GRAPH_BASE_URL = `https://graph.facebook.com/${config.metaApiVersion}`;
const MESSAGES_URL = `${GRAPH_BASE_URL}/${config.phoneNumberId}/messages`;

const MAX_TEXT_LENGTH = 4096;
const MAX_BUTTONS = 3;
const MAX_BUTTON_TITLE_LENGTH = 20;
const MAX_LIST_BUTTON_LABEL_LENGTH = 20;
const MAX_LIST_SECTIONS = 10;
const MAX_LIST_ROWS = 10;
const MAX_ROW_TITLE_LENGTH = 24;
const MAX_ROW_DESCRIPTION_LENGTH = 72;

const authHeaders = {
  Authorization: `Bearer ${config.whatsappToken}`,
  'Content-Type': 'application/json'
};

/**
 * Logs Graph API failures with the fields needed to debug (code, subcode,
 * fbtrace_id, error_data) plus a redacted, bounded view of response.data.
 * Credentials are never printed.
 */
const TOKEN_EXPIRED_SUBCODE = 463;

function authHint(apiError) {
  if (apiError?.code !== 190) return undefined;
  if (apiError?.error_subcode === TOKEN_EXPIRED_SUBCODE) {
    return 'Access token expired: generate a new token in Meta and update WHATSAPP_TOKEN in .env, then restart the server';
  }
  return 'Access token invalid: check WHATSAPP_TOKEN in .env (it must be a WhatsApp Business token for this app/phone number) and restart the server';
}

function logGraphError(operation, error) {
  const response = error?.response;
  const apiError = response?.data?.error;

  console.error(`[whatsapp] ${operation} failed`, {
    status: response?.status,
    code: apiError?.code,
    subcode: apiError?.error_subcode,
    type: apiError?.type,
    message: redactString(apiError?.message || error.message),
    error_data: apiError?.error_data ? summarizeForLog(apiError.error_data, 600) : undefined,
    fbtrace_id: apiError?.fbtrace_id,
    hint: authHint(apiError),
    responseData: summarizeForLog(response?.data)
  });
}

/**
 * Startup check: validates WHATSAPP_TOKEN against the Graph API without
 * blocking the server. Surfaces expired/invalid tokens before a webhook fires.
 */
export async function checkCredentials() {
  try {
    const { data } = await axios.get(`${GRAPH_BASE_URL}/${config.phoneNumberId}`, {
      params: { fields: 'display_phone_number,verified_name' },
      headers: { Authorization: `Bearer ${config.whatsappToken}` },
      timeout: 10000
    });
    console.log('[whatsapp] Credentials OK', {
      phoneNumberId: config.phoneNumberId,
      displayPhoneNumber: data?.display_phone_number,
      verifiedName: data?.verified_name
    });
    return true;
  } catch (error) {
    const apiError = error?.response?.data?.error;
    console.error('[whatsapp] Startup credential check failed', {
      status: error?.response?.status,
      code: apiError?.code,
      subcode: apiError?.error_subcode,
      message: redactString(apiError?.message || error.message),
      hint: authHint(apiError) || 'Check network connectivity and WHATSAPP_TOKEN in .env'
    });
    return false;
  }
}

function buildError(operation, error) {
  const response = error?.response;
  const apiError = response?.data?.error;
  const message = redactString(apiError?.message || error.message);

  const wrapped = new Error(`[whatsapp] ${operation}: ${message}`);
  wrapped.code = apiError?.code;
  wrapped.subcode = apiError?.error_subcode;
  wrapped.fbtraceId = apiError?.fbtrace_id;
  wrapped.status = response?.status;
  // Redacted + bounded copy of the raw Graph API payload for callers that log it.
  wrapped.responseData = response?.data ? summarizeForLog(response.data) : undefined;
  return wrapped;
}

/**
 * Single exit point for POST /{phone_number_id}/messages.
 * Used by sendTextMessage, sendInteractiveButtons, sendInteractiveList and
 * markAsRead so every failure is logged/attached consistently.
 */
async function sendMessage(payload, operation) {
  try {
    const { data } = await axios.post(MESSAGES_URL, payload, {
      headers: authHeaders,
      timeout: 15000
    });
    return data;
  } catch (error) {
    logGraphError(operation, error);
    throw buildError(operation, error);
  }
}

function assertValidRecipient(to) {
  if (!to || typeof to !== 'string' || !/^\d{6,20}$/.test(to)) {
    throw new Error(`[whatsapp] Invalid recipient phone number: "${to}"`);
  }
}

/**
 * Sends a plain text message.
 * Note: free-form text is only allowed inside the 24h customer service window.
 */
export async function sendTextMessage(to, text) {
  assertValidRecipient(to);

  if (!text || typeof text !== 'string') {
    throw new Error('[whatsapp] sendTextMessage requires a non-empty text');
  }

  if (text.length > MAX_TEXT_LENGTH) {
    throw new Error(`[whatsapp] Text exceeds ${MAX_TEXT_LENGTH} characters`);
  }

  const data = await sendMessage(
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'text',
      text: { preview_url: false, body: text }
    },
    'sendTextMessage'
  );

  console.log('[whatsapp] Text message sent', { to, messageId: data?.messages?.[0]?.id });
  return data;
}

/**
 * Sends up to 3 interactive reply buttons.
 * @param {string} to
 * @param {string} bodyText
 * @param {{id: string, title: string}[]} buttons
 * @param {{header?: string, footer?: string}} [options]
 */
export async function sendInteractiveButtons(to, bodyText, buttons, options = {}) {
  assertValidRecipient(to);

  if (!Array.isArray(buttons) || buttons.length === 0) {
    throw new Error('[whatsapp] sendInteractiveButtons requires at least one button');
  }

  if (buttons.length > MAX_BUTTONS) {
    throw new Error(`[whatsapp] Interactive messages support a maximum of ${MAX_BUTTONS} buttons`);
  }

  for (const button of buttons) {
    if (!button?.id || !button?.title) {
      throw new Error('[whatsapp] Each button requires "id" and "title"');
    }
    if (button.title.length > MAX_BUTTON_TITLE_LENGTH) {
      throw new Error(
        `[whatsapp] Button title "${button.title}" exceeds ${MAX_BUTTON_TITLE_LENGTH} characters`
      );
    }
  }

  const interactive = {
    type: 'button',
    body: { text: bodyText },
    action: {
      buttons: buttons.map((button) => ({
        type: 'reply',
        reply: { id: button.id, title: button.title }
      }))
    }
  };

  if (options.header) interactive.header = { type: 'text', text: options.header };
  if (options.footer) interactive.footer = { text: options.footer };

  const data = await sendMessage(
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'interactive',
      interactive
    },
    'sendInteractiveButtons'
  );

  console.log('[whatsapp] Interactive buttons sent', { to, messageId: data?.messages?.[0]?.id });
  return data;
}

/**
 * Sends an interactive list (e.g. therapy type, document type, country).
 *
 * Preferred signature:
 *   sendInteractiveList({ to, bodyText, buttonText, sections, header?, footer? })
 * Legacy positional signature is still accepted:
 *   sendInteractiveList(to, bodyText, sections, { buttonLabel?, header?, footer? })
 *
 * @param {{to: string, bodyText: string, buttonText?: string, sections: {title: string, rows: {id: string, title: string, description?: string}[]}[], header?: string, footer?: string}} | string} toOrOptions
 */
export async function sendInteractiveList(toOrOptions, bodyText, sectionsArg, options = {}) {
  const isObjectSignature =
    toOrOptions !== null && typeof toOrOptions === 'object' && !Array.isArray(toOrOptions);

  const params = isObjectSignature
    ? toOrOptions
    : {
        to: toOrOptions,
        bodyText,
        buttonText: options.buttonLabel,
        sections: sectionsArg,
        header: options.header,
        footer: options.footer
      };

  const { to, bodyText: listBodyText, sections } = params;
  const buttonLabel = params.buttonText || params.buttonLabel || 'Ver opciones';

  assertValidRecipient(to);

  if (!Array.isArray(sections) || sections.length === 0) {
    throw new Error('[whatsapp] sendInteractiveList requires at least one section');
  }

  if (sections.length > MAX_LIST_SECTIONS) {
    throw new Error(`[whatsapp] Interactive lists support a maximum of ${MAX_LIST_SECTIONS} sections`);
  }

  const totalRows = sections.reduce((acc, section) => acc + (section?.rows?.length || 0), 0);
  if (totalRows === 0 || totalRows > MAX_LIST_ROWS) {
    throw new Error(`[whatsapp] Interactive lists support between 1 and ${MAX_LIST_ROWS} rows in total`);
  }

  for (const section of sections) {
    for (const row of section.rows || []) {
      if (!row?.id || !row?.title) {
        throw new Error('[whatsapp] Each row requires "id" and "title"');
      }
      if (row.title.length > MAX_ROW_TITLE_LENGTH) {
        throw new Error(`[whatsapp] Row title "${row.title}" exceeds ${MAX_ROW_TITLE_LENGTH} characters`);
      }
      if (row.description && row.description.length > MAX_ROW_DESCRIPTION_LENGTH) {
        throw new Error(
          `[whatsapp] Row description exceeds ${MAX_ROW_DESCRIPTION_LENGTH} characters`
        );
      }
    }
  }

  if (buttonLabel.length > MAX_LIST_BUTTON_LABEL_LENGTH) {
    throw new Error(
      `[whatsapp] List button label "${buttonLabel}" exceeds ${MAX_LIST_BUTTON_LABEL_LENGTH} characters`
    );
  }

  const interactive = {
    type: 'list',
    body: { text: listBodyText },
    action: { button: buttonLabel, sections }
  };

  if (params.header) interactive.header = { type: 'text', text: params.header };
  if (params.footer) interactive.footer = { text: params.footer };

  const data = await sendMessage(
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'interactive',
      interactive
    },
    'sendInteractiveList'
  );

  console.log('[whatsapp] Interactive list sent', { to, messageId: data?.messages?.[0]?.id });
  return data;
}

/**
 * Sends an approved Meta template message. Required when no 24h customer
 * service window is open (e.g. first B2B contact).
 */
export async function sendTemplateMessage(to, templateName, languageCode = 'es', bodyParams = []) {
  assertValidRecipient(to);

  if (!templateName || typeof templateName !== 'string') {
    throw new Error('[whatsapp] sendTemplateMessage requires a template name');
  }

  const template = {
    name: templateName,
    language: { code: languageCode || 'es' }
  };

  if (Array.isArray(bodyParams) && bodyParams.length > 0) {
    template.components = [
      {
        type: 'body',
        parameters: bodyParams.map((value) => ({ type: 'text', text: String(value) }))
      }
    ];
  }

  const data = await sendMessage(
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template
    },
    'sendTemplateMessage'
  );

  console.log('[whatsapp] Template message sent', {
    to,
    template: templateName,
    messageId: data?.messages?.[0]?.id
  });
  return data;
}

/**
 * Sends an interactive CTA URL button (used for the one-time private web form).
 */
export async function sendCtaUrlButton(to, bodyText, url, options = {}) {
  assertValidRecipient(to);

  if (!url || typeof url !== 'string') {
    throw new Error('[whatsapp] sendCtaUrlButton requires a valid URL');
  }

  const displayText = options.displayText || 'Abrir enlace';
  if (displayText.length > 20) {
    throw new Error('[whatsapp] CTA display text exceeds 20 characters');
  }

  const interactive = {
    type: 'cta_url',
    body: { text: bodyText },
    action: {
      name: 'cta_url',
      parameters: { display_text: displayText, url }
    }
  };

  if (options.header) interactive.header = { type: 'text', text: options.header };
  if (options.footer) interactive.footer = { type: 'text', text: options.footer };

  const data = await sendMessage(
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'interactive',
      interactive
    },
    'sendCtaUrlButton'
  );

  console.log('[whatsapp] CTA URL button sent', { to, messageId: data?.messages?.[0]?.id });
  return data;
}

/**
 * Downloads media uploaded by a user (payment receipts: images / PDFs).
 * Meta requires two steps:
 *   1. GET /{media-id} -> returns metadata with a short-lived lookaside URL.
 *   2. GET <lookaside-url> with the bearer token -> binary content.
 * @returns {Promise<{buffer: Buffer, mimeType: string, fileSize: number, sha256: string, id: string}>}
 */
export async function downloadMedia(mediaId) {
  if (!mediaId || typeof mediaId !== 'string') {
    throw new Error('[whatsapp] downloadMedia requires a valid media id');
  }

  try {
    const { data: metadata } = await axios.get(`${GRAPH_BASE_URL}/${mediaId}`, {
      headers: { Authorization: `Bearer ${config.whatsappToken}` },
      timeout: 15000
    });

    if (!metadata?.url) {
      throw new Error('Media metadata did not include a download URL');
    }

    const { data: buffer } = await axios.get(metadata.url, {
      headers: { Authorization: `Bearer ${config.whatsappToken}` },
      responseType: 'arraybuffer',
      timeout: 30000,
      maxContentLength: 25 * 1024 * 1024
    });

    console.log('[whatsapp] Media downloaded', {
      mediaId,
      mimeType: metadata.mime_type,
      fileSize: metadata.file_size
    });

    return {
      id: metadata.id,
      buffer: Buffer.from(buffer),
      mimeType: metadata.mime_type,
      fileSize: metadata.file_size,
      sha256: metadata.sha256
    };
  } catch (error) {
    logGraphError('downloadMedia', error);
    throw buildError('downloadMedia', error);
  }
}

/**
 * Marks an inbound message as read (blue double check).
 */
export async function markAsRead(messageId) {
  if (!messageId) {
    throw new Error('[whatsapp] markAsRead requires a message id');
  }

  const data = await sendMessage(
    {
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: messageId
    },
    'markAsRead'
  );

  console.log('[whatsapp] Message marked as read', { messageId });
  return data;
}
