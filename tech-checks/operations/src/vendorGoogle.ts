// Request an authorization code only when the person explicitly taps Send.
// There is no Gmail token in the browser or persistent COS session.
type GoogleIdentity = {
  initCodeClient(options: {
    client_id: string; scope: string; login_hint: string; include_granted_scopes: boolean;
    ux_mode: 'popup'; callback: (response: {code?: string}) => void; error_callback: () => void;
  }): {requestCode(): void};
};
const identity = () => (window as Window & {google?: {accounts?: {oauth2?: GoogleIdentity}}}).google?.accounts?.oauth2;
let loading: Promise<void> | undefined;
export function prepareGoogle(): Promise<void> {
  if (identity()) return Promise.resolve();
  if (!loading) loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      loading = undefined;
      reject(new Error('Google sign-in could not load. Check your connection and preview again.'));
    };
    const timer = window.setTimeout(fail, 15000);
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onerror = fail;
    script.onload = () => { clearTimeout(timer); if (identity()) resolve(); else fail(); };
    document.head.append(script);
  });
  return loading;
}
export function authorizeVendor(client: string, email: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const google = identity();
    if (!google) return reject(new Error('Reload the preview to connect your Gmail.'));
    const cancel = () => reject(new Error('Gmail was not authorized. Allow pop-ups and choose ' + email + '. Nothing was sent.'));
    google.initCodeClient({client_id: client, scope: 'openid email https://www.googleapis.com/auth/gmail.send',
      include_granted_scopes: false, login_hint: email, ux_mode: 'popup',
      callback: result => result.code ? resolve(result.code) : cancel(), error_callback: cancel}).requestCode();
  });
}
