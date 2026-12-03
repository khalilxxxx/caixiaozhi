const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const output = process.env.SCHEDULE_TEST_OUTPUT || 'artifacts/scheduled-tasks-20261117';
  const frontend = process.env.SCHEDULE_TEST_FRONTEND || 'http://127.0.0.1:5190';
  const backend = process.env.SCHEDULE_TEST_BACKEND;
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage({ baseURL: frontend, viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let acceptConfirmation = true;
    const confirmations = [];
    page.on('dialog', dialog => {
      confirmations.push(dialog.message());
      return acceptConfirmation ? dialog.accept() : dialog.dismiss();
    });
    let historyMode = 'server';
    let listFails = false;
    const writes = [];
    const scheduleMock = createScheduleFixture();
    await page.route('**/api/local/**', async route => {
      const source = new URL(route.request().url());
      if (source.pathname.startsWith('/api/local/schedules') && route.request().method() !== 'GET') writes.push(route.request().method() + ' ' + source.pathname);
      if (listFails && source.pathname === '/api/local/schedules' && route.request().method() === 'GET')
        return route.fulfill({ status: 503, json: { message: '计划列表暂时不可用' } });
      if (/\/schedules\/[^/]+\/runs$/.test(source.pathname)) {
        if (historyMode === 'offline') {
          return route.fulfill({ status: 503, json: { message: '运行记录暂时无法加载' } });
        }
        if (historyMode === 'failed') {
          return route.fulfill({ json: { items: [
            {
              id: 'fixture-failed', status: 'failed', trigger: 'manual',
              scheduledAt: null, startedAt: '2026-11-20T09:00:00+08:00', finishedAt: '2026-11-20T09:00:02+08:00',
              summary: '', error: '未获取到待处理单据', taskId: null,
            },
            {
              id: 'fixture-missed', status: 'missed', trigger: 'scheduled',
              scheduledAt: '2026-11-19T09:00:00+08:00', startedAt: '2026-11-19T10:10:00+08:00', finishedAt: '2026-11-19T10:10:00+08:00',
              summary: '', error: '已错过执行时间，未自动补跑。', taskId: null,
            },
          ] } });
        }
      }
      if (!backend) return scheduleMock(route, source);
      const target = new URL(source.pathname + source.search, backend);
      const response = await route.fetch({ url: target.href, headers: { ...route.request().headers(), origin: target.origin } });
      await route.fulfill({ response });
    });
    await page.goto('/agent.html#home');
    const nav = page.getByRole('navigation', { name: '应用导航' });
    await expect(nav.getByRole('group', { name: '工作区' }).getByRole('button')).toHaveText(['能力中心', '轻应用']);
    await expect(nav.getByRole('group', { name: '常用应用' }).getByRole('button')).toHaveText(['我的工作', '规则中心', '数据分析', '全部工具']);
    await nav.getByRole('button', { name: '全部工具', exact: true }).click();
    const directory = page.getByRole('dialog', { name: '全部工具' });
    await directory.getByRole('button', { name: '配置常用应用' }).click();
    await expect(directory.getByRole('checkbox', { name: '自动化', exact: true })).toHaveCount(0);
    await directory.getByRole('button', { name: '取消', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(directory).toHaveCount(0);
    const employee = page.locator('#workspace-navigation').getByRole('button', { name: '你的小智', exact: true });
    async function openAutomation() {
      await employee.click();
      await expect(page).toHaveURL(/#employee$/);
      await expect(page.getByRole('heading', { name: '你的小智', exact: true, level: 1 })).toBeVisible();
      if (page.viewportSize().width > 640)
        await expect(employee).toHaveAttribute('aria-current', 'page');
      const manage = page.getByRole('button', { name: '管理小智', exact: true });
      if (!(await manage.isVisible()))
        await page.getByRole('button', { name: '打开工作详情', exact: true }).click();
      await manage.click();
      await expect(management).toBeVisible();
      await management.getByRole('button', { name: '计划与触发', exact: true }).click();
    }
    const management = page.getByRole('dialog', { name: '管理小智', exact: true });
    listFails = true;
    await openAutomation();
    await expect(management.getByRole('alert')).toContainText('计划列表暂时不可用');
    await expect(management.getByText('暂无定时任务')).toHaveCount(0);
    listFails = false;
    await management.getByRole('button', { name: '重试', exact: true }).click();
    await expect(management.getByRole('alert')).toHaveCount(0);
    const memoryCategory = management.getByRole('button', { name: '记忆与偏好', exact: true });
    await memoryCategory.click();
    await expect(memoryCategory).toBeFocused();
    await management.getByLabel('工作备注').fill('优先核对住宿凭证');
    await management.getByRole('button', { name: '连接与授权', exact: true }).click();
    await expect(management.getByRole('switch', { name: '常见制度咨询自动回复' })).toBeVisible();
    await memoryCategory.click();
    await expect(management.getByLabel('工作备注')).toHaveValue('优先核对住宿凭证');
    await management.getByRole('button', { name: '关闭管理小智' }).click();
    await expect(management).toHaveCount(0);
    await expect(page.getByRole('button', { name: '管理小智', exact: true })).toBeFocused();
    await page.getByRole('button', { name: '管理小智', exact: true }).click();
    await memoryCategory.click();
    await page.goto('/agent.html#schedules');
    await expect(management.getByRole('button', { name: '计划与触发', exact: true })).toHaveAttribute('aria-current', 'page');
    expect(writes).toEqual([]);

    const newTask = management.getByRole('button', { name: '新建任务', exact: true });
    await newTask.click();
    const unsaved = page.getByRole('dialog', { name: '新建定时任务' });
    await unsaved.getByLabel('任务名称').fill('未保存的计划');
    acceptConfirmation = false;
    await page.keyboard.press('Escape');
    await expect(unsaved).toBeVisible();
    await expect(unsaved.getByLabel('任务名称')).toHaveValue('未保存的计划');
    acceptConfirmation = true;
    await page.keyboard.press('Escape');
    await expect(unsaved).toHaveCount(0);
    await expect(newTask).toBeFocused();
    expect(confirmations.filter(message => message.includes('未保存'))).toHaveLength(2);
    expect(writes).toEqual([]);
    await page.getByRole('button', { name: '新建任务', exact: true }).click();
    let editor = page.getByRole('dialog', { name: '新建定时任务' });
    const taskName = `定时预审回归-${Date.now()}`;
    await editor.getByLabel('任务名称').fill(taskName);
    await expect(editor.getByLabel('执行时间 · 北京时间')).toHaveValue('09:00');
    await page.screenshot({ path: path.join(output, 'editor.png') });
    await editor.getByRole('button', { name: '保存任务' }).click();
    await expect(editor).toHaveCount(0);

    const trigger = page.getByRole('button', { name: taskName, exact: true });
    const row = page.locator('.schedule-item').filter({ has: page.getByText(taskName, { exact: true }) });
    const drawer = management.getByRole('region', { name: taskName, exact: true });
    const historyTab = drawer.getByRole('tab', { name: '执行历史', exact: true });
    const detailsTab = drawer.getByRole('tab', { name: '任务详情', exact: true });
    const history = drawer.getByRole('region', { name: taskName + '的运行记录' });
    await expect(row).toContainText('每天 09:00');
    await expect(row).toContainText('已启用');
    await page.reload();
    await expect(row).toContainText('每天 09:00');
    await row.locator('td').filter({ hasText: '每天 09:00' }).click();
    await expect(drawer).toBeVisible();
    await expect(detailsTab).toHaveAttribute('aria-selected', 'true');
    await expect(drawer).toContainText('预审');
    await expect(drawer).toContainText('每天 09:00');
    await page.screenshot({ path: path.join(output, 'task-details.png') });

    historyMode = 'offline';
    await historyTab.click();
    await expect(history).toContainText('运行记录暂时无法加载');
    historyMode = 'server';
    await history.getByRole('button', { name: '重试' }).click();
    await expect(history).toContainText(/暂无.*记录/);
    await detailsTab.click();

    historyMode = 'failed';
    await historyTab.click();
    await expect(history).toContainText('未获取到待处理单据');
    await expect(history.getByRole('button', { name: /查看会话/ })).toHaveCount(0);
    const missed = history.getByRole('button', { name: /已错过/ });
    await expect(missed).toHaveAttribute('aria-expanded', 'false');
    await missed.click();
    await expect(missed).toHaveAttribute('aria-expanded', 'true');
    await expect(history).toContainText('已错过执行时间，未自动补跑。');
    historyMode = 'server';
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.press('Enter');
    await drawer.getByRole('button', { name: '暂停', exact: true }).click();
    await expect(drawer.getByRole('button', { name: '启用', exact: true })).toBeVisible();
    await expect(row).toContainText('已暂停');
    await drawer.getByRole('button', { name: '启用', exact: true }).click();
    await expect(row).toContainText('已启用');
    await drawer.getByRole('button', { name: '编辑任务', exact: true }).click();
    editor = page.getByRole('dialog', { name: '编辑定时任务' });
    await editor.getByLabel('执行频率').selectOption('weekly');
    await editor.getByLabel('周一', { exact: true }).check();
    await editor.getByLabel('周五', { exact: true }).check();
    await editor.getByRole('button', { name: '保存任务' }).click();
    await expect(editor).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('周一、周五 09:00');
    await drawer.getByRole('button', { name: '关闭任务详情' }).click();
    await expect(trigger).toBeFocused();
    await row.getByRole('button', { name: '立即运行', exact: true }).click();
    await expect(historyTab).toHaveAttribute('aria-selected', 'true');
    await expect(history).toContainText('已完成', { timeout: 25000 });
    await expect(history).toContainText('已预审');
    await page.screenshot({ path: path.join(output, 'list-and-history.png') });
    await history.getByRole('button', { name: '查看会话', exact: true }).click();
    await expect(page).toHaveURL(/#chat$/);
    await expect(page.locator('.chat-page')).toContainText('已预审');

    await page.goto('/agent.html#schedules');
    await expect(management.getByRole('button', { name: '计划与触发', exact: true })).toHaveAttribute('aria-current', 'page');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByLabel('搜索定时任务').fill(taskName);
    await expect(page.locator('.schedule-item')).toHaveCount(1);
    await expect(page.getByRole('region', { name: taskName + '的运行记录' })).toHaveCount(0);
    await page.screenshot({ path: path.join(output, 'desktop-1280.png') });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1280);
    const historyShortcut = row.getByRole('button', { name: `查看${taskName}的执行历史` });
    await historyShortcut.click();
    await expect(historyTab).toHaveAttribute('aria-selected', 'true');
    await expect(history).toContainText('已预审');
    await page.keyboard.press('Escape');
    await expect(historyShortcut).toBeFocused();

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      if (width === 390) {
        await page.goto('/agent.html#home');
        const openNavigation = page.getByRole('button', { name: '打开导航' });
        await openNavigation.click();
        await openAutomation();
        await expect(page.locator('.mobile-topbar [aria-controls="workspace-navigation"]')).toHaveAttribute('aria-expanded', 'false');
      }
      await expect(management.getByRole('heading', { name: '计划与触发', exact: true })).toBeVisible();
      const modalBounds = await management.boundingBox();
      expect(modalBounds.x).toBe(0);
      expect(modalBounds.width).toBe(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await trigger.click();
      await expect(drawer).toBeVisible();
      await expect.poll(() => drawer.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= window.innerWidth + 1;
      })).toBe(true);
      await historyTab.click();
      await expect(history).toContainText('已预审');
      expect(await drawer.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: path.join(output, `mobile-history-${width}.png`) });
      await drawer.getByRole('button', { name: '关闭任务详情' }).click();
      await expect(trigger).toBeFocused();
    }

    await trigger.click();
    await drawer.getByRole('button', { name: '删除任务', exact: true }).click();
    await expect(drawer).toHaveCount(0);
    await expect(row).toHaveCount(0);
    expect(errors).toEqual([]);
    expect(writes.filter(path => path === 'POST /api/local/schedules')).toHaveLength(1);
    expect(writes.filter(path => path.endsWith('/run'))).toHaveLength(1);
    console.log((backend ? '隔离调度服务：' : '模拟调度接口：') + '通过自动化任务创建、整行与键盘打开、历史失败和重试、空历史、编辑、启停、预审及结果会话、回焦、删除及窄屏回归。');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });

