const { chromium, expect } = require('@playwright/test');
const { spawn, spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { createServer: createSocket } = require('node:net');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { once } = require('node:events');

const repo = path.resolve(__dirname, '..');
const web = path.join(repo, 'apps/web');
const service = path.join(repo, 'apps/agno-service');
const host = '127.0.0.1';
const delay = (ms) => new Promise((done) => setTimeout(done, ms));
const timeout = 20_000;
const exact = (scope, name) => scope.getByRole('button', { name, exact: true });

async function availablePort() {
  const socket = createSocket();
  socket.listen(0, host);
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

function startApi(dataDir, apiPort, webPort) {
  const requestedPython = process.env.AGNO_TEST_PYTHON;
  const python = requestedPython || path.join(service, '.venv/bin/python');
  const backendArgs = [
    '-m',
    'uvicorn',
    'server:app',
    '--host',
    host,
    '--port',
    String(apiPort),
  ];
  const local =
    requestedPython ||
    (existsSync(python) &&
      spawnSync(python, ['-c', 'import uvicorn, agno'], { stdio: 'ignore' })
        .status === 0);
  const command = local ? python : 'uv';
  const args = local
    ? backendArgs
    : [
        'run',
        '--project',
        service,
        '--frozen',
        '--python',
        '3.12',
        'python',
        ...backendArgs,
      ];
  const child = spawn(command, args, {
    cwd: service,
    env: {
      ...process.env,
      AGNO_DATA_DIR: dataDir,
      AGNO_PORT: String(apiPort),
      AGNO_WEB_PORT: String(webPort),
      AGNO_API_KEY: '',
      DSH_API_KEY: '',
      UV_PROJECT_ENVIRONMENT: path.join(dataDir, 'python-env'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let tail = '';
  child.stdout.on('data', (data) => {
    tail = (tail + data).slice(-5000);
  });
  child.stderr.on('data', (data) => {
    tail = (tail + data).slice(-5000);
  });
  child.on('error', (error) => {
    tail += error.message;
  });
  return { child, logs: () => tail };
}

async function ready(url, api) {
  const until = Date.now() + 120_000;
  while (
    api.child.exitCode === null &&
    !api.child.signalCode &&
    Date.now() < until
  ) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (response.ok && (await response.json()).status === 'ready') return;
    } catch {
      /* 等待本次启动的后端。 */
    }
    await delay(200);
  }
  throw Error('独立后端未就绪。\n' + api.logs());
}

async function stop(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode) return;
  const exit = once(child, 'exit').catch(() => {});
  process.kill(-child.pid, 'SIGTERM');
  await Promise.race([exit, delay(2500)]);
  if (child.exitCode === null && !child.signalCode) {
    process.kill(-child.pid, 'SIGKILL');
    await exit;
  }
}

async function fixture(run) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'caixiaozhi-employee-'));
  let vite, browser, api;
  try {
    const apiPort = await availablePort();
    let webPort = await availablePort();
    while (webPort === apiPort) webPort = await availablePort();
    const backend = 'http://' + host + ':' + apiPort;
    const origin = 'http://' + host + ':' + webPort;
    api = startApi(dataDir, apiPort, webPort);
    await ready(backend + '/api/local/health', api);
    const { createServer } = await import(
      pathToFileURL(require.resolve('vite', { paths: [web] })).href
    );
    vite = await createServer({
      configFile: path.join(web, 'vite.agent.config.ts'),
      cacheDir: path.join(dataDir, 'node_modules/.vite'),
      logLevel: 'error',
      server: {
        host,
        port: webPort,
        strictPort: true,
        proxy: { '/api/local': { target: backend, changeOrigin: true } },
      },
    });
    await vite.listen();
    browser = await chromium.launch({
      channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const errors = [];
    context.on('page', (page) =>
      page.on('pageerror', (err) => errors.push(err.stack || err.message)),
    );
    try {
      await run(context, origin);
    } catch (error) {
      const page = context.pages().at(-1);
      if (errors.length) console.error('浏览器异常', errors);
      if (page)
        console.error((await page.locator('body').ariaSnapshot()).slice(-6000));
      throw error;
    }
    expect(errors).toEqual([]);
  } finally {
    if (browser) await browser.close();
    if (vite) await vite.close();
    if (api) await stop(api.child);
    await rm(dataDir, { recursive: true, force: true });
  }
}

async function data(context, origin, suffix) {
  const response = await context.request.get(
    origin + '/api/local/employee/' + suffix,
  );
  expect(response.ok()).toBeTruthy();
  return response.json();
}

async function waitForItem(context, origin, archived, match) {
  const read = async () => {
    if (!archived) return data(context, origin, 'state');
    const listed = await data(context, origin, 'archive');
    const items = await Promise.all(
      listed.items.map(
        async (entry) =>
          (await data(context, origin, 'items/' + encodeURIComponent(entry.id)))
            .item,
      ),
    );
    return { items };
  };
  let found;
  await expect
    .poll(
      async () => {
        found = (await read()).items.find(match);
        return Boolean(found);
      },
      { timeout },
    )
    .toBe(true);
  return found;
}

async function assertWidth(page, width) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.clientWidth))
    .toBe(width);
  try {
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth), {
        timeout: 3500,
      })
      .toBeLessThanOrEqual(width + 1);
  } catch (error) {
    const spilling = await page.evaluate(() =>
      [...document.body.querySelectorAll('*')]
        .map((el) => ({
          element: el.tagName + '.' + el.className,
          right: Math.round(el.getBoundingClientRect().right),
        }))
        .filter((el) => el.right > window.innerWidth + 1)
        .slice(0, 14),
    );
    console.error('横向溢出的元素', spilling);
    throw error;
  }
}

