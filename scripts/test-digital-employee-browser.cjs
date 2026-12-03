const { chromium, expect } = require('@playwright/test');

async function main() {
  const url = process.env.AGENT_DEMO_URL || 'http://127.0.0.1:5325/agent.html';
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // The employee demo must also be usable when the existing Agno service is offline.
    await page.route('**/api/local/**', (route) => route.abort());
    await page.goto(url + '#home');
    const navigation = page.locator('#workspace-navigation');
    const newChat = navigation.getByRole('button', {
      name: '新建会话',
      exact: true,
    });
    const employeeEntry = navigation.getByRole('button', {
      name: '你的小智',
      exact: true,
    });
    await newChat.focus();
    await page.keyboard.press('Tab');
    await expect(employeeEntry).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(
      navigation.getByRole('button', { name: '能力中心', exact: true }),
    ).toBeFocused();
    await employeeEntry.click();
    const root = page.getByRole('region', { name: '你的小智工作区' });
    const detailsButton = root.getByRole('button', { name: '打开工作详情' });
    const rail = root.getByRole('complementary', { name: '工作详情' });
    const mobileDetails = root.getByRole('dialog', { name: '工作详情' });
    const manage = async () => {
      if (await detailsButton.isVisible()) await detailsButton.click();
      await root.getByRole('button', { name: '管理小智', exact: true }).click();
    };
    await expect(
      root.getByRole('heading', { name: '你的小智', level: 1 }),
    ).toBeVisible();

    const queue = rail.getByRole('region', { name: '工作事项' });
    const filter = queue.getByRole('combobox', { name: '筛选工作事项状态' });
    const queueRows = queue.getByRole('listitem');
    await expect(queueRows).toHaveCount(6);
    const titles = await queueRows.locator('strong').allTextContents();
    const filteredTitles = [];
    for (const [value, group, count] of [
      ['todo', '待办理', 4],
      ['review', '待确认', 2],
      ['following', '跟进中', 0],
      ['done', '已处理', 0],
    ]) {
      await filter.selectOption(value);
      await expect(queueRows).toHaveCount(count);
      if (count)
        filteredTitles.push(
          ...(await queueRows.locator('strong').allTextContents()),
        );
      else await expect(queue.getByRole('status')).toContainText(group);
    }
    expect(filteredTitles.sort()).toEqual([...titles].sort());
    await filter.selectOption('all');
    await expect(queueRows).toHaveCount(6);

    const attachments = root.locator('.ed-task-link');
    const report = root.getByRole('complementary', { name: '分析报告' });
    await attachments.filter({ hasText: '研发部差旅费用分析' }).click();
    await expect(report).toBeVisible();
    await expect(report).toContainText('11 月');
    await expect(rail).toBeHidden();
    await report.getByRole('button', { name: '关闭详情' }).click();
    await expect(rail).toBeVisible();
    await root.getByRole('button', { name: '返回主对话' }).click();

    const draft = root.getByRole('region', { name: '差旅报销草稿' });
    await attachments.filter({ hasText: '上海出差费用报销' }).click();
    await expect(draft).toBeVisible();
    await expect(draft.getByLabel('出差事由')).toBeVisible();
    await expect(rail).toBeHidden();
    await draft.getByRole('button', { name: '关闭草稿面板' }).click();
    await expect(rail).toBeVisible();
    await root.getByRole('button', { name: '返回主对话' }).click();

    const inbox = root.getByRole('textbox', { name: '给你的小智发消息' });
    await inbox.fill('明天的沟通先给我看');
    await manage();
    const replySetting = root.getByRole('switch', {
      name: '常见制度咨询自动回复',
    });
    await replySetting.click();
    await expect(replySetting).not.toBeChecked();
    await root.getByLabel('优先汇报').selectOption('expense');
    await root.getByRole('button', { name: '返回你的小智' }).click();
    await expect(inbox).toHaveValue('明天的沟通先给我看');
    await expect(attachments.first()).toContainText('上海出差费用报销');

    await inbox.press('Enter');
    await root.getByRole('button', { name: '选择事项' }).click();
    const index = root.getByRole('dialog', { name: '关联事项' });
    await index.getByRole('button', { name: /周琦.*审批与到账查询/ }).click();
    await expect(root.getByLabel('事项会话')).toContainText(
      '明天的沟通先给我看',
    );
    await page.reload();
    await expect(root.getByLabel('事项会话')).toContainText(
      '明天的沟通先给我看',
    );
    await root.getByRole('button', { name: '查看原消息' }).click();
    await expect(root.locator('.hik-panel')).toBeVisible();
    await expect(root.locator('.hik-panel')).not.toContainText(
      '明天的沟通先给我看',
    );
    await root.getByRole('button', { name: '返回主对话' }).click();
    await root.getByRole('button', { name: '关联事项' }).click();
    await expect(
      index.getByRole('button', { name: /研发管理群/ }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(index).toBeHidden();

    await inbox.fill('最近有哪些进展？');
    await inbox.press('Enter');
    await expect(root.getByRole('log').locator('p').last()).toHaveText(
      /^差旅报销：[\s\S]+分析报告：/,
    );
    await inbox.fill('帮我申请下周去北京出差，预算3200元。');
    await inbox.press('Enter');
    await expect(
      root.getByRole('link', { name: '前往智能提单' }),
    ).toHaveAttribute('href', '#submission');
    await expect(root.getByRole('log')).toContainText(
      '这次去北京，现有草稿是上海',
    );
    await inbox.fill('帮我核对研发部11月人均住宿费是多少？');
    await inbox.press('Enter');
    await expect(page).toHaveURL(/#employee\?thread=report$/);
    await expect(root.getByLabel('事项会话')).toContainText('人均');
    await root.getByRole('button', { name: '返回主对话' }).click();

    for (const size of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
      { width: 320, height: 700 },
    ]) {
      await page.setViewportSize(size);
      await expect(inbox).toBeInViewport();
      if (size.width < 1100) {
        await expect(rail).toBeHidden();
        await detailsButton.click();
        await expect(mobileDetails).toBeVisible();
        await expect(mobileDetails.getByRole('listitem')).toHaveCount(6);
        const box = await mobileDetails.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(size.width + 1);
        expect(
          await mobileDetails.evaluate((el) => el.scrollWidth),
        ).toBeLessThanOrEqual(size.width);
        if (size.width === 390) await page.keyboard.press('Escape');
        else
          await mobileDetails
            .getByRole('button', { name: '关闭工作详情' })
            .click();
        await expect(mobileDetails).toBeHidden();
        await expect(detailsButton).toBeFocused();
      }
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(size.width);
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document.querySelector('.emp-composer').getBoundingClientRect()
                .bottom,
          ),
        )
        .toBeLessThanOrEqual(size.height);
    }
    await manage();
    await page.goBack();
    await expect(inbox).toBeVisible();
    await page.goForward();
    await expect(replySetting).not.toBeChecked();
    expect(errors).toEqual([]);
    console.log(
      '数字员工侧栏顺序、工作筛选、附件直达与恢复、草稿与设置、私下交办、窄屏焦点和布局检查通过。',
    );
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
