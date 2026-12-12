import assert from 'node:assert/strict';
import {join} from 'node:path';
import {openProjectView} from './native-project-navigation.mjs';

/** Opt-in WebGL acceptance on the real WebView2 surface. Run native-smoke.mjs --campus. */
export async function exerciseNativeCampus({page, project, artifactDir}) {
  await openProjectView(page, project, 'Agent office');
  const office = page.locator('#office-map-tab-office');
  const campus = page.getByTestId('office-campus');
  const canvas = campus.locator('canvas.campus-canvas');
  const sample = campus.getByRole('button',{name:/^Fill the campus/});
  const screenshot = name => page.screenshot({path:join(artifactDir, 'native-campus-'+name+'.png')});
  await office.click();
  await page.locator('.agent-office__empty-state .agent-office__campus-link').click();
  await canvas.waitFor({timeout:60000});
  await sample.click();
  await campus.locator('.campus-connection').filter({hasText:'Sample'}).waitFor();
  const labels = campus.locator('.campus-office-label:visible');
  await labels.first().waitFor();
  const size = await canvas.evaluate(el=>{
    const gl=el.getContext('webgl2');
    return gl && !gl.isContextLost() ? [gl.drawingBufferWidth,gl.drawingBufferHeight] : null;
  });
  assert(size && size.every(n=>n>100),'WebView2 allocated the 3D drawing buffer');
  await screenshot('day');
  const name = await labels.first().getAttribute('title');
  assert(name);
  await labels.first().click();
  const inspector = campus.getByRole('complementary',{name,exact:true});
  await inspector.waitFor();
  const seat = inspector.locator('li button').first();
  await seat.waitFor();
  await campus.locator('button.campus-label:not(.campus-office-label):visible').first().waitFor();
  await screenshot('inside');
  const agent = await seat.locator('span.truncate').first().innerText();
  await seat.click();
  await campus.getByRole('complementary',{name:agent,exact:true}).waitFor();
  await campus.getByRole('button',{name:'Fly back to the whole campus'}).click();
  await inspector.waitFor({state:'detached'});
  await campus.getByRole('combobox',{name:'Time of day'}).selectOption('night');
  await labels.first().waitFor();
  await screenshot('night');
  await office.click();
  await campus.waitFor({state:'detached'});
  await page.locator('#office-map-tab-campus').click();
  await canvas.waitFor();
  await labels.first().waitFor();
  assert.equal(await canvas.count(),1);
  assert.equal(await sample.getAttribute('aria-pressed'),'false');
  await office.click();
  await campus.waitFor({state:'detached'});
  console.log('PASS: WebView2 campus rendering, office and agent selection, night and remount');
  return {size,office:name,agent};
}