async function journey(context, origin) {
  const employeeUrl = origin + '/agent.html#employee';
  let page = await context.newPage();
  await page.goto(employeeUrl);
  await expect(
    page.getByRole('textbox', { name: '给你的小智发消息' }),
  ).toBeVisible({ timeout });
  await page.close();

  const chat = await context.newPage();
  await openChenxi(chat, origin);
  const tripText = '下周一起去北京出差吧';
  await sendSource(chat, tripText);
  const trip = await waitForItem(
    context,
    origin,
    false,
    (item) => item.ref?.type === 'draft' && item.origin?.question === tripText,
  );
  expect(trip.source).toBe('hiklink');

  page = await context.newPage();
  await page.goto(employeeUrl);
  const root = page.getByRole('region', { name: '你的小智工作台' });
  await expect(root.getByRole('log')).toContainText(trip.title, { timeout });
  await expect(root.getByRole('log')).toContainText('陈曦希望与你安排出差');
  await expect(root.locator('.ew-chat h1, .ew-message > img')).toHaveCount(0);
  const bubble = root.locator('.ew-message.assistant .ew-message-body > p').last();
  const background = await bubble.evaluate(el => getComputedStyle(el).backgroundColor);
  expect(background).not.toBe('rgba(0, 0, 0, 0)');
  const bounds = await root.locator('aside.ew-floating').boundingBox();
  expect(bounds.y).toBeGreaterThan(0);
  expect(bounds.y + bounds.height).toBeLessThan(page.viewportSize().height);
  const overview = root.getByRole('complementary', { name: '工作概览' });
  const drawer = root.getByRole('dialog', { name: '工作详情' });
  await expect(overview.locator('.ew-pending').first().locator('small')).toContainText(/\d/);
  await overview.locator('.ew-row').first().click();
  await exact(drawer, '返回工作概览').click();
  await expect(drawer).toHaveCount(0);
  await exact(overview, '查看全部待处理').click();
  await drawer.locator('.ew-row').first().click();
  const footer = drawer.locator('.ew-drawer-footer');
  const before = await footer.boundingBox();
  await drawer.locator('.ew-item-scroll').evaluate(el => el.scrollTop = el.scrollHeight);
  expect((await footer.boundingBox()).y).toBe(before.y);
  expect(Math.abs(before.y + before.height - page.viewportSize().height)).toBeLessThan(2);
  await exact(drawer, '返回事项列表').click();
  await expect(drawer.locator('.ew-row').first()).toBeVisible();
  await exact(drawer, '关闭详情').click();
  await checkDraft(page, root, trip);

  const policy = '北京出差住宿标准是多少？';
  await sendSource(chat, policy);
  const done = await waitForItem(
    context,
    origin,
    true,
    (item) => item.origin?.question === policy,
  );
  expect(done.result.receipt.id).toBeTruthy();
  await expect(
    chat.getByRole('region', { name: '私聊消息' }).getByText(/600/).last(),
  ).toBeVisible({ timeout });
  const state = await data(context, origin, 'state');
  expect(state.messages.some((message) => message.itemId === done.id)).toBe(
    false,
  );
  await checkArchive(page, root, done, policy);

  const question = '我的酒店费用超标了可以直接报吗？';
  await sendSource(chat, question);
  const review = await waitForItem(
    context,
    origin,
    false,
    (item) => item.origin?.question === question,
  );
  await expect(root.getByRole('log')).toContainText(review.title, { timeout });
  const reply = '请补充酒店账单和超标说明，我来和财务核实。';
  await confirmReply(page, root, review, reply);
  await expect(
    chat
      .getByRole('region', { name: '私聊消息' })
      .getByText(reply, { exact: true }),
  ).toBeVisible({ timeout });
  const confirmed = await waitForItem(
    context,
    origin,
    true,
    (item) => item.id === review.id,
  );
  expect(confirmed.result.reply).toBe(reply);
  expect(confirmed.result.receipt.id).toBeTruthy();

  await checkHandoff(context, origin, page, root, chat);
  await checkRule(page, root);
  await checkHistoryPages(context, origin, root, trip);
  await exact(page.locator('#workspace-navigation'), '新建会话').click();
  await expect(root).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(reply);
  await expect(page.locator('main')).not.toContainText(tripText);
  const fresh = await data(context, origin, 'state');
  expect(fresh.items.some((item) => item.id === trip.id)).toBe(true);
  await page.goto(employeeUrl);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    root.getByRole('textbox', { name: '给你的小智发消息' }),
  ).toBeVisible({ timeout });
  await expect(root.locator('.ew-task-card[data-item-id="' + review.id + '"] .ew-task-actions button').last()).toBeDisabled();
  await assertWidth(page, 390);
  await checkMobileDetails(page, root);
  await assertWidth(page, 390);
  await chat.setViewportSize({ width: 390, height: 844 });
  await assertWidth(chat, 390);
}

