import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const desk=readFileSync(new URL('../../transfers/desk.js',import.meta.url),'utf8');

test('receiving as listed no longer throws away photos already taken', () => {
 // It used to strip them: tapping the quick path deleted the tech's own
 // evidence, so a spare receipt ended up with nothing showing what arrived.
 assert.ok(!desk.includes("listed();if(!install)draft.photos=draft.photos.filter"),
   'the as-listed path still deletes photos');
 assert.match(desk,/listed\(\);changed\(\);/);
});

test('photos are still cleared when the unit itself is taken off the handoff', () => {
 // Three call sites touch the list. One is a swap -- filter then concat, which
 // replaces an item's photo with a newer one -- and is not a removal at all.
 const all=desk.match(/draft\.photos=draft\.photos\.filter\([^;]*/g)||[];
 const swaps=all.filter(call=>call.includes('.concat('));
 const removals=all.filter(call=>!call.includes('.concat('));
 assert.equal(swaps.length,1,'the photo swap should still be there');
 assert.equal(removals.length,2,'only the two unit-removal clears should remain');
 assert.match(desk,/Its draft answers and photos will be cleared/);
});

test('a truck receipt stays one confirmation against IT\'s own photo', () => {
 // Not an oversight: the receipt shows the photo IT took and the tech confirms
 // against it. Adding a second camera here broke transfer-purpose.browser,
 // which pins that design. The evidence comes from the sending end.
 assert.ok(desk.includes('if(asListed&&(install||item.requirePhoto||hasProblem(item)))'),
   'the photo field must stay gated to installs and problems');
 assert.match(desk,/originalEvidence\(group,transfer,item,expected\)/);
});

test('a Problem still asks for a photo of the problem, in those words', () => {
 assert.match(desk,/You marked a Problem\. Take a photo that shows it\./);
});

test('the photo a tech took survives switching to the quick path', () => {
 // The one real fault: a tech who had already photographed the unit lost it
 // by tapping Receive as listed.
 const branch=/receiptMode='as_listed';item\.receivedAsListed=false;item\.missing=false;listed\(\);changed\(\);/;
 assert.match(desk,branch);
});
