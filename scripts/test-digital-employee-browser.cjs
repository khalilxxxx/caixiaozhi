const { chromium, expect } = require('@playwright/test');

const url = process.env.AGENT_DEMO_URL || 'http://127.0.0.1:5325/agent.html';
const button = (scope, name) =>
  scope.getByRole('button', { name, exact: true });

async function expectEdgeDrawer(surface, size) {
  await expect
    .poll(() =>
      surface.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return [
          Math.round(rect.top),
          Math.round(rect.right),
          Math.round(rect.bottom),
        ];
      }),
    )
    .toEqual([0, size.width, size.height]);
}

async function main() {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/local/**', (route) => route.abort());
    await page.goto(url + '#home');
    const navigation = page.locator('#workspace-navigation');
    const entry = button(navigation, '你的小智');
    await button(navigation, '新建会话').focus();
    await page.keyboard.press('Tab');
    await expect(entry).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(button(navigation, '能力中心')).toBeFocused();
    await entry.click();

    const root = page.getByRole('region', { name: '你的小智工作区' });
    const inbox = root.getByRole('textbox', { name: '给你的小智发消息' });
    const log = root.getByRole('log');
    const detail = root.locator('.emp-detail');
    const rail = root.locator('.ed-rail');
    const reference = root.locator('.emp-reference');
    const back = () => button(detail, '关闭详情').click();
    const openRow = async (title) => {
      await rail.locator('.er-row').filter({ hasText: title }).click();
      await expect(detail).toBeVisible();
    };
    const send = async (message) => {
      await inbox.fill(message);
      await inbox.press('Enter');
      await expect(log.getByText(message, { exact: true })).toHaveCount(1);
      await expect(page).not.toHaveURL(/thread=/);
    };
    const join = async (title) => {
      await button(detail, '加入对话').click();
      await expect(reference).toContainText(title);
      await expect(inbox).toBeFocused();
    };

    // Primary entry and confirmation preserve the private conversation and target document.
    const overviewBounds = await rail.boundingBox();
    expect(overviewBounds.y).toBeGreaterThan(0);
    expect(overviewBounds.y + overviewBounds.height).toBeLessThan(
      page.viewportSize().height,
    );
    const carriedDraft = '住宿金额调整后再帮我核对';
    await inbox.fill(carriedDraft);
    const expenseCard = root
      .locator('.ed-exchange .result-card')
      .filter({ hasText: '上海出差费用报销' })
      .first();
    const expenseRow = rail
      .locator('.er-row')
      .filter({ hasText: '上海出差费用报销' });
    await expect(expenseCard.locator('.wi-doc-expense')).toBeVisible();
    await expect(expenseRow.locator('.wi-doc-expense')).toBeVisible();
    await expect(expenseCard.locator('.badge')).toHaveText('待补凭证');
    await expect(expenseRow.locator('.badge')).toHaveText('待补凭证');
    await button(root, '关联事项').click();
    const picker = page.getByRole('dialog', { name: '关联事项' });
    await expect(
      picker
        .getByRole('button', { name: /上海出差费用报销/ })
        .locator('.wi-doc-expense'),
    ).toBeVisible();
    await expect(
      picker
        .getByRole('button', { name: /上海出差申请/ })
        .locator('.wi-doc-travel'),
    ).toBeVisible();
    await button(picker, '关闭事项列表').click();
    await expenseCard.click();
    await expect(detail).toContainText('上海出差费用报销');
    await expect(detail).toContainText('行程结束提醒');
    await expectEdgeDrawer(rail, page.viewportSize());
    await expect(inbox).toHaveValue(carriedDraft);
    await expect(button(detail, '加入对话')).toHaveClass(/\bsecondary\b/);
    await expect(button(detail, '检查并核对')).toHaveClass(/\bprimary\b/);
    await expect(detail.getByLabel('住宿费（元）')).toHaveValue('1440.00');
    const total = detail.getByText('报销合计', { exact: true }).locator('..');
    await expect(total).toContainText('CNY1,440.00');
    await expect(
      detail.getByRole('region', { name: '住宿凭证' }),
    ).toContainText('待补充');
    await button(detail, '检查并核对').click();
    await expect(detail.getByRole('alert')).toContainText('请补充');
    await button(detail, '使用示例凭证').click();
    await expect(
      detail.getByRole('region', { name: '住宿凭证' }),
    ).toContainText('已添加');
    await detail.getByLabel('单据事由').fill('上海现场验收，住宿费用已核对');
    await join('上海出差费用报销');
    await expect(inbox).toHaveValue(carriedDraft);
    await send('把住宿费改为1660元');
    await expect(detail.getByLabel('住宿费（元）')).toHaveValue('1660');
    await expect(total).toContainText('CNY1,660.00');
    await expect(log).toContainText('1,660.00');
    await back();
    await openRow('杭州出差费用报销');
    await expect(detail).toContainText('860.00');
    await expect(detail).not.toContainText('上海现场验收，住宿费用已核对');
    await back();
    await openRow('上海出差费用报销');
    await expect(detail.getByLabel('单据事由')).toHaveValue(
      '上海现场验收，住宿费用已核对',
    );
    await button(detail, '检查并核对').click();
    await expect(detail).toContainText('1,660.00');
    await page.reload();
    await expect(detail).toContainText('1,660.00');
    await button(detail, '确认模拟提交').click();
    await expect(detail).toContainText('暂无审批回执或付款记录');
    const receiptNumber = await detail
      .getByLabel('回执信息')
      .locator('dt')
      .filter({ hasText: '回执号' })
      .locator('xpath=following-sibling::dd[1]')
      .innerText();
    expect(receiptNumber).toMatch(/^DE-BX-/);
    await page.reload();
    await expect(detail).toContainText(receiptNumber);
    await expect(button(detail, '确认模拟提交')).toHaveCount(0);
    await expect(
      log.getByText('把住宿费改为1660元', { exact: true }),
    ).toHaveCount(1);
    await expect(
      log.getByText('上海出差费用报销已模拟提交，本地回执已生成。', {
        exact: true,
      }),
    ).toHaveCount(1);
    await back();
    await expect(
      rail.locator('.er-row').filter({ hasText: '上海出差费用报销' }),
    ).toContainText('已模拟提交');

    // Report revisions stay in the detail while private instructions and working drafts remain in chat.
    await openRow('研发部差旅费用分析');
    await join('研发部差旅费用分析');
    const reportCards = log
      .locator('.result-card')
      .filter({ hasText: '研发部差旅费用分析' });
    const existingReportCards = await reportCards.count();
    await send('整理研发部11月差旅费用');
    await expect(log).toContainText('收到，我来整理');
    await page.reload();
    await expect(reportCards).toHaveCount(existingReportCards + 1, {
      timeout: 8000,
    });
    await send('再补充住宿人数和人均费用');
    await expect(detail.locator('.hik-report')).toContainText('人均');
    await expect(log).toContainText('人均');
    await expect(log.locator('.result-card').first()).toBeVisible();
    await expect(inbox).toBeVisible();
    await page.reload();
    await expect(detail.locator('.hik-report')).toContainText('人均');
    const reportLabel = await detail
      .locator('.hik-report .hik-kicker')
      .innerText();
    const confirmedVersion = reportLabel.match(/第 \d+ 版/)?.[0];
    expect(confirmedVersion).toBeTruthy();
    await button(detail, '确认模拟回传报告').click();
    await expect(detail).toContainText('已模拟回传');
    await page.reload();
    await button(detail, '查看原消息').click();
    const archived = detail.locator('.hd-archived').filter({
      has: page
        .locator('summary')
        .filter({ hasText: '回传报告 · ' + confirmedVersion }),
    });
    await expect(archived).toHaveCount(1);
    await archived.locator(':scope > summary').click();
    await expect(archived.locator('.hik-report')).toContainText('人均');
    await back();

    // Editing a reply in private never sends the instruction into the source conversation.
    await page.goto(url + '#employee?item=policy');
    await join('报销材料');
    const polite = '语气客气一点';
    await send(polite);
    await expect(detail.locator('.hd-quote')).toContainText('您好');
    const source = detail
      .locator('.hd-records > details')
      .filter({ has: page.locator('summary').filter({ hasText: /^原消息/ }) });
    const original = source.locator(':scope > .hd-source-list');
    await source.locator(':scope > summary').click();
    await expect(original).toBeVisible();
    await expect(original).not.toContainText(polite);
    await button(detail, '编辑回复').click();
    const reply = '您好，请补充实际入住日期，谢谢。';
    await detail.getByLabel('回复文字').fill(reply);
    await button(detail, '保存草稿').click();
    await expect(original).not.toContainText(reply);
    await button(detail, '确认模拟回传').click();
    await expect(original).toContainText(reply);
    await expect(original).not.toContainText(polite);
    await page.reload();
    await source.locator(':scope > summary').click();
    await expect(original.getByText(reply, { exact: true })).toHaveCount(1);
    await back();

    // The digest contains automatic replies only and opens their actual source conversation.
    await button(log, '查看自动回复').first().click();
    const digest = detail.getByRole('region', { name: 'HIKLINK 自动回复' });
    const entries = digest.locator('.ha-records > details');
    const baseline = await entries.count();
    expect(baseline).toBeGreaterThan(0);
    const chen = entries.filter({ hasText: '陈曦' }).first();
    await chen.locator(':scope > summary').click();
    await expect(chen).toContainText('回复依据');
    await button(chen, '查看原会话').click();
    await source.locator(':scope > summary').click();
    await button(source, '模拟接收同事追问').click();
    await expect(original).toContainText('600');
    await button(source, '模拟接收同事追问').click();
    await expect(detail.locator('.hd-quote')).toContainText('50');
    await button(detail, '确认模拟回传').click();
    await button(detail, '返回自动回复').click();
    await expect(entries).toHaveCount(baseline + 1);
    await expect(entries.filter({ hasText: '650' })).toHaveCount(0);
    await back();

    // A new trip event creates its own persistent expense, without reusing either sample.
    await send('苏州出差已结束');
    await openRow('苏州出差费用报销');
    await expect(detail).toContainText('主对话 · 行程结束提醒');
    await expect(detail.getByLabel('目的城市')).toHaveValue('苏州');
    await expect(detail.getByLabel('住宿费（元）')).toHaveValue('');
    await expect(
      detail.getByRole('region', { name: '住宿凭证' }),
    ).toContainText('待补充');
    await join('苏州出差费用报销');
    await send('把住宿费改为790元');
    await expect(detail.getByLabel('住宿费（元）')).toHaveValue('790');
    await page.reload();
    await expect(detail.getByLabel('住宿费（元）')).toHaveValue('790');
    await back();
    await openRow('杭州出差费用报销');
    await expect(detail).toContainText('860.00');
    await back();

    // Settings preserve a partially written message.
    const managementDraft = '稍后再核对付款进度';
    await inbox.fill(managementDraft);
    await button(rail, '管理小智').click();
    const settings = page.getByRole('dialog', { name: '管理小智' });
    await button(settings, '连接与授权').click();
    const autoReply = settings.getByRole('switch', {
      name: '常见制度咨询自动回复',
    });
    await autoReply.click();
    await expect(autoReply).not.toBeChecked();
    await button(settings, '关闭管理小智').click();
    await expect(inbox).toHaveValue(managementDraft);

    // Narrow-screen detail has an independent scrolling surface and a way back to the composer.
    for (const size of [
      { width: 390, height: 844 },
      { width: 320, height: 700 },
    ]) {
      await page.setViewportSize(size);
      await page.goto(url + '#employee?item=expense');
      await expect(detail).toContainText(receiptNumber);
      await expect(detail).toHaveCSS('transform', 'none');
      await expectEdgeDrawer(root.locator('.ed-rail-dialog[open]'), size);
      const box = await detail.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width + 1);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(size.width);
      await button(detail, '关闭详情').click();
      await expect(detail).toBeHidden();
      await expect(inbox).toHaveValue(managementDraft);
      await expect(inbox).toBeInViewport();
    }
    expect(errors).toEqual([]);
    console.log(
      '数字员工主对话、事项引用、报销单与回执、报告版本、咨询原消息、管理设置、窄屏及刷新检查通过。',
    );
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