async function checkHandoff(context, origin, page, root, chat) {
  const question = '住宿超过标准，需要本人核对特殊情况。';
  await sendSource(chat, question);
  const item = await waitForItem(context, origin, false, (i) => i.origin?.question === question);
  await page.goto(origin + '/agent.html#employee?item=' + item.id);
  const detail = root.locator('.ew-item-detail');
  await exact(detail, '人工接手').click();
  const input = detail.getByRole('textbox', { name: '我的办理记录（选填）' });
  const progress = '已同陈曦电话核对入住日期。';
  await input.fill(progress);
  await exact(detail, '保存进展').click();
  await expect(detail.locator('.ew-history')).toContainText(progress, { timeout });
  const outcome = '陈曦补齐了材料，已完成核对。';
  await input.fill(outcome);
  await exact(detail, '确认办结').click();
  await expect(detail.locator('.ew-history')).toContainText(outcome, { timeout });
  await expect(input).toHaveCount(0);
  const archived = await waitForItem(context, origin, true, (i) => i.id === item.id);
  expect(archived.result.handlingNote).toBe(outcome);
  expect(archived.result.receipt).toBeUndefined();
  await expect(chat.getByRole('region', { name: '私聊消息' })).not.toContainText(progress);
  await exact(root, '关闭详情').click();
}

async function openChenxi(chat, origin) {
  await chat.goto(origin + '/hiklink.html?as=chenxi&thread=dm-chenxi');
  await expect(chat.getByRole('combobox', { name: '当前身份' })).toHaveValue(
    'chenxi',
    { timeout },
  );
  await expect(chat.getByRole('textbox', { name: '消息内容' })).toBeVisible({
    timeout,
  });
}

async function sendSource(chat, value) {
  const field = chat.getByRole('textbox', { name: '消息内容' });
  await field.fill(value);
  await exact(chat, '发送').click();
  await expect(
    chat
      .getByRole('region', { name: '私聊消息' })
      .getByText(value, { exact: true })
      .first(),
  ).toBeVisible({ timeout });
}

