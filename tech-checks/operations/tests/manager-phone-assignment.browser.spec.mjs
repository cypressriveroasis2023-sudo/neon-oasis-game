import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('../../technician-wizard-owner-dashboard-v5.js', import.meta.url),'utf8');
const start = source.indexOf('if (buildAssignmentForm) host.innerHTML = `') + 'if (buildAssignmentForm) host.innerHTML = `'.length;
const template = source.slice(start, source.indexOf('`;',start));
const form = template.replace('\${techCheckDateKey(new Date())}','2026-12-08')
  .replace('\${ownerEquipmentManifestInputsHtml()}', '<label><span>Ranger</span><input type="number" min="0" data-owner-equipment-qty data-label="Ranger" value="0"></label>')
  .replace("\${ticketPartsInputsHtml('ownerPart')}", '<div class="wl-parts-grid"><label><span>Battery</span><input type="number" min="0" value="0"></label></div>')
  .replace("\${ownerAssignmentTechOptions('it')}", '<option value="fixture">Fixture tech</option>');
const css = readFileSync(new URL('../../operations-host.css', import.meta.url),'utf8');
const guide = readFileSync(new URL('../../manager-assignment-phone.js', import.meta.url),'utf8');
test('the manager reaches assignment review using the original fields, one question at a time on a phone', async ({page}) => {
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover"><style>'+css+'</style><div id="view-owner"><details open id="ownerJobAssignments">'+form+'</details></div>');
  await page.addScriptTag({type:'module', content:guide+'\nguideManagerAssignment(document.querySelector("details"));'});
  const area = page.locator('#ownerJobAssignments');
  if (page.viewportSize().width > 767) {
    await expect(area.locator('#ownerAssignTicket')).toBeVisible();
    await expect(area.locator('#ownerAssignDescription')).toBeVisible();
    await expect(area.locator('.manager-assign-prompt')).toBeHidden();
    return;
  }
  const next = area.getByRole('button',{name:'Next',exact:true});
  await expect(area.getByRole('heading',{name:'What kind of work is this?'})).toBeVisible();
  await expect(area.locator('#ownerAssignTicket')).toBeHidden();
  await next.click();
  await next.click();
  await expect(area.getByRole('alert')).toHaveText('Enter an answer to continue.');
  await area.locator('#ownerAssignTicket').fill('fixture-only');
  await next.click(); await area.locator('#ownerAssignSite').fill('Fixture shop');
  await next.click(); await area.locator('#ownerAssignDescription').fill('Inspect the battery');
  await next.click();
  await area.getByRole('button',{name:'Back',exact:true}).click();
  await expect(area.locator('#ownerAssignDescription')).toHaveValue('Inspect the battery');
  for (let i=0; i<6; i++) await next.click();
  await area.getByRole('button',{name:'Ranger',exact:true}).click();
  const ranger = area.locator('[data-owner-equipment-qty]');
  await expect(ranger).toBeVisible();
  await expect(area.locator('.wl-parts-grid input')).toBeHidden();
  await ranger.fill('2');
  await area.getByRole('button',{name:'Done with this item'}).click();
  await expect(area.getByRole('button',{name:'Ranger · 2'})).toBeVisible();
  await next.click(); await next.click();
  await expect(area.getByRole('button',{name:'Create Assignment'})).toBeVisible();
  await expect(ranger).toBeHidden();
  await expect(ranger).toHaveValue('2');
  const submit = area.getByRole('button',{name:'Create Assignment'});
  await submit.click();
  await submit.evaluate(node => { node.disabled = true; node.disabled = false; });
  await expect(area.getByRole('heading',{name:'Create this assignment?'})).toBeVisible();
  await expect(area.locator('#ownerAssignTicket')).toHaveValue('fixture-only');
  await submit.click();
  await submit.evaluate(node => { node.disabled = true; });
  await expect(area.getByRole('heading',{name:'Create this assignment?'})).toBeVisible();
  await area.evaluate(form => {
    form.querySelector('[data-wl-owner-assign]').disabled = false;
    form.querySelector('#ownerAssignTicket').value = '';
    form.querySelector('#ownerAssignDescription').value = '';
  });
  await expect(area.getByRole('heading', {name:'What kind of work is this?'})).toBeVisible();
});
