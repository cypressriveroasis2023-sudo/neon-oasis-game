// The same-origin COS host keeps the case ID in its own address. This is
// only a locator. Both the owner list and the case require server authorization.
export function linkedCase():string {
  try {
    if (window.parent === window) return '';
    const id = new URLSearchParams(window.parent.location.search).get('visionCase') || '';
    return /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id) ? id.toLowerCase() : '';
  } catch { return ''; }
}
