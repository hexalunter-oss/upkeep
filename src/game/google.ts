/**
 * Optional sign-in with Google, using Google's own button in the browser:
 * https://developers.google.com/identity/gsi/web
 *
 * It says who is playing so each person in a browser gets their own climb. It isn't a lock: there is no
 * server to check it against, so nothing private should ever depend on it.
 */

/** The public client ID from Google Cloud. Not a secret. While it's empty, sign-in stays hidden. */
export const CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

/** Google only allows real web addresses, so not a page opened straight from a file. */
export const canSignIn = () => !!CLIENT_ID && (location.protocol === 'https:' || location.hostname === 'localhost');

export interface Me { id: string; name: string; picture: string }

interface Gsi {
  initialize(o: { client_id: string; callback: (r: { credential: string }) => void; auto_select?: boolean; ux_mode?: 'popup' }): void;
  renderButton(el: HTMLElement, o: { type: 'standard'; theme: string; size: string; shape: string; text: string; width: number }): void;
  disableAutoSelect(): void;
}
const sdk = () => (globalThis as { google?: { accounts?: { id?: Gsi } } }).google?.accounts?.id;

let loading: Promise<Gsi> | undefined;
/** Google's script is fetched only once someone opens the sign-in sheet, so guests never contact Google. */
function open(): Promise<Gsi> {
  return (loading ??= new Promise<Gsi>((res, rej) => {
    const s = document.createElement('script');
    const fail = () => { loading = undefined; s.remove(); rej(new Error('Couldn’t reach Google. Check your connection, or whether something is blocking it.')); };
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => { const g = sdk(); if (g) res(g); else fail(); };
    s.onerror = fail;
    document.head.append(s);
  }));
}

/** Reads who signed in from Google's reply. Keeps the name and photo, and leaves the email address behind. */
export function readReply(token: string, now = Date.now(), client = CLIENT_ID): Me {
  let c: Record<string, unknown>;
  try {
    const raw = atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
    c = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, x => x.charCodeAt(0))));
  } catch { throw new Error('Google’s reply didn’t make sense. Try again.'); }
  const from = c.iss === 'https://accounts.google.com' || c.iss === 'accounts.google.com';
  if (!from || c.aud !== client || typeof c.sub !== 'string' || !c.sub || !(Number(c.exp) * 1000 > now)) throw new Error('That sign-in wasn’t for this game, or it ran out. Try again.');
  const pic = typeof c.picture === 'string' && c.picture.startsWith('https://') ? c.picture : '';
  return { id: c.sub, name: String(c.given_name || c.name || 'You'), picture: pic };
}

export async function showButton(el: HTMLElement, done: (me: Me) => void, fail: (e: unknown) => void) {
  const g = await open();
  g.initialize({ client_id: CLIENT_ID, ux_mode: 'popup', auto_select: false, callback: r => { try { done(readReply(r.credential)); } catch (e) { fail(e); } } });
  el.replaceChildren();
  g.renderButton(el, { type: 'standard', theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'filled_black' : 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 260 });
}
export const forget = () => sdk()?.disableAutoSelect();
