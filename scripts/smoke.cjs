// End-to-end smoke test against a running server (default http://localhost:3001).
// Usage: node scripts/smoke.cjs [baseUrl] [screenshotDir]
const { chromium } = require('playwright');

const base = process.argv[2] || 'http://localhost:3001';
const shots = process.argv[3];

(async () => {
  const browser = await chromium.launch();
  const fail = (msg) => {
    console.error('FAIL:', msg);
    process.exitCode = 1;
  };
  try {
    const a = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const b = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const pa = await a.newPage();
    await pa.goto(base);
    await pa.waitForSelector('.mrow-live');
    if (shots) await pa.screenshot({ path: `${shots}/home.png`, fullPage: true });

    // Open a live CS2 match and check the score moves.
    await pa.goto(`${base}/?game=cs2`);
    await pa.click('.mrow-live');
    await pa.waitForSelector('.map-score-num');
    const before = await pa.textContent('.rounds');
    await pa.waitForFunction((prev) => document.querySelector('.rounds')?.textContent !== prev, before, { timeout: 15000 });
    console.log('ok: live round history updates');
    const url = pa.url();

    // Two users chat in the same match.
    const user = `u${Date.now().toString(36)}`;
    for (const [ctx, name] of [[a, `${user}a`], [b, `${user}b`]]) {
      const p = ctx === a ? pa : await b.newPage();
      await p.goto(`${base}/register`);
      await p.fill('input[autocomplete=username]', name);
      await p.fill('input[type=email]', `${name}@example.com`);
      await p.fill('input[type=password]', 'password123');
      await p.click('button.btn');
      await p.waitForSelector(`text=${name}`);
      await p.goto(url);
      await p.waitForSelector('.chat-form input');
    }
    const pb = b.pages()[0];
    await pa.fill('.chat-form input', 'good round');
    await pa.press('.chat-form input', 'Enter');
    await pb.waitForSelector('.chat-body:text("good round")', { timeout: 5000 });
    console.log('ok: chat message reached the second user');
    if (shots) await pa.screenshot({ path: `${shots}/match-cs2.png`, fullPage: true });

    // LoL and Valorant match pages render their panels.
    for (const [game, sel] of [['lol', '.lol-head'], ['valorant', '.map-score']]) {
      await pa.goto(`${base}/?game=${game}`);
      await pa.click('.mrow-live');
      await pa.waitForSelector(sel);
      console.log(`ok: ${game} live panel`);
      if (shots) await pa.screenshot({ path: `${shots}/match-${game}.png`, fullPage: true });
    }

    // Player page from the table.
    await pa.click('table.data tbody a');
    await pa.waitForSelector('.facts');
    console.log('ok: player page');
    if (shots) await pa.screenshot({ path: `${shots}/player.png`, fullPage: true });

    // Phone width.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pp = await phone.newPage();
    await pp.goto(`${base}/?game=lol`);
    await pp.click('.mrow-live');
    await pp.waitForSelector('.lol-head');
    const overflow = await pp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    if (overflow) fail('horizontal scroll on phone width');
    else console.log('ok: no horizontal scroll at 390px');
    if (shots) await pp.screenshot({ path: `${shots}/phone-lol.png`, fullPage: true });
    await pp.goto(base);
    if (shots) await pp.screenshot({ path: `${shots}/phone-home.png`, fullPage: true });
  } catch (err) {
    fail(err.message);
  } finally {
    await browser.close();
  }
})();
