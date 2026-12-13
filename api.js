// Talks to the backend. Same origin, so the same code works on your PC, Docker and Render.
const TOKEN_KEY = 'mht_token';

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// <img> and <audio> cannot send the Authorization header, so the token goes in the URL (GET only).
function mediaUrl(path) {
  return `${path}?token=${encodeURIComponent(getToken())}`;
}

async function errorFrom(res) {
  const data = await res.json().catch(() => ({}));
  return new Error(data.error || `Request failed (${res.status})`);
}

async function apiRequest(path, { method = 'GET', body, raw = false } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let payload;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(path, { method, headers, body: payload });
  } catch {
    throw new Error('Cannot reach the server. Check your internet connection and try again.');
  }

  if (!res.ok) {
    const err = await errorFrom(res);
    if (res.status === 401 && token && !path.startsWith('/api/auth/')) {
      document.dispatchEvent(new CustomEvent('mht:session-expired'));
    }
    throw err;
  }
  if (raw) return res;
  return res.json();
}

// Reads Server-Sent Events from the build stream and calls onEvent for every message.
async function streamBuild(projectId, onEvent) {
  const res = await fetch(`/api/projects/${projectId}/build-stream`, {
    headers: { Authorization: `Bearer ${getToken()}`, Accept: 'text/event-stream' },
  });
  if (!res.ok) throw await errorFrom(res);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sep;
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const dataLines = block
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim());
      if (dataLines.length) {
        try {
          onEvent(JSON.parse(dataLines.join('\n')));
        } catch {
          // ignore malformed messages
        }
      }
    }
  }
}

// Downloads a file that needs the login token (the APK) using a blob, so the token never shows in the URL.
async function downloadFile(path, filename) {
  const res = await apiRequest(path, { raw: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
