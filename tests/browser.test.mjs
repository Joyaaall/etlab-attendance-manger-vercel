import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

// All API data and credentials below are synthetic test fixtures, not live Etlab results.
const baseURL = process.env.BROWSER_TEST_URL || 'http://127.0.0.1:5001';
let browser;
before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    headless: true,
    args: ['--no-sandbox'],
  });
});
after(async () => { await browser?.close(); });

const register = {
  name: 'Fixture Student', roll_no: '1', university_reg_no: 'TEST-ONLY',
  CST501: { present_hours: '30', total_hours: '36', attendance_percentage: '83.33%' },
  CST502: { present_hours: '18', total_hours: '24', attendance_percentage: '75%' },
  LAB503: { present_hours: '12', total_hours: '14', attendance_percentage: '85.71%' },
  CST504: { present_hours: '7', total_hours: '10', attendance_percentage: '70%' },
  EMPTY: { present_hours: '0', total_hours: '0', attendance_percentage: 'N/A' },
  total_present_hours: '67', total_hours: '84', total_percentage: '79.76%',
};
const importedWeek = Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(day => [day, Object.fromEntries(Array.from({ length: 8 }, (_, index) => [`period-${index + 1}`, { name: 'Free Period' }]))]));
importedWeek.monday['period-1'] = { name: 'CST501 - COMPUTER NETWORKS', teacher: 'Fixture Teacher' };

async function openFixture({ viewport = { width: 1440, height: 950 }, failLogin = false, failPortal = false, keepOnboarding = false } = {}) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date('2026-10-04T06:00:00Z'));
  const errors = [];
  const consoleErrors = [];
  const requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    requests.push({ path, headers: request.headers(), body: request.postDataJSON() });
    let status = 200;
    let body;
    if (path === '/api/portal/check') {
      body = failPortal ? { message: 'This address does not appear to be a supported Etlab student portal.' } : { portal_url: 'https://fixture.etlab.app', hostname: 'fixture.etlab.app' };
      if (failPortal) status = 422;
    } else if (path === '/api/login') {
      body = failLogin ? { message: 'Invalid username or password' } : { token: 'fixture-session-not-a-real-credential', portal_url: 'https://fixture.etlab.app' };
      if (failLogin) status = 401;
    } else if (path === '/api/profile') {
      body = { profile_details: { name: 'Fixture Student', admission_no: 'FIXTURE-ONLY', dob: '', university_roll_no: 'TEST-ONLY' } };
    } else if (path === '/api/semesters') {
      body = { current: 5, semesters: [{ value: 4, label: 'IVth Semester' }, { value: 5, label: 'Vth Semester' }] };
    } else if (path === '/api/attendance') body = register;
    else if (path === '/api/subject-names') body = { subject_names: {} };
    else if (path === '/api/timetable') body = importedWeek;
    else if (path === '/api/logout') body = { message: 'Logged out successfully' };
    else { status = 404; body = { message: 'Unexpected test request' }; }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  });
  // Vercel injects this asset in production; local Flask does not serve it.
  await page.route('**/_vercel/insights/script.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.goto(baseURL);
  if (!keepOnboarding && await page.locator('#onboarding-dialog').isVisible()) {
    await page.locator('#onboarding-skip').click();
  }
  return { context, page, errors, consoleErrors, requests };
}

async function signIn(page) {
  // Fixture-only credentials, unrelated to any real account.
  await page.locator('#portal-url').fill('fixture.etlab.app');
  await page.locator('#portal-submit').click();
  await page.locator('#credentials-step').waitFor({ state: 'visible' });
  await page.locator('#username').fill('fixture-student');
  await page.locator('#password').fill('fixture-password-only');
  await page.locator('#login-submit').click();
  await page.locator('#workspace').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('#subject-rows tr').first().waitFor({ timeout: 5000 });
}

async function capture(page, name, { fullPage = true } = {}) {
  if (!process.env.CAPTURE_SCREENSHOTS) return;
  await mkdir('test-results', { recursive: true });
  await page.screenshot({ path: `test-results/${name}.png`, fullPage, animations: 'disabled' });
}

