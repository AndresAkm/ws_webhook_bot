(function () {
  const TOKEN_KEY = 'mindoraDemoToken';

  function readStoredToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  function getToken() {
    const input = document.getElementById('admin-token');
    if (input) return input.value.trim();
    return readStoredToken();
  }

  function authHeaders() {
    const token = getToken();
    return token ? { 'X-Admin-Token': token } : {};
  }

  async function api(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
        ...(options.headers || {})
      }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || `Error ${response.status}`);
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function formatDate(value) {
    if (!value) return '-';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '-';
    return date.toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
  }

  function initTokenBar(onSaved) {
    const input = document.getElementById('admin-token');
    const saveBtn = document.getElementById('save-token');
    const status = document.getElementById('token-status');
    if (!input || !saveBtn) return;

    input.value = readStoredToken();

    saveBtn.addEventListener('click', () => {
      const token = input.value.trim();
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
      if (status) {
        status.textContent = token
          ? 'Token guardado en este navegador.'
          : 'Token eliminado.';
      }
      if (typeof onSaved === 'function') onSaved(token);
    });
  }

  function setTokenStatus(message) {
    const status = document.getElementById('token-status');
    if (status) status.textContent = message;
  }

  window.MindoraDemo = {
    getToken,
    authHeaders,
    api,
    escapeHtml,
    formatDate,
    initTokenBar,
    setTokenStatus
  };
})();
