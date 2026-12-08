const prefix = 'ooootd_chat_history_v1:';
const maxMessages = 16;
const maxTextLength = 800;
const roles = new Set(['user', 'assistant']);
const empty = () => ({ enabled: false, sent: 0, messages: [] });
const identity = value => typeof value === 'string' && /^[a-z0-9:_-]{1,150}$/i.test(value);

export function chatHistoryScope(owner, account) {
  if (!identity(owner) || (account !== null && !identity(account))) return null;
  return prefix + JSON.stringify([owner, account]);
}

function normalizedMessage(value) {
  if (!roles.has(value?.role) || typeof value.text !== 'string' || !value.text.trim()) return null;
  return { role: value.role, text: value.text.slice(0, maxTextLength) };
}

export function createChatHistoryStore(storage) {
  function read(scope) {
    if (!scope) return empty();
    try {
      const value = JSON.parse(storage.getItem(scope));
      if (value?.enabled !== true) return empty();
      return {
        enabled: true,
        sent: Number.isSafeInteger(value.sent) && value.sent >= 0 ? value.sent : 0,
        messages: Array.isArray(value.messages)
          ? value.messages.slice(-maxMessages).map(normalizedMessage).filter(Boolean) : [],
      };
    } catch {
      return empty();
    }
  }

  function write(scope, state) {
    try {
      storage.setItem(scope, JSON.stringify(state));
      return state;
    } catch {
      return null;
    }
  }

  return {
    read,
    setEnabled(scope, enabled) {
      if (!scope) return null;
      if (enabled) return write(scope, { ...read(scope), enabled: true });
      try {
        storage.removeItem(scope);
        return empty();
      } catch {
        return null;
      }
    },
    append(scope, role, text) {
      const state = read(scope);
      if (!state.enabled) return state;
      const message = normalizedMessage({ role, text });
      if (!message) return state;
      state.messages = [...state.messages, message].slice(-maxMessages);
      if (role === 'user') state.sent = Math.min(state.sent + 1, Number.MAX_SAFE_INTEGER);
      return write(scope, state);
    },
    clear(scope) {
      const state = read(scope);
      return state.enabled ? write(scope, { ...empty(), enabled: true }) : state;
    },
  };
}