test('onboarding can be skipped and returns on every fresh visit without tracking', async () => {
  const { context, page, errors } = await openFixture({ viewport: { width: 390, height: 844 }, keepOnboarding: true });
  try {
    const dialog = page.locator('#onboarding-dialog');
    await dialog.waitFor({ state: 'visible' });
    assert.equal(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth), true);
    assert.match(await page.locator('#onboarding-progress').innerText(), /1 \/ 4/);
    assert.match(await page.locator('#onboarding-title').innerText(), /college portal/i);
    await page.locator('#onboarding-next').click();
    assert.match(await page.locator('#onboarding-progress').innerText(), /2 \/ 4/);
    await page.locator('#onboarding-skip').click();
    assert.equal(await dialog.isVisible(), false);
    assert.equal(await page.locator('a[href="https://buymeacoffee.com/joyalaliyas"]').count(), 2);
    const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    assert.doesNotMatch(storage, /onboarding/i);
    await page.reload();
    await dialog.waitFor({ state: 'visible' });
    assert.match(await page.locator('#onboarding-progress').innerText(), /1 \/ 4/);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('onboarding is styled and contained on a short tablet viewport', async () => {
  const { context, page, errors } = await openFixture({ viewport: { width: 796, height: 422 }, keepOnboarding: true });
  try {
    const dialog = page.locator('#onboarding-dialog');
    await dialog.waitFor({ state: 'visible' });
    const layout = await dialog.evaluate(element => {
      const visual = element.querySelector('.onboarding-visual');
      const dialogStyle = getComputedStyle(element);
      const visualStyle = getComputedStyle(visual);
      const rect = element.getBoundingClientRect();
      return {
        display: dialogStyle.display,
        columns: dialogStyle.gridTemplateColumns,
        radius: dialogStyle.borderRadius,
        visualBackground: visualStyle.backgroundColor,
        insideViewport: rect.top >= 0 && rect.bottom <= innerHeight,
      };
    });
    assert.equal(layout.display, 'grid');
    assert.match(layout.columns, /^270px /);
    assert.equal(layout.radius, '14px');
    assert.equal(layout.visualBackground, 'rgb(23, 70, 209)');
    assert.equal(layout.insideViewport, true);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('username login reaches per-subject attendance, and no credentials are persisted', async () => {
  const { context, page, requests, errors } = await openFixture();
  try {
    assert.equal(await page.title(), 'Collegeil Pono | Etlab Attendance Manager');
    assert.equal(await page.locator('#public-info').isVisible(), true);
    assert.equal(await page.locator('a[href*="apidocs"], #formula-button, #formula-note, .connection-note').count(), 0);
    assert.match(await page.locator('#login-screen .wordmark').innerText(), /Attendance Manager/);
    await signIn(page);
    assert.match(await page.locator('.app-header .wordmark').innerText(), /Attendance Manager/);
    assert.equal(await page.locator('#public-info').isVisible(), false);
    assert.equal(await page.locator('#semester').inputValue(), '5');
    assert.equal(await page.locator('#subject-rows tr').count(), 5);
    assert.match(await page.locator('[data-subject="CST501"]').innerText(), /4 hours/);
    assert.match(await page.locator('[data-subject="CST502"]').innerText(), /0 hours/);
    assert.match(await page.locator('[data-subject="CST504"]').innerText(), /2 hours/);
    assert.match(await page.locator('[data-subject="EMPTY"]').innerText(), /Unknown/);
    assert.equal(await page.locator('#password').inputValue(), '');
    const login = requests.find(request => request.path === '/api/login');
    assert.deepEqual(login.body, { portal_url: 'https://fixture.etlab.app', username: 'fixture-student', password: 'fixture-password-only' });
    assert.match(requests.find(request => request.path === '/api/attendance').headers.authorization, /^Bearer fixture-session/);
    const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    assert.doesNotMatch(storage, /fixture-password|fixture-session/);
    await capture(page, 'desktop-attendance-synthetic');
    await page.reload();
    await page.locator('#login-screen').waitFor({ state: 'visible' });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('subject labels use register and monthly names when the timetable omits them', async () => {
  const { context, page, errors } = await openFixture();
  try {
    await page.route('**/api/attendance?semester=5', route => route.fulfill({
      contentType: 'application/json', body: JSON.stringify({ ...register,
        EMPTY: { ...register.EMPTY, subject_name: 'SYNTHETIC PRACTICAL' },
        CST501: { ...register.CST501, subject_name: 'CURRENT REGISTER NAME' },
      }),
    }));
    await page.route('**/api/subject-names?semester=5', route => route.fulfill({
      contentType: 'application/json', body: JSON.stringify({ subject_names: {
        LAB503: 'SYNTHETIC LAB NAME', CST504: 'SYNTHETIC ELECTIVE NAME',
        CST501: 'MONTHLY ALTERNATIVE', GHOST: 'NOT A REGISTER SUBJECT',
      } }),
    }));
    await signIn(page);
    await page.locator('[data-subject="LAB503"] .subject-name').filter({ hasText: 'SYNTHETIC LAB NAME' }).waitFor();
    assert.match(await page.locator('[data-subject="EMPTY"]').innerText(), /SYNTHETIC PRACTICAL/);
    assert.match(await page.locator('[data-subject="EMPTY"]').innerText(), /Unknown/);
    assert.equal(await page.locator('[data-subject="CST501"] .subject-name').innerText(), 'CURRENT REGISTER NAME');
    assert.equal(await page.locator('#subject-rows tr').count(), 5);
    await page.locator('#subject-search').fill('synthetic elective');
    assert.equal(await page.locator('#subject-rows tr').count(), 1);
    await page.locator('.app-nav [data-view="timetable"]').click();
    assert.match(await page.locator('select[data-day="monday"][data-period="0"]').innerText(), /LAB503 · SYNTHETIC LAB NAME/);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('saving a custom timetable computes cumulative full-day and afternoon leave options', async () => {
  const { context, page, errors } = await openFixture();
  try {
    await signIn(page);
    await page.locator('.app-nav [data-view="timetable"]').click();
    for (const day of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']) {
      await page.locator(`[data-clear-day="${day}"]`).click();
    }
    for (const [day, period, subject] of [
      ['monday', 0, 'CST501'], ['monday', 4, 'CST501'], ['monday', 5, 'CST501'],
      ['tuesday', 4, 'CST502'], ['wednesday', 4, 'LAB503'], ['wednesday', 5, 'LAB503'],
    ]) {
      await page.locator(`select[data-day="${day}"][data-period="${period}"]`).selectOption(subject);
    }
    await page.locator('#save-timetable').click();
    assert.match(await page.locator('#timetable-save-status').innerText(), /Saved/);
    await page.locator('.app-nav [data-view="planner"]').click();
    assert.equal(await page.locator('#plan-start').inputValue(), '2026-10-04');
    assert.equal(await page.locator('[data-date="2026-10-04"]').count(), 3);
    await page.locator('#plan-start').fill('2026-11-02');
    await page.locator('#plan-start').dispatchEvent('change');
    const mondayFull = page.locator('[data-date="2026-11-02"][data-leave="full"]');
    assert.equal(await mondayFull.isEnabled(), true);
    assert.equal(await page.locator('[data-date="2026-11-03"][data-leave="afternoon"]').isEnabled(), false);
    await mondayFull.click();
    assert.equal(await page.locator('[data-date="2026-11-09"][data-leave="full"]').isEnabled(), false);
    assert.equal(await page.locator('[data-date="2026-11-09"][data-leave="afternoon"]').isEnabled(), false);
    assert.match(await page.locator('#plan-impact').innerText(), /76\.9/);
    await page.locator('#clear-plan').click();
    await page.locator('[data-date="2026-11-02"][data-leave="afternoon"]').click();
    assert.equal(await page.locator('[data-date="2026-11-09"][data-leave="afternoon"]').isEnabled(), true);
    await page.locator('[data-date="2026-11-09"][data-leave="afternoon"]').click();
    assert.match(await page.locator('#plan-impact').innerText(), /75/);
    assert.match(await page.locator('#plan-heading').innerText(), /at or above target/i);
    assert.equal(await page.locator('#selected-plan li').count(), 2);
    // Partial-day coverage: skip morning still works and is allowed independently.
    await page.locator('#clear-plan').click();
    const mondayMorning = page.locator('[data-date="2026-11-02"][data-leave="morning"]');
    assert.equal(await mondayMorning.isEnabled(), true);
    await mondayMorning.click();
    assert.equal(await page.locator('#selected-plan li').count(), 1);
    assert.match(await page.locator('#selected-plan').innerText(), /Skip periods/);
    await page.evaluate(() => scrollTo(0, 0));
    await capture(page, 'desktop-planner-synthetic', { fullPage: false });
    await page.locator('#target').fill('90');
    await page.locator('#target').dispatchEvent('change');
    assert.match(await page.locator('#plan-heading').innerText(), /below target/i);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('project classes updates a standalone forecast, validates hours, and resets', async () => {
  const { context, page, errors } = await openFixture();
  try {
    await signIn(page);
    const details = page.locator('#project-classes');
    assert.equal(await details.count(), 1, 'Attendance has the expandable project classes section');
    assert.equal(await details.getAttribute('open'), null);
    await details.locator('summary').click();
    const row = page.locator('[data-projection="CST501"]');
    const future = row.locator('[data-field="future"]');
    const attend = row.locator('[data-field="attend"]');
    assert.equal(await future.inputValue(), '0');
    await future.fill('8');
    await attend.fill('8');
    assert.match(await row.locator('.projection-result').innerText(), /38 \/ 44 hours/);
    assert.match(await row.locator('.projection-result').innerText(), /6 more hours you could miss/);
    assert.match(await page.locator('[data-subject="CST501"]').innerText(), /30 \/ 36/);
    for (const value of ['', '-1', '1.5', '9007199254740992']) {
      await future.fill(value);
      assert.equal(await future.getAttribute('aria-invalid'), 'true', value);
      assert.doesNotMatch(await row.locator('.projection-result').innerText(), /38 \/ 44/);
    }
    await future.fill('2');
    assert.equal(await attend.getAttribute('aria-invalid'), 'true');
    assert.ok(await attend.getAttribute('aria-describedby'));
    await attend.fill('0');
    assert.equal(await attend.getAttribute('aria-invalid'), 'false');
    await page.locator('#target').fill('100');
    await page.locator('#target').dispatchEvent('change');
    assert.match(await row.locator('.projection-result').innerText(), /Cannot reach 100%/);
    await page.locator('#reset-projections').click();
    assert.equal(await future.inputValue(), '0');
    assert.equal(await attend.inputValue(), '0');
    assert.match(await page.locator('[data-projection="EMPTY"] .projection-result').innerText(), /unavailable/i);
    const storage = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    assert.doesNotMatch(storage, /projection|future|willAttend/);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('projection drafts survive label enrichment and stay isolated from dated leave', async () => {
  const { context, page, errors } = await openFixture();
  let releaseNames;
  const gate = new Promise(resolve => { releaseNames = resolve; });
  try {
    await page.route('**/api/subject-names?semester=5', async route => {
      await gate;
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ subject_names: { CST501: 'ENRICHED SUBJECT' } }) });
    });
    await signIn(page);
    await page.locator('#project-classes summary').click();
    const future = page.locator('[data-projection="CST501"] [data-field="future"]');
    await future.fill('8');
    await future.focus();
    await future.evaluate(input => { window.fixtureInput = input; });
    releaseNames();
    await page.locator('[data-projection="CST501"] .subject-name').filter({ hasText: 'ENRICHED SUBJECT' }).waitFor();
    assert.equal(await future.inputValue(), '8');
    assert.equal(await future.evaluate(input => input === window.fixtureInput && document.activeElement === input), true);
    await page.locator('.app-nav [data-view="timetable"]').click();
    for (const day of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']) await page.locator(`[data-clear-day="${day}"]`).click();
    await page.locator('select[data-day="monday"][data-period="0"]').selectOption('CST502');
    await page.locator('#save-timetable').click();
    await page.locator('.app-nav [data-view="planner"]').click();
    const plannerBefore = await page.locator('#planner-days').innerText();
    assert.equal(await page.locator('[data-date="2026-10-05"][data-leave="full"]').isEnabled(), false);
    await page.locator('.app-nav [data-view="attendance"]').click();
    await page.locator('[data-projection="CST502"] [data-field="future"]').fill('100');
    await page.locator('[data-projection="CST502"] [data-field="attend"]').fill('100');
    await page.locator('.app-nav [data-view="planner"]').click();
    assert.equal(await page.locator('#planner-days').innerText(), plannerBefore);
    assert.equal(await page.locator('[data-date="2026-10-05"][data-leave="full"]').isEnabled(), false);
    assert.deepEqual(errors, []);
  } finally { releaseNames(); await context.close(); }
});

test('projection drafts clear on attendance refresh, failed loads, semester changes, account changes and reload', async () => {
  const { context, page, errors } = await openFixture();
  try {
    await signIn(page);
    await page.locator('#project-classes summary').click();
    const future = page.locator('[data-projection="CST501"] [data-field="future"]');
    await future.fill('123');
    await page.locator('#refresh-button').click();
    await page.locator('#refresh-button:not([disabled])').waitFor();
    assert.equal(await future.inputValue(), '0');
    await future.fill('123');
    await page.locator('#semester').selectOption('4');
    await page.locator('#refresh-button:not([disabled])').waitFor();
    assert.equal(await future.inputValue(), '0');
    await future.fill('123');
    await page.route('**/api/attendance?semester=5', route => route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ message: 'Fixture unavailable' }) }));
    await page.locator('#semester').selectOption('5');
    await page.locator('#workspace-error').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#projection-rows input').count(), 0);
    await page.unroute('**/api/attendance?semester=5');
    await page.locator('#refresh-button').click();
    await page.locator('#refresh-button:not([disabled])').waitFor();
    assert.equal(await future.inputValue(), '0');
    await future.fill('123');
    await page.route('**/api/attendance?semester=5', route => route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ message: 'Fixture refresh unavailable' }) }));
    await page.locator('#refresh-button').click();
    await page.locator('#refresh-button:not([disabled])').waitFor();
    assert.equal(await page.locator('#projection-rows input').count(), 0);
    await page.unroute('**/api/attendance?semester=5');
    await page.locator('#refresh-button').click();
    await page.locator('#refresh-button:not([disabled])').waitFor();
    await future.fill('123');
    await page.locator('#logout-button').click();
    assert.equal(await page.locator('#projection-rows input').count(), 0);
    await page.route('**/api/profile', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ profile_details: { name: 'Other Fixture', admission_no: 'OTHER-FIXTURE' } }) }));
    await page.locator('#username').fill('other-fixture');
    await page.locator('#password').fill('fixture-password-only');
    await page.locator('#login-submit').click();
    await page.locator('#subject-rows tr').first().waitFor();
    assert.equal(await future.inputValue(), '0');
    await page.locator('#project-classes summary').click();
    await future.fill('123');
    await page.reload();
    await page.locator('#onboarding-skip').click();
    await signIn(page);
    assert.equal(await future.inputValue(), '0');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('projected class cards keep labels, fields and outcomes inside a narrow mobile viewport', async () => {
  const { context, page, errors } = await openFixture({ viewport: { width: 320, height: 740 } });
  try {
    await signIn(page);
    await page.locator('#project-classes summary').focus();
    await page.keyboard.press('Enter');
    const row = page.locator('[data-projection="CST501"]');
    await row.locator('[data-field="future"]').fill('8');
    await row.locator('[data-field="attend"]').fill('8');
    assert.match(await row.locator('.projection-result').innerText(), /38 \/ 44 hours/);
    for (const locator of [row, row.locator('.projection-result'), ...await row.locator('input').all(), ...await row.locator('.projection-field>span').all()]) {
      const box = await locator.boundingBox();
      assert.ok(box && box.x >= 18 && box.x + box.width <= 302, JSON.stringify(box));
    }
    for (const input of await row.locator('input').all()) assert.ok((await input.boundingBox()).height >= 44);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await capture(page, 'mobile-projected-classes-synthetic');
    await page.setViewportSize({ width: 1440, height: 950 });
    await capture(page, 'desktop-projected-classes-synthetic');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('wrong credentials show a recoverable login error', async () => {
  const { context, page, errors } = await openFixture({ failLogin: true });
  try {
    await page.locator('#portal-url').fill('fixture.etlab.app');
    await page.locator('#portal-submit').click();
    await page.locator('#username').fill('fixture-student');
    await page.locator('#password').fill('fixture-password-only');
    await page.locator('#login-submit').click();
    await page.locator('#login-error').waitFor({ state: 'visible' });
    assert.match(await page.locator('#login-error').innerText(), /Invalid username or password/);
    assert.equal(await page.locator('#login-submit').isEnabled(), true);
    assert.equal(await page.locator('#password').inputValue(), '');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('unsupported college portal stays on the portal step', async () => {
  const { context, page, errors } = await openFixture({ failPortal: true });
  try {
    await page.locator('#portal-url').fill('not-etlab.example');
    await page.locator('#portal-submit').click();
    await page.locator('#portal-error').waitFor({ state: 'visible' });
    assert.match(await page.locator('#portal-error').innerText(), /supported Etlab student portal/i);
    assert.equal(await page.locator('#credentials-step').isVisible(), false);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('mobile layout fits the viewport and keyboard navigation remains available', async () => {
  const { context, page, errors } = await openFixture({ viewport: { width: 390, height: 844 } });
  try {
    await capture(page, 'mobile-login');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Skip to content');
    await signIn(page);
    await capture(page, 'mobile-attendance-synthetic');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const mobileBudget = await page.locator('.attendance-table td:nth-child(4)').first().boundingBox();
    assert.ok(mobileBudget && mobileBudget.x >= 0 && mobileBudget.x + mobileBudget.width <= 390);
    await page.locator('#target').focus();
    assert.notEqual(await page.locator('.number-field').evaluate(element => getComputedStyle(element).outlineStyle), 'none');
    await page.locator('.app-nav [data-view="timetable"]').click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const clearDay = await page.locator('[data-clear-day="monday"]').boundingBox();
    assert.ok(clearDay && clearDay.height >= 44);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('semester changes replace subjects and counts, not only the selected label', async () => {
  const { context, page, errors, consoleErrors } = await openFixture();
  try {
    await page.route('**/api/attendance?semester=4', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      SUB401: { present_hours: '4', total_hours: '10', attendance_percentage: '40%', subject_name: 'SEMESTER FOUR ONLY' },
    }) }));
    await signIn(page);
    assert.match(await page.locator('[data-subject="CST501"]').innerText(), /30 \/ 36/);
    const response = page.waitForResponse('**/api/attendance?semester=4');
    await page.locator('#semester').selectOption('4');
    await response;
    await page.locator('[data-subject="SUB401"]').waitFor();
    assert.match(await page.locator('#subject-rows').innerText(), /SEMESTER FOUR ONLY/);
    assert.match(await page.locator('#subject-rows').innerText(), /4 \/ 10/);
    assert.equal(await page.locator('[data-subject="CST501"]').count(), 0);
    assert.equal(await page.locator('#overall-percentage').innerText(), '40%');
    assert.match(await page.locator('#snapshot-line').innerText(), /Semester 4/);
    await page.locator('#semester').selectOption('5');
    await page.locator('[data-subject="CST501"]').waitFor();
    assert.equal(await page.locator('[data-subject="SUB401"]').count(), 0);
    assert.deepEqual(errors, []);
    assert.deepEqual(consoleErrors, []);
  } finally { await context.close(); }
});

test('a failed semester switch never inherits the previous semester timetable', async () => {
  const { context, page, errors } = await openFixture();
  try {
    await signIn(page);
    await page.locator('.app-nav [data-view="timetable"]').click();
    await page.locator('[data-clear-day="monday"]').click();
    await page.locator('select[data-day="monday"][data-period="0"]').selectOption('CST501');
    await page.locator('#save-timetable').click();
    await page.route('**/api/attendance?semester=4', route => route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ message: 'Fixture semester unavailable' }) }));
    await page.locator('#semester').selectOption('4');
    await page.locator('#workspace-error').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#subject-rows tr').count(), 0);
    assert.equal(await page.locator('#overall-percentage').innerText(), '—');
    assert.equal(await page.locator('#projection-rows input').count(), 0);
    assert.equal(await page.locator('select[data-day="monday"][data-period="0"]').inputValue(), '?');
    await page.locator('.app-nav [data-view="planner"]').click();
    assert.equal(await page.locator('#planner-days').isVisible(), false);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
