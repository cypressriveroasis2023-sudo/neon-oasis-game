import {useEffect} from 'react';
// A way back to More from a tool opened there (James, 17 Dec 2026: "if ... there's no back button to go back ... adjust").
// OperationsAreas notes which tool it opened; the button shows only on that tool, and is forgotten once the person
// goes somewhere else. Nothing is kept: a reload forgets it, and the bottom bar and sidebar still work as before.
let openedFromMore = '';
export function noteOpenedFromMore(workspace: string): void { openedFromMore = workspace; }

export function MoreBack({active, navigate, show}: {active: string; navigate: (workspace: string) => void; show: boolean}) {
  useEffect(() => { if (openedFromMore && openedFromMore !== active) openedFromMore = ''; }, [active]);
  // The page's own tile beside its title (cosThemeMore.css): every tool opened from More showed More's three lines.
  useEffect(() => { document.documentElement.dataset.cosTool = active; return () => { delete document.documentElement.dataset.cosTool; }; }, [active]);
  if (!show || !openedFromMore || openedFromMore !== active) return null;
  const back = () => { openedFromMore = ''; navigate('Operations'); };
  return <nav className='cos-more-back' aria-label='Back to More'>
    <button type='button' className='secondary' onClick={back}><span aria-hidden='true'>‹</span> More tools</button>
  </nav>;
}
