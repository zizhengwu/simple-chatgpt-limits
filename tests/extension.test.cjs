const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = path.resolve(__dirname, '..');
const manifest = require('../manifest.json');

test('installed extension renders, refreshes, and recovers', async () => {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`]
  });
  try {
    let mode = 'normal';
    const requests = [];
    await context.route('https://chatgpt.com/**', async route => {
      const url = new URL(route.request().url());
      requests.push(url.pathname);
      if (url.pathname === '/api/auth/session') {
        return route.fulfill({ json: mode === 'signed-out' ? {} : { accessToken: 'fixture-token' } });
      }
      if (url.pathname === '/backend-api/wham/usage') {
        assert.equal(route.request().headers().authorization, 'Bearer fixture-token');
        if (mode === 'error') return route.fulfill({ status: 503, body: 'Unavailable' });
        const now = Math.floor(Date.now() / 1000);
        const windows = {
          normal: {
            primary_window: { used_percent: 20, reset_at: now + 8130 },
            secondary_window: { used_percent: 35, reset_at: now + 273630 }
          },
          worst: {
            primary_window: { used_percent: 0, reset_at: now + 17970 },
            secondary_window: { used_percent: 0, reset_at: now + 86370 }
          },
          short: {
            primary_window: { used_percent: 99, reset_at: now + 30 },
            secondary_window: { used_percent: 100, reset_at: now - 1 }
          },
          missing: {}
        };
        return route.fulfill({ json: { rate_limit: windows[mode] } });
      }
      return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, 'sidebar.html'), 'utf8') });
    });
    const page = await context.newPage();
    await page.goto('https://chatgpt.com/');
    const badge = page.locator('#chatgpt-limits');
    await page.waitForFunction(() => document.querySelector('#chatgpt-limits')?.textContent.includes('80%'));
    assert.equal(await badge.count(), 1);
    assert.equal(await badge.locator('span').count(), 6);
    assert.equal(await badge.locator('a, button, svg').count(), 0);
    assert.equal(await badge.getAttribute('href'), null);
    assert.equal(await badge.getAttribute('data-layout'), 'horizontal');
    assert.equal(await badge.evaluate(el => getComputedStyle(el).flexDirection), 'row');

    // Expanded 260px footer: badge sits inline to the left of the built-in Usage button.
    const expanded = page.locator('.expanded');
    const usageButton = expanded.getByRole('button', { name: 'Usage' });
    const profileButton = expanded.getByRole('button', { name: 'Open profile menu' });
    const [expBox, badgeBox, usageBox, profileBox] = await Promise.all([
      expanded.boundingBox(),
      badge.boundingBox(),
      usageButton.boundingBox(),
      profileButton.boundingBox()
    ]);
    assert.ok(badgeBox.x >= expBox.x && badgeBox.x + badgeBox.width <= usageBox.x + 0.5);
    assert.ok(usageBox.width > 0 && usageBox.height > 0);
    assert.ok(profileBox.width > 0 && profileBox.height > 0);
    await usageButton.evaluate(button => {
      button.addEventListener('click', () => button.setAttribute('data-clicked', 'true'));
    });
    await usageButton.click();
    assert.equal(await usageButton.getAttribute('data-clicked'), 'true');
    assert.equal(page.url(), 'https://chatgpt.com/');
    assert.ok(!(await badge.getAttribute('aria-label')).includes('fixture-token'));

    const checkNoOverflow = () => badge.evaluate(el => {
      const box = el.getBoundingClientRect();
      return el.scrollWidth <= el.clientWidth + 0.5 &&
        [...el.querySelectorAll('span')].every(span => {
          const r = span.getBoundingClientRect();
          return r.left >= box.left - 0.5 && r.right <= box.right + 0.5;
        });
    });
    assert.equal(await checkNoOverflow(), true);

    const refresh = async next => {
      mode = next;
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    };
    await refresh('worst');
    await page.waitForFunction(() => document.querySelector('#chatgpt-limits')?.textContent.includes('23h59m'));
    assert.ok((await badge.textContent()).includes('4h59m'));
    assert.ok((await badge.textContent()).includes('100%'));
    assert.equal(await checkNoOverflow(), true);

    // Narrowing the expanded sidebar below 210px flips 5h/w vertical via container query.
    await page.evaluate(() => { document.querySelector('.expanded').style.width = '200px'; });
    assert.equal(await badge.evaluate(el => getComputedStyle(el).flexDirection), 'column');
    await page.evaluate(() => { document.querySelector('.expanded').style.width = ''; });
    assert.equal(await badge.evaluate(el => getComputedStyle(el).flexDirection), 'row');

    // Collapsing to the 52px rail moves the badge above the rail Usage button vertically.
    await page.evaluate(() => document.querySelector('aside').setAttribute('data-collapsed', 'true'));
    await page.waitForFunction(() => document.querySelector('#chatgpt-limits')?.dataset.layout === 'vertical', null, { timeout: 5000 });
    assert.equal(await badge.evaluate(el => getComputedStyle(el).flexDirection), 'column');
    const rail = page.locator('nav[data-app-navigation-rail="true"]');
    const railUsage = rail.getByRole('button', { name: 'Usage' });
    const [railBox, railBadgeBox, railUsageBox] = await Promise.all([
      rail.boundingBox(),
      badge.boundingBox(),
      railUsage.boundingBox()
    ]);
    assert.ok(railBadgeBox.x >= railBox.x && railBadgeBox.x + railBadgeBox.width <= railBox.x + railBox.width);
    assert.ok(railBadgeBox.y + railBadgeBox.height <= railUsageBox.y + 0.5);
    assert.equal(await checkNoOverflow(), true);

    // Re-expanding returns it horizontally beside the expanded Usage button.
    await page.evaluate(() => document.querySelector('aside').removeAttribute('data-collapsed'));
    await page.waitForFunction(() => document.querySelector('#chatgpt-limits')?.dataset.layout === 'horizontal', null, { timeout: 5000 });

    await refresh('short');
    await page.waitForFunction(() => document.querySelector('#chatgpt-limits')?.textContent.includes('<1m'));
    assert.ok((await badge.textContent()).includes('now'));
    assert.equal(await checkNoOverflow(), true);
    await refresh('missing');
    await page.waitForFunction(() => document.querySelectorAll('#chatgpt-limits .limits-percent')[0]?.textContent === '—');
    await refresh('error');
    await page.waitForFunction(() => document.querySelector('#chatgpt-limits')?.title.includes('Limits: 503'));
    await refresh('signed-out');
    await page.waitForFunction(() => document.querySelector('#chatgpt-limits')?.title.includes('Sign in to ChatGPT'));
    await refresh('normal');
    await page.waitForFunction(() => document.querySelector('#chatgpt-limits')?.textContent.includes('80%'));
    await badge.evaluate(el => el.remove());
    await page.waitForFunction(() => !!document.querySelector('#chatgpt-limits'), null, { timeout: 5000 });
    assert.equal(await badge.count(), 1);

    // Still mounts in the profile row if the built-in Usage button is absent.
    await page.evaluate(() => {
      document.querySelector('#chatgpt-limits')?.remove();
      document.querySelectorAll('button[aria-label="Usage"]').forEach(b => b.remove());
    });
    await page.waitForFunction(() => !!document.querySelector('#chatgpt-limits'), null, { timeout: 5000 });
    assert.equal(await badge.count(), 1);

    // The userscript and extension share the duplicate-instance guard.
    const requestCount = requests.length;
    await page.addScriptTag({ path: path.join(root, 'chatgpt-limits.user.js') });
    assert.equal(await badge.count(), 1);
    assert.equal(requests.length, requestCount);

    const management = await context.newPage();
    await management.goto('chrome://extensions/');
    const extensionId = await management.evaluate(() => {
      const manager = document.querySelector('extensions-manager').shadowRoot;
      const list = manager.querySelector('extensions-item-list').shadowRoot;
      return [...list.querySelectorAll('extensions-item')]
        .find(item => item.data.name === 'Simple ChatGPT Limits')?.id;
    });
    assert.ok(extensionId, 'Chrome registered the unpacked extension');
    assert.equal(manifest.action, undefined);
    assert.deepEqual(manifest.content_scripts[0].matches, ['https://chatgpt.com/*']);
    assert.equal(manifest.permissions, undefined);
    assert.equal(manifest.host_permissions, undefined);
    assert.equal(manifest.version, fs.readFileSync(path.join(root, 'chatgpt-limits.user.js'), 'utf8').match(/@version\s+(\S+)/)[1]);
  } finally {
    await context.close();
  }
});
