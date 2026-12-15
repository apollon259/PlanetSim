const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path'),
  { pathToFileURL } = require('node:url');
(async () => {
  const browser = await chromium.launch({
    channel: 'msedge',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 850 } }),
      errors = [];
    page.on('pageerror', (e) => console.error(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') {
        console.error(m.text().slice(0, 1400));
        if (/shader|cloudLab/i.test(m.text())) errors.push(m.text());
      }
    });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../../dist/PlanetSim.html')).href, {
      waitUntil: 'domcontentloaded',
      timeout: 90000,
    });
    async function menu(id) {
      await page.getByRole('button', { name: 'Ansicht', exact: true }).click();
      await page.locator(id).click();
    }
    await menu('#viewCloudLab');
    const frame = await (await page.locator('#planetSimViewer').elementHandle()).contentFrame();
    const panel = frame.locator('#cloudLab');
    await panel.waitFor({ timeout: 60000 });
    await frame.waitForFunction(() => document.querySelector('#cloudLab')?.dataset.ready === 'true', null, {
      timeout: 160000,
    });
    const change = async (id, value) => {
      const before = await panel.getAttribute('data-frame');
      await frame.locator(id).selectOption(value);
      await frame.waitForFunction(
        (n) => Number(document.querySelector('#cloudLab').dataset.frame) > n,
        Number(before),
      );
    };
    const shots = path.resolve(__dirname, '../../artifacts');
    const shot = async (name) =>
      page
        .locator('#planetSimViewer')
        .screenshot({ path: path.join(shots, 'Wolkenvergleich_' + name + '.png') });
    await change('#labLook', 'top');
    const clock = await panel.getAttribute('data-time');
    for (const [mode, name] of [
      ['0', 'Alt'],
      ['3', 'Licht'],
      ['1', 'Meteoros'],
      ['4', 'Wetterfeld'],
    ]) {
      await change('#labStyle', mode);
      assert.equal(await panel.getAttribute('data-time'), clock);
      if (mode === '4') await change('#labImage', { index: 1 });
      await shot(name);
    }
    await change('#labImage', { index: 0 });
    await change('#labStyle', '1');
    for (const [direction, name] of [
      ['below', 'Unten'],
      ['side', 'Seitlich'],
    ]) {
      await change('#labLook', direction);
      await shot(name);
    }
    await change('#labField', 'bank');
    await change('#labStep', '.35');
    assert.equal(await panel.getAttribute('data-time'), clock);
    await frame.locator('#labApply').click();
    await frame.evaluate(() =>
      PlanetSim3.importProfile({
        ...PlanetSim3.exportProfile(),
        profile: PlanetSim3Core.generateProfile(240923, 'temperate'),
      }),
    );
    await menu('#viewForge');
    assert.equal(await frame.evaluate(() => CloudLab.active), false);
    await menu('#viewPlanetSim');
    assert.equal(await frame.evaluate(() => CloudLab.active), false);
    await frame.waitForFunction(
      () => {
        const s = PlanetSim3.snapshot();
        return (
          !s.contextLost &&
          s.atmosphere?.refinedEdges === false &&
          s.atmosphere.cloudStepScale === 0.35 &&
          s.atmosphere.cloudStyle === 1 &&
          s.atmosphere.fineField &&
          s.drawCalls > 0
        );
      },
      null,
      { timeout: 120000 },
    );
    await menu('#viewCloudLab');
    await frame.waitForFunction(() => document.querySelector('#cloudLab').dataset.ready === 'true');
    await change('#labStep', '1');
    await frame.locator('#labFront').check();
    await frame.locator('#labApply').click();
    await menu('#viewPlanetSim');
    await frame.waitForFunction(() => {
      const a = PlanetSim3.snapshot().atmosphere;
      return a?.refinedEdges === true && a.cloudStepScale === 1;
    });
    assert.deepEqual(errors, []);
    console.log(
      'PASS: three weather views, opacity, fixture, step control, frozen time, both viewport switches',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