async function checkArchive(page, root, archived, question) {
  await exact(root, '已办归档').click();
  const search = root.getByRole('searchbox', { name: '搜索已办归档' });
  await search.fill(question);
  await root
    .getByRole('button')
    .filter({ hasText: archived.title })
    .last()
    .click();
  const detail = root.locator('.ew-item-detail');
  await expect(detail).toContainText(question);
  await expect(detail).toContainText(archived.result.receipt.id);
  await expect(detail).toContainText(archived.result.basis.quote);
  await expect(detail.getByRole('textbox')).toHaveCount(0);
  await expect(detail.getByRole('button')).toHaveCount(0);
  await expect(page).toHaveURL(/#employee/);
  await exact(root, '关闭详情').click();
}

async function confirmReply(page, root, review, answer) {
  const card = root.getByRole('log').locator('.ew-task-card[data-item-id="' + review.id + '"]').last();
  await card.getByRole('button', { name: '查看明细：' + review.title }).click();
  await expect(root.locator('.ew-item-detail')).toBeVisible();
  await exact(root, '关闭详情').click();
  await card.locator('.ew-task-actions button').click();
  const detail = root.getByRole('dialog', { name: '核对回复' });
  await detail.getByRole('textbox', { name: '回复内容' }).fill(answer);
  await exact(detail, '确认回复').click();
  await expect(root.getByRole('dialog')).toContainText('已回传', { timeout });
  await exact(root, '关闭办理窗口').click();
  await expect(card.locator('.ew-task-actions button')).toBeDisabled();
  await card.getByRole('button', { name: '查看明细：' + review.title }).click();
  await expect(root.locator('.ew-item-detail')).toContainText(answer);
  await exact(root, '关闭详情').click();
}

async function checkRule(page, root) {
  await exact(root, '管理小智').click();
  const dialog = page.getByRole('dialog', { name: '管理小智' });
  await exact(dialog, '工作规则').click();
  await exact(dialog, '新增规则').click();
  await dialog
    .getByRole('textbox', { name: '工作规则内容' })
    .fill('每周五下午三点汇总我的待报销事项');
  await exact(dialog, '预览规则').click();
  await expect(dialog).toContainText('15:00');
  await expect(dialog).toContainText('待确认');
  await exact(dialog, '确认启用').click();
  await expect(dialog).toContainText('已启用');
  await exact(dialog, '暂停规则').click();
  await expect(dialog).toContainText('已暂停');
  await exact(dialog, '关闭管理小智').click();
}

async function checkHistoryPages(context, origin, root, trip) {
  await root.getByRole('button', { name: /私聊协作记录/ }).click();
  const panel = root.getByRole('dialog', { name: '工作详情' });
  await panel.getByRole('button').filter({ hasText: trip.title }).click();
  await expect(panel.locator('.ew-item-detail')).toContainText(
    trip.origin.question,
  );
  const drawer = await panel.boundingBox();
  expect(drawer.width).toBeGreaterThan(340);
  await expect(exact(panel, '打开草稿')).toBeVisible();
  await exact(panel, '关闭详情').click();

  // 通过源系统产生超过一页的只读回执；员工工作台始终使用正常分页入口。
  const msgPath = origin + '/api/local/hiklink-sim/threads/dm-chenxi/messages';
  const phrase = '分页样本';
  for (let i = 1; i <= 31; i++) {
    const response = await context.request.post(msgPath, {
      data: {
        actor: 'chenxi',
        content: '北京出差住宿标准是多少？' + phrase + i,
        requestId: 'paging-' + i,
      },
    });
    expect(response.ok()).toBe(true);
  }
  const query = 'archive?brief=true&limit=1&q=' + encodeURIComponent(phrase);
  await expect
    .poll(async () => (await data(context, origin, query)).total, { timeout })
    .toBe(31);
  await exact(root, '已办归档').click();
  await panel.getByRole('searchbox', { name: '搜索已办归档' }).fill(phrase);
  const rows = panel.locator('.ew-row');
  await expect(rows).toHaveCount(30, { timeout });
  await exact(panel, '加载更多').click();
  await expect(rows).toHaveCount(31, { timeout });
  await expect(exact(panel, '加载更多')).toHaveCount(0);
  const last = (await data(context, origin, query + '&offset=30')).items[0];
  const actual = (await data(context, origin, 'items/' + last.id)).item;
  await rows.last().click();
  await expect(panel.locator('.ew-item-detail')).toContainText(
    actual.result.receipt.id,
  );
  await expect(panel.locator('.ew-item-detail')).toContainText(
    actual.origin.question,
  );
  await exact(panel, '关闭详情').click();
}

async function checkMobileDetails(page, root) {
  await exact(root, '工作概览').click();
  await expect(exact(root, '已办归档')).toBeVisible({ timeout });
  await exact(root, '已办归档').click();
  await expect(
    root.getByRole('searchbox', { name: '搜索已办归档' }),
  ).toBeVisible();
}

async function checkDraft(page, root, item) {
  const card = root.getByRole('log').locator('.ew-task-card[data-item-id="' + item.id + '"]').last();
  await expect(card.locator('.ew-task-fact').filter({ hasText: '行程' })).toContainText('北京');
  await card.getByRole('button', { name: '查看明细：' + item.title }).click();
  await expect(root.locator('.ew-item-detail')).toBeVisible();
  await exact(root, '关闭详情').click();
  await card.locator('.ew-task-actions button').click();
  const detail = root.locator('.ew-item-detail');
  await expect(detail).toHaveCount(0);
  await page.getByRole('tab', { name: '单据概览' }).click({ timeout: 6000 });
  const overview = page.locator('.sf-overview:visible');
  await expect(overview).toContainText('吴侠');
  await expect(overview).toContainText('北京');
  const edges = await overview.evaluate((node) => {
    const panel = node.closest('[role=dialog],dialog,aside');
    const rect = panel.getBoundingClientRect();
    return [Math.round(rect.right), window.innerWidth];
  });
  expect(Math.abs(edges[0] - edges[1])).toBeLessThanOrEqual(2);
  await page
    .getByRole('button', { name: '关闭详情', exact: true })
    .last()
    .click();
  if (await detail.isVisible()) await exact(root, '关闭详情').click();
}

fixture(journey)
  .then(() =>
    console.log(
      '浏览器验收通过，已核对关页续办、私聊回传、原生草稿、归档分页、规则启停、会话隔离和窄屏。',
    ),
  )
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
