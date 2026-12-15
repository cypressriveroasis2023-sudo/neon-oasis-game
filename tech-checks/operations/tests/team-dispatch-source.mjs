import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const blob = source => createHash('sha1')
  .update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex');

// Only the explicit Team destination in #808. Both sides are byte-pinned.
// Restore main a1e1830 before applying the existing presentation guards.
// Session invalidation and the authorized subtree boundary are not exceptions.
const changes = {
  'App.tsx': {
    candidate: 'b25459a1aef6f5c7f0ee8a2cd84d4ac026960350',
    baseline: '396c91e73f6b7464bce24aa8cce2b997637d0bf3',
    edits: [
      ['import { Suspense, Fragment,', 'import { Fragment,'],
      ["import {DispatchBoard} from './FleetBoard';\n", ''],
      ['workspace:active,dispatchBoard:route.dispatchBoard===true}', 'workspace:active}'],
      ['},[active,route.dispatchBoard]);', '},[active]);'],
      ["{!route.dispatchBoard&&active!=='Today'", "{active!=='Today'"],
      [`        :active==='Daily Board'&&route.dispatchBoard&&!fleetOnly?<Suspense fallback={<p role="status">Opening Dispatch…</p>}><DispatchBoard/></Suspense>
`, ''],
      [`<TeamWorkspace show={show} openDispatch={fleetOnly?undefined:guardCurrent(()=>{
          setRouteLocation({workspace:'Daily Board',dispatchBoard:true,jobId:'',detail:false});
          window.scrollTo({top:0,behavior:'instant'});
        })}/>`, '<TeamWorkspace show={show} openWorkspace={navigate}/>'],
    ],
  },
  'workspaceNavigation.ts': {
    candidate: '4d591c3f8da77caae7a42a234208823e622ac80f',
    baseline: '0c38aa7afc6489940bb3a358ff8c26e2236faeb7',
    edits: [
      [' dispatchBoard?:boolean;', ''],
      ["...(key==='dispatch-board'?{dispatchBoard:true}:{}),", ''],
      ["  if(route.workspace==='Daily Board'&&route.dispatchBoard)return '#dispatch-board';\n", ''],
    ],
  },
};

export function beforeTeamDispatchSource(name, source) {
  if (!Object.hasOwn(changes, name)) return source;
  const {candidate, baseline, edits} = changes[name];
  assert.equal(blob(source), candidate, name + ': exact Dispatch candidate');
  for (const [current, original] of edits) {
    assert.equal(source.split(current).length - 1, 1, name + ': unique Dispatch edit');
    source = source.replace(current, original);
  }
  assert.equal(blob(source), baseline, name + ': exact pre-Dispatch source');
  return source;
}