// In-memory schedule and workspace API for a repeatable browser run with no service writes.
function createScheduleFixture() {
  let schedule;
  const runs = [];
  const workspace = { revision: 1, state: { tasks: [], activeTask: null, data: {} } };
  return async (route, url) => {
    const method = route.request().method();
    const body = route.request().postDataJSON() || {};
    const resource = url.pathname.replace('/api/local', '');
    if (resource === '/workspace') {
      if (method === 'PATCH') {
        if (Object.hasOwn(body, 'activeTask')) workspace.state.activeTask = body.activeTask;
        workspace.revision++;
      }
      return route.fulfill({ json: workspace });
    }
    if (resource === '/schedules' && method === 'GET')
      return route.fulfill({ json: { items: schedule ? [schedule] : [] } });
    if (resource === '/schedules' && method === 'POST') {
      schedule = { ...body, id: 'schedule-fixture', version: 1, prompt: '预审待本人审核的单据。', nextRunAt: null, lastRun: null };
      return route.fulfill({ json: { item: schedule } });
    }
    if (schedule && resource === '/schedules/' + schedule.id) {
      if (method === 'PATCH' && body.version === schedule.version) {
        schedule = { ...schedule, ...body, version: schedule.version + 1 };
        return route.fulfill({ json: { item: schedule } });
      }
      if (method === 'DELETE' && Number(url.searchParams.get('version')) === schedule.version) {
        schedule = undefined;
        return route.fulfill({ json: { deleted: true } });
      }
      return route.fulfill({ status: 409, json: { message: '任务版本已变更。' } });
    }
    if (schedule && resource === '/schedules/' + schedule.id + '/runs' && method === 'GET')
      return route.fulfill({ json: { items: runs } });
    if (schedule && resource === '/schedules/' + schedule.id + '/run' && method === 'POST') {
      const run = { id: 'manual-fixture', trigger: 'manual', status: 'completed', summary: '已预审 1 张待办单据。', error: '', startedAt: new Date().toISOString(), taskId: 'scheduled-chat-result' };
      run.finishedAt = run.startedAt;
      runs.unshift(run);
      schedule.lastRun = run;
      workspace.state.tasks.push({ id: run.taskId, title: schedule.name, type: 'chat', status: '已完成', updated: '刚刚', input: '', refs: [], messages: [{ id: 'result', role: 'assistant', text: run.summary }] });
      workspace.revision++;
      return route.fulfill({ json: { run } });
    }
    return route.fulfill({ status: 404, json: { message: '测试接口未定义：' + resource } });
  };
}
