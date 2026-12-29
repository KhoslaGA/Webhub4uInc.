import { test, expect } from '@playwright/test';

for (const path of ['/', '/roi', '/about', '/contact', '/faq', '/ai-receptionist', '/missed-call-text-back', '/blogs']) {
  test('Self-hosted display and text fonts on ' + path, async ({ page, baseURL }) => {
    const external = [];
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(baseURL).origin) return route.continue();
      external.push(url.hostname);
      return route.abort();
    });
    expect((await page.goto(path)).status()).toBe(200);
    const loaded = await page.evaluate(async () => {
      const styles = getComputedStyle(document.documentElement);
      const result = [];
      for (const [font, style] of [['fraunces', 'normal'], ['fraunces','italic'], ['geist','normal']]) {
        const family = styles.getPropertyValue('--wh-font-' + font).split(',')[0].trim();
        const faces = await document.fonts.load(style + ' 500 24px ' + family);
        const applied = [...document.querySelectorAll('main *')].some(element =>
          element.getBoundingClientRect().width && element.textContent.trim() &&
          getComputedStyle(element).fontFamily.split(',')[0].replace(/['"]/g, '') === family.replace(/['"]/g, ''));
        result.push([font,style,faces.some(f => f.status==='loaded'),applied]);
      }
      return result;
    });
    expect(loaded).toEqual([['fraunces','normal',true,true],['fraunces','italic',true,true],['geist','normal',true,true]]);
    expect(external).toEqual([]);
  });
}
