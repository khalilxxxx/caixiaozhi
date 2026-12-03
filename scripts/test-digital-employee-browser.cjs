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
    await page.getByRole('button', { name: '你的小智', exact: true }).click();
    const root = page.getByRole('region', { name: '你的小智工作区' });
    const manage = () => root.getByRole('button', { name: '管理小智' }).click();
    await expect(
      root.getByRole('heading', { name: '你的小智', exact: true }),
    ).toBeVisible();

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
    await expect(root.locator('.emp-deliverable').first()).toContainText(
      '上海出差费用报销',
    );

    await inbox.press('Enter');
    await root.getByRole('button', { name: '选择事项' }).click();
    await root.getByRole('button', { name: /周琦.*审批与到账查询/ }).click();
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
    await root.getByRole('button', { name: '全部消息' }).click();
    const dialog = root.getByRole('dialog');
    await expect(
      dialog.getByRole('button', { name: /研发管理群/ }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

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
      '数字员工导航、草稿与设置、私下交办、消息列表和桌面/窄屏布局检查通过。',
    );
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
