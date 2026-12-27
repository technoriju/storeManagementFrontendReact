import { Alert, AlertButton } from 'react-native';

/**
 * react-native-web's Alert.alert() does nothing, so every message of the app (failed save, wrong
 * password, delete confirmation) was silent in the browser. Messages are shown as a short note at
 * the top, questions with two buttons as a browser confirm.
 */
const showNote = (title: string, message?: string) => {
  const isError = /error|fail|invalid|denied|required|wrong|unable|cannot|\bnot |empty|please/i.test(`${title} ${message || ''}`);
  const note = document.createElement('div');
  note.setAttribute('role', 'alert');
  note.style.cssText = [
    'position:fixed',
    'top:16px',
    'left:50%',
    'transform:translateX(-50%)',
    'z-index:2147483647',
    'max-width:min(480px,92vw)',
    'padding:12px 16px',
    'border-radius:8px',
    'cursor:pointer',
    'font:14px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
    'color:#fff',
    'white-space:pre-line',
    'box-shadow:0 8px 24px rgba(0,0,0,.25)',
    `background:${isError ? '#B91C1C' : '#166534'}`,
  ].join(';');
  const heading = document.createElement('div');
  heading.style.fontWeight = '700';
  heading.textContent = title;
  note.appendChild(heading);
  if (message) {
    const body = document.createElement('div');
    body.textContent = message;
    note.appendChild(body);
  }
  note.onclick = () => note.remove();
  document.body.appendChild(note);
  setTimeout(() => note.remove(), isError ? 8000 : 4000);
};

export function installWebAlert() {
  Alert.alert = (title: string, message?: string, buttons?: AlertButton[]) => {
    const cancel = buttons?.find((b) => b.style === 'cancel');
    const actions = (buttons || []).filter((b) => b !== cancel);
    if (buttons && buttons.length > 1) {
      const ok = window.confirm([title, message].filter(Boolean).join('\n\n'));
      const chosen = ok ? actions[actions.length - 1] : cancel;
      chosen?.onPress?.();
      return;
    }
    showNote(title, message);
    buttons?.[0]?.onPress?.();
  };
}
