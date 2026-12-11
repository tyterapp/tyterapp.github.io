import { test, expect } from "@playwright/test";
import { parseProAccessList } from "../../src/pro-access.js";
import { readFile } from "node:fs/promises";

test("Yandex Metrika initializes once on the production home page only", async ({ page, request }) => {
  const html = await (await request.get("/")).text();
  const url = "https://tyter.app/?utm_source=landing-test";
  const referrer = "https://example.org/";
  const requests = [];
  // Serve the built HTML under the production origin without sending a visit.
  await page.route("**/*", route => {
    const target = route.request().url();
    if (target === url) return route.fulfill({ contentType: "text/html", body: html });
    if (target.startsWith("https://mc.yandex.ru/")) requests.push(target);
    return route.fulfill({ status: 200, contentType: "application/javascript", body: "" });
  });
  await page.goto(url, { referer: referrer });
  expect(requests).toEqual(["https://mc.yandex.ru/metrika/tag.js"]);
  expect(await page.evaluate(() => window.ym.a.map(call => Array.from(call)))).toEqual([
    [91913661, "init", { clickmap: true, referrer, url, accurateTrackBounce: true, trackLinks: true }],
  ]);
  expect(html).toContain('src="https://mc.yandex.ru/watch/91913661"');
  for (const path of ["/b/", "/blog/", "/help/", "/free/", "/pro/", "/house/v1/empty/", "/404.html"]) {
    const response = await request.get(path);
    expect(response.ok(), path).toBe(true);
    expect(await response.text(), path).not.toContain("mc.yandex.ru");
  }
});

test("landing products disclosure and PRO remain usable on narrow screens and keyboard", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const products = page.getByRole("button", { name: "Продукты", exact: true });
  const uniter = page.getByRole("link", { name: "Uniter", exact: true });
  const menu = page.locator(".site-products__panel");
  const expectMenuAbove = async () => {
    await expect.poll(() => menu.evaluate((panel) => {
      const { left, top, right, bottom } = panel.getBoundingClientRect();
      const trigger = panel.previousElementSibling.getBoundingClientRect();
      return left >= 0 && right <= innerWidth && top >= 0 && bottom < trigger.top
        && panel.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
    })).toBe(true);
  };
  await expect(products).toHaveAttribute("aria-expanded", "false");
  await expect(uniter).toBeHidden();
  await products.focus();
  await page.keyboard.press("Enter");
  await expect(products).toHaveAttribute("aria-expanded", "true");
  await expectMenuAbove();
  await page.keyboard.press("Tab");
  await expect(uniter).toBeFocused();
  await expect(uniter).toHaveAttribute("href", "/uniter/");
  await page.keyboard.press("Escape");
  await expect(uniter).toBeHidden();
  await expect(products).toBeFocused();

  await page.setViewportSize({ width: 901, height: 145 });
  await products.press("Enter");
  await expectMenuAbove();
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 320, height: 580 });
  await products.click();
  await expect(uniter).toBeVisible();
  await expectMenuAbove();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expect(products.locator("canvas")).toHaveCount(0);
  const pro = page.getByRole("link", { name: "Купить PRO", exact: true }).first();
  await expect(pro).toHaveAttribute("href", "/pro");
  await pro.click();
  await expect(uniter).toBeHidden();
  await expect(page).toHaveURL(/\/pro\/?$/);
});

test("Uniter opens on the Tyter origin and preserves calculator settings", async ({ page }) => {
  await page.route("https://cdnjs.cloudflare.com/**", (route) => route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: "Продукты", exact: true }).click();
  await page.getByRole("link", { name: "Uniter", exact: true }).click();
  await expect(page).toHaveURL(/\/uniter\/$/);
  await expect(page).toHaveTitle(/Uniter.*калькулятор/);
  await expect(page.locator(".metric .val").first()).toContainText("$");

  await page.locator("#editTitle").click();
  const titleInput = page.locator("#titleInput");
  await titleInput.fill("Тестовый расчёт");
  await titleInput.press("Enter");
  await page.reload();
  await expect(page.locator("#docTitle")).toHaveText("Тестовый расчёт");

  await page.locator("#modelToggle").click();
  await page.locator('[data-model-choice="nmt"]').click();
  await expect(page.locator("#nmtFunnel")).toBeHidden();
  await page.getByRole("link", { name: "Воронка продаж", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Воронка продаж" })).toBeVisible();
  await expect(page.locator("#nmtFunnelSegment [aria-pressed=true]")).toHaveCount(1);
  await page.getByRole("button", { name: "Настроить этапы" }).click();
  for (const [stage, count] of [
    ["funnelVisitors", "120"],
    ["funnelLeads", "60"],
    ["funnelActivations", "30"],
    ["funnelNewCustomers", "12"],
  ]) {
    await page.locator(`#nmt-segments-0-${stage}`).fill(count);
  }
  const counts = page.locator("#nmtFunnelStages .nmt-funnel__count");
  await expect(counts).toHaveText(["120", "60", "30", "12"]);
  await expect(page.locator("#nmtFunnelSummary")).toContainText(/10\s*%/);
  await page.reload();
  await expect(page.locator("#nmtFunnelSegment [aria-pressed=true]")).toHaveCount(1);
  await expect(counts).toHaveText(["120", "60", "30", "12"]);
});

test("Uniter opens the funnel from the overview and saves its display settings", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/uniter/");
  await page.getByRole("link", { name: "Воронка продаж", exact: true }).click();
  await expect(page).toHaveURL(/#nmtFunnel$/);
  const chart = page.locator("#nmtFunnelStages");
  await expect(chart).toHaveAttribute("data-layout", "funnel");
  const settings = page.getByRole("button", { name: "Настроить этапы" });
  await settings.click();
  await page.getByLabel("Этап 2", { exact: true }).fill("Регистрации");
  await page.getByLabel("Период", { exact: true }).fill("Декабрь 2026");
  await page.getByLabel("Посетители", { exact: true }).fill("1000");
  await page.getByLabel("Регистрации", { exact: true }).fill("500");
  await expect(chart.getByText("Регистрации", { exact: true })).toBeVisible();
  await expect(chart.locator("svg").first()).toBeVisible();
  await expect(chart).toContainText(/50\s*% от предыдущего этапа/);
  const layouts = page.getByRole("group", { name: "Вид графика", exact: true });
  await expect(layouts.getByRole("button", { name: "Воронка" })).toHaveAttribute("aria-pressed", "true");
  await layouts.getByRole("button", { name: "Полосы" }).click();
  await expect(page.locator('.nmt-funnel__layouts [data-funnel-layout="bars"][aria-pressed="true"]')).toHaveCount(2);
  await expect(chart).toHaveAttribute("data-layout", "bars");
  await page.reload();
  await expect(chart).toHaveAttribute("data-layout", "bars");
  await expect(chart.getByText("Регистрации", { exact: true })).toBeVisible();
  await settings.click();
  await expect(page.getByLabel("Период", { exact: true })).toHaveValue("Декабрь 2026");
  await expect(page.getByLabel("Этап 2", { exact: true })).toHaveValue("Регистрации");
});

test("Uniter uses the landing-style Products disclosure above its trigger", async ({ page }) => {
  await page.goto("/uniter/");
  const products = page.getByRole("button", { name: "Продукты", exact: true });
  const menu = page.locator("#productMenu");
  const tyter = menu.getByRole("link", { name: "Tyter", exact: true });

  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 580 });
    await products.focus();
    await page.keyboard.press("Enter");
    await expect(products).toHaveAttribute("aria-expanded", "true");
    await expect(tyter).toHaveAttribute("href", "https://tyter.app");
    await expect(menu.getByRole("link", { name: "Uniter", exact: true })).toHaveAttribute("aria-current", "page");
    await expect.poll(() => menu.evaluate((panel) => {
      const rect = panel.getBoundingClientRect();
      const button = panel.previousElementSibling.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 &&
        rect.bottom < button.top && panel.contains(document.elementFromPoint(
          rect.left + rect.width / 2, rect.bottom - 12,
        ));
    })).toBe(true);
    await page.keyboard.press("Tab");
    await expect(menu.getByRole("link", { name: "Uniter", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(products).toBeFocused();
  }
});

test("landing PRO compresses smoothly while held by mouse and touch", async ({ page, browser, baseURL }) => {
  await page.goto("/");
  const pro = page.getByRole("link", { name: "Купить PRO", exact: true }).first();
  const surface = pro.locator(".site-accent-button__surface");
  await expect(surface).toHaveCSS("transition-property", /\bscale\b/);
  await pro.evaluate((link) => link.addEventListener("click", (event) => event.preventDefault()));
  await pro.hover();
  await page.mouse.down();
  await expect(surface).toHaveCSS("scale", "0.96");
  await page.mouse.up();
  await expect(surface).toHaveCSS("scale", "1");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.down();
  await expect(surface).toHaveCSS("scale", "1");
  await page.mouse.up();

  const mobile = await browser.newContext({ baseURL, isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    const mobilePage = await mobile.newPage();
    const session = await mobile.newCDPSession(mobilePage);
    await mobilePage.goto("/");
    const mobilePro = mobilePage.getByRole("link", { name: "Купить PRO", exact: true }).first();
    const mobileSurface = mobilePro.locator(".site-accent-button__surface");
    await mobilePro.evaluate((link) => link.addEventListener("click", (event) => event.preventDefault()));
    await mobilePro.scrollIntoViewIfNeeded();
    const bounds = await mobilePro.boundingBox();
    const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await expect(mobileSurface).toHaveCSS("scale", "0.96");
    await mobilePage.waitForTimeout(650);
    await expect(mobileSurface).toHaveCSS("scale", "0.96");
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(mobileSurface).toHaveCSS("scale", "1");
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await expect(mobileSurface).toHaveCSS("scale", "0.96");
    await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await expect(mobileSurface).toHaveCSS("scale", "1");
  } finally {
    await mobile.close();
  }
});

test("Products uses a neutral control and PRO emits particles beyond the button", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...options) {
      return type === "webgl2" ? null : original.call(this, type, ...options);
    };
  });
  await page.goto("/");

  const products = page.getByRole("button", { name: "Продукты", exact: true });
  const pro = page.getByRole("link", { name: "Купить PRO", exact: true }).first();
  const free = page.getByRole("link", { name: "Попробовать бесплатно", exact: true }).first();
  expect((await products.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expect(products).toHaveCSS("background-image", "none");
  for (const button of [pro, free]) {
    expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(60);
  }

  const label = pro.locator(".site-accent-button__label");
  const icon = pro.locator(".site-accent-button__icon");
  const surface = pro.locator(".site-accent-button__surface");
  await expect(surface).toHaveCount(1);
  await expect(surface).toHaveCSS("background-color", /^oklch\(/);
  await expect(surface).toHaveCSS("background-image", /linear-gradient\([^;]*in oklch/);
  expect((await label.boundingBox()).x).toBeLessThan((await icon.boundingBox()).x);
  await pro.hover();
  await expect(icon).toHaveCSS("background-color", "oklch(1 0 0)");
  const brandIndigo = await surface.evaluate((node) => {
    const sample = document.createElement("span");
    sample.style.color = getComputedStyle(node).getPropertyValue("--site-brand-indigo");
    return sample.style.color;
  });
  await expect(icon).toHaveCSS("color", brandIndigo);
  await expect(surface).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await page.mouse.move(2, 2);

  await page.setViewportSize({ width: 1920, height: 1000 });
  const controls = page.locator(".site-footer .site-controls");
  const credits = page.locator(".site-footer .site-credits");
  const centerY = async (locator) => {
    const { y, height } = await locator.boundingBox();
    return y + height / 2;
  };
  const footerCenter = await centerY(products);
  expect(Math.abs((await centerY(controls)) - footerCenter)).toBeLessThan(2);
  expect(Math.abs((await centerY(credits)) - footerCenter)).toBeLessThan(2);
  await page.setViewportSize({ width: 1440, height: 1000 });

  const sky = page.locator(".site-button-particles");
  await expect(sky).toBeHidden({ timeout: 5000 });
  await products.hover();
  await expect(sky).toBeHidden();
  await expect(products.locator(".site-accent-button__effect")).toHaveCount(0);
  const bounds = await pro.boundingBox();
  await page.mouse.move(bounds.x + bounds.width - 12, bounds.y + bounds.height / 2);
  await expect.poll(async () => {
    const { x, width } = await surface.boundingBox();
    return {
      right: x + width > bounds.x + bounds.width + 5,
      stretched: width > bounds.width + 4,
    };
  }).toEqual({ right: true, stretched: true });
  await pro.hover({ position: { x: 28, y: 17 } });
  await expect.poll(async () => {
    const { x, y } = await surface.boundingBox();
    return x < bounds.x - 3 && y < bounds.y - 3;
  }).toBe(true);
  expect(await pro.boundingBox()).toEqual(bounds);
  const box = await surface.boundingBox();
  await expect(sky).toBeVisible();
  await expect(pro.locator(".site-accent-button__ripple").first()).toBeAttached();
  await expect.poll(() => surface.evaluate((node) => (
    Number.parseFloat(node.style.getPropertyValue("--site-accent-lift"))
  ))).toBeLessThan(-1);
  await expect.poll(() => sky.evaluate((canvas, { x, y, width }) => {
    const dpr = canvas.width / innerWidth;
    const pixels = canvas.getContext("2d").getImageData(
      Math.max(0, (x - 40) * dpr),
      Math.max(0, (y - 70) * dpr),
      (width + 80) * dpr,
      67 * dpr,
    ).data;
    return pixels.some((value, index) => index % 4 === 3 && value > 20);
  }, box)).toBe(true);
  await page.mouse.move(2, 2);
  await expect(sky).toBeHidden({ timeout: 5000 });
  await expect.poll(() => surface.boundingBox()).toEqual(bounds);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await pro.hover();
  await expect(sky).toBeHidden();
  await expect(surface).toHaveCSS("transform", "none");
});

test("landing particles use a crisp palette in light theme and keep the dark glow", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    window.particlePaint = { halos: 0, colors: new Set() };
    const radial = CanvasRenderingContext2D.prototype.createRadialGradient;
    const fill = CanvasRenderingContext2D.prototype.fill;
    CanvasRenderingContext2D.prototype.createRadialGradient = function (...args) {
      if (this.canvas.classList.contains("site-button-particles")) window.particlePaint.halos++;
      return radial.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.fill = function (...args) {
      if (this.canvas.classList.contains("site-button-particles") && this.globalCompositeOperation === "source-over") {
        window.particlePaint.colors.add(this.fillStyle);
      }
      return fill.apply(this, args);
    };
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const pro = page.getByRole("link", { name: "Купить PRO", exact: true }).first();
  await pro.hover();
  await expect.poll(() => page.evaluate(() => window.particlePaint.colors.size)).toBeGreaterThan(1);
  const palette = await page.evaluate(() => {
    const style = getComputedStyle(document.querySelector(".site-button-particles"));
    const context = document.createElement("canvas").getContext("2d");
    const tokens = ["indigo", "blue", "violet", "cyan", "lilac"].map((name) =>
      style.getPropertyValue(`--site-particle-${name}`).trim(),
    );
    const expected = tokens.map((color) => {
      context.fillStyle = color;
      return context.fillStyle;
    });
    return {
      halos: window.particlePaint.halos,
      allOKLCH: tokens.every((color) => color.startsWith("oklch(")),
      matches: [...window.particlePaint.colors].every((color) => expected.includes(color)),
    };
  });
  expect(palette.halos).toBe(0);
  expect(palette.allOKLCH).toBe(true);
  expect(palette.matches).toBe(true);

  await page.getByRole("button", { name: "Включить тёмную тему" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await pro.hover();
  await expect.poll(() => page.evaluate(() => window.particlePaint.halos)).toBeGreaterThan(0);
});

test("public pages share Tyter UI and preserve reading and navigation on mobile", async ({
  page,
}) => {
  await page.goto("/blog/");
  await expect(page.locator(".site-shell")).toHaveCSS(
    "font-family",
    /Tyter Manrope/,
  );
  await page.getByRole("button", { name: "Кино", exact: true }).click();
  const cinemaCard = page.getByRole("link", { name: /История кино/ });
  await expect(cinemaCard).toBeVisible();
  await expect(page.locator(".blog-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Все статьи", exact: true }).click();
  const article = page
    .locator(".blog-card")
    .filter({ hasNotText: "История кино" })
    .first();
  const title = await article.getByRole("heading").textContent();
  await article.click();
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
  await expect(page.locator(".blog-article__markdown")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Все статьи", exact: true }),
  ).toHaveAttribute("href", "/blog");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/help/");
  const question = page.locator(".help-answer summary").nth(1);
  await question.press("Enter");
  await expect(page.locator(".help-answer").nth(1)).toHaveJSProperty(
    "open",
    true,
  );
  const lightTheme = page.getByRole("button", {
    name: "Включить светлую тему",
  });
  if (await lightTheme.count()) await lightTheme.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );

  await page.goto("/license/#agreement");
  await expect(
    page.getByRole("heading", {
      name: "Пользовательское соглашение",
      level: 1,
    }),
  ).toBeVisible();
  await expect(page.locator(".legal-document")).toHaveCSS("background-color", /^oklch\(/);
  await page.getByRole("button", { name: "Включить тёмную тему" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".legal-document")).toHaveCSS("background-color", /^oklch\(/);
  const license = page.getByRole("link", { name: "Лицензия", exact: true });
  await license.click();
  await expect(
    page.getByRole("heading", { name: "Лицензия приложения", level: 1 }),
  ).toBeVisible();
  await expect(license).toHaveAttribute("aria-current", "page");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("the sticky landing column leaves room for the free button to scale", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const route of ["/", "/b/"]) {
    await page.goto(route);
    const button = page.locator(".site-fixed .site-button--accent-4");
    await button.hover();
    await expect(button).toHaveCSS("scale", "1.025");
    expect(await button.evaluate((element) => {
      const { left, top, height } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(left + 0.75, top + height / 2));
    })).toBe(true);
  }
});

test("brand design resources fit a 320px viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/design/");
  const resources = page.locator(".design-resources");
  await expect(resources).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect(await resources.evaluate((element) => element.getBoundingClientRect().right))
    .toBeLessThanOrEqual(320);
});

test("mobile public pages place auxiliary controls and legal links after content", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  for (const [route, content] of [
    ["/", ".site-feature"],
    ["/blog/", ".blog-card"],
    ["/blog/standarty-v-kino/", ".blog-article__markdown"],
    ["/blog/istoriya-kino/", ".cinema-timeline"],
    ["/help/", ".help-answer"],
  ]) {
    await page.goto(route);
    const main = page.locator("main.site-feed");
    const footer = page.locator("footer.site-footer");
    await expect(main.locator(content).first()).toBeVisible();
    await expect(page.locator("body")).toHaveCSS("background-color", /^oklch\(/);
    await expect(main.getByRole("navigation", { name: "Правовые документы" })).toHaveCount(0);
    const legal = footer.getByRole("navigation", { name: "Правовые документы" });
    await expect(legal.getByRole("link", { name: "Лицензия", exact: true })).toHaveAttribute("href", "/license#license");
    await expect(legal.getByRole("link", { name: "Пользовательское соглашение" })).toHaveAttribute("href", "/license#agreement");
    await expect(page.locator("main.site-feed + footer.site-footer")).toHaveCount(1);
    const gap = await footer.evaluate((element) =>
      element.getBoundingClientRect().top -
      element.previousElementSibling.getBoundingClientRect().bottom,
    );
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  }

  await page.goto("/blog/");
  const categories = page.getByRole("navigation", { name: "Категории блога" });
  const releaseNotes = categories.getByRole("button", { name: "Заметки о релизах" });
  await releaseNotes.focus();
  await releaseNotes.press("Enter");
  await expect(releaseNotes).toHaveAttribute("aria-pressed", "true");
  expect(await categories.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(page.locator("main.site-feed").getByRole("navigation", { name: "Правовые документы" })).toBeVisible();
  await expect(page.locator("footer.site-footer").getByRole("navigation", { name: "Правовые документы" })).toHaveCount(0);
});

test("social previews and route-specific SEO exist in the static HTML without JavaScript", async ({
  request,
}) => {
  for (const [route, title] of [
    ["/", "Tyter — сценарий без хаоса"],
    ["/b", "Tyter PRO — 600 ₽ в месяц"],
    ["/help", "Помощь Tyter"],
    ["/blog", "Блог Tyter — о сценариях и работе с историей"],
    ["/blog/standarty-v-kino", "Сценарный формат: с чего начать — Tyter"],
  ]) {
    const response = await request.get(route);
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain(`<title>${title}</title>`);
    expect(html).toMatch(
      new RegExp(`<meta\\s+property="og:title"\\s+content="${title}"`),
    );
    expect(html).toMatch(
      new RegExp(
        `<link\\s+rel="canonical"\\s+href="https://tyter.app${route}"`,
      ),
    );
    const coverName = route === "/" ? "tyter-share-poster-v1.jpg" : "tyter-social-cover.png";
    expect(html).toMatch(new RegExp(`property="og:image"\\s+content="https://tyter.app/brand/${coverName}"`));
    if (route === "/") {
      expect(html).toContain('property="og:video" content="https://tyter.app/brand/tyter-share-v1.mp4"');
      expect(html).toContain('property="og:video:secure_url" content="https://tyter.app/brand/tyter-share-v1.mp4"');
      expect(html).toContain('property="og:video:type" content="video/mp4"');
      expect(html).toContain('property="og:video:width" content="1200"');
      expect(html).toContain('property="og:video:height" content="630"');
    } else {
      expect(html).not.toContain('property="og:video"');
    }
    expect(html).toMatch(/name="twitter:card"\s+content="summary_large_image"/);
    const description = html.match(/name="description"\s+content="([^"]+)"/)[1];
    expect(html.match(/property="og:description"\s+content="([^"]+)"/)[1]).toBe(
      description,
    );
  }
  const cover = await request.get("/brand/tyter-social-cover.png");
  expect(cover.status()).toBe(200);
  const bytes = await cover.body();
  expect(
    bytes.equals(
      await readFile(
        new URL("../../public/brand/tyter-social-cover.png", import.meta.url),
      ),
    ),
  ).toBe(true);
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([
    2400, 1260,
  ]);
  const poster = await request.get("/brand/tyter-share-poster-v1.jpg");
  expect(poster.ok()).toBe(true);
  expect(poster.headers()["content-type"]).toContain("image/jpeg");
  const video = await request.get("/brand/tyter-share-v1.mp4");
  expect(video.ok()).toBe(true);
  expect(video.headers()["content-type"]).toContain("video/mp4");
  expect((await video.body()).toString("ascii", 4, 8)).toBe("ftyp");
  expect(await (await request.get("/robots.txt")).text()).toContain(
    "Sitemap: https://tyter.app/sitemap.xml",
  );
  expect(await (await request.get("/sitemap.xml")).text()).toContain(
    "<loc>https://tyter.app/b</loc>",
  );
});

test("the three illustrated covers play independently of their article links", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/blog/");
  const covers = page.locator(".blog-cover");
  await expect(covers).toHaveCount(3);
  for (const [index, part] of ["rotor", "scanner", "tray"].entries()) {
    const cover = covers.nth(index);
    const button = cover.getByRole("button", { name: /^Анимация/ });
    const movingPart = cover.locator(`.blog-cover__${part}`).first();
    await button.scrollIntoViewIfNeeded();
    await expect(movingPart).toHaveCSS("animation-play-state", "paused");
    await button.press("Enter");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(movingPart).toHaveCSS("animation-play-state", "running");
    await expect(page).toHaveURL(/\/blog\/$/);
    await button.click();
    await expect(movingPart).toHaveCSS("animation-play-state", "paused");
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  const lastCover = covers.last();
  await lastCover.getByRole("button").click();
  await expect(lastCover.locator(".blog-cover__tray")).toHaveCSS("animation-name", "none");
  await expect(lastCover.locator(".blog-cover__tray")).not.toHaveCSS("translate", "none");
  await page.getByRole("link", { name: /Сохранение и работа без интернета/ }).click();
  await expect(page).toHaveURL(/\/blog\/sohranenie-i-oflayn\/?$/);
});

test("Pages serves the landing and direct editor routes without an API", async ({
  page,
  request,
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Сценарий без хаоса" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("link", { name: "Попробовать бесплатно", exact: true })
      .first(),
  ).toHaveAttribute("href", "/free");
  for (const route of ["/free", "/free/", "/app/"]) {
    await page.goto(route);
    await expect(
      page.getByRole("textbox", { name: "Screenplay editor" }),
    ).toBeVisible();
    if (route.startsWith("/free")) await expect(page).toHaveURL(/\/free\/?$/);
    await page.reload();
    await expect(
      page.getByRole("textbox", { name: "Screenplay editor" }),
    ).toBeVisible();
  }
  for (const route of ["/pro", "/pro/", "/pay"]) {
    const response = await page.goto(route);
    expect(response.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: "Вход в Pro" }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Вход в Pro" }),
    ).toBeVisible();
  }
  for (const route of ["/beta", "/beta/"]) {
    expect((await page.goto(route)).status()).toBe(200);
    await expect(page.locator(".workbench")).toHaveAttribute("data-mode", "beta");
    await expect(page.getByRole("main", { name: "Рабочий холст" })).toBeVisible();
  }
  const codes = await request.get("/codes-for-pro.txt");
  expect(codes.status()).toBe(200);
  expect(codes.headers()["content-type"]).toContain("text/plain");
  const published = await codes.text();
  expect(parseProAccessList(published).version).toBe(1);
  expect(published).not.toContain("@");
  expect(published).not.toMatch(/\[[A-Za-z0-9]{6}\]\[/);
  expect((await request.get("/api/pro/session")).status()).toBe(404);
  expect((await request.post("/api/pro/session", { data: {} })).status()).toBe(
    405,
  );
  expect(errors).toEqual([]);
});

test("Pages serves the 404 route and uses the same page for unknown URLs", async ({
  page,
  request,
}, testInfo) => {
  for (const route of [
    "/404",
    "/404/",
    "/404.html",
    "/missing-page",
    "/missing/nested-page",
  ]) {
    const response = await page.goto(route);
    expect(response.status()).toBe(route.startsWith("/404") ? 200 : 404);
    await expect(page.getByText("404", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Страница не найдена", level: 1 }),
    ).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex",
    );
    await expect(
      page.getByRole("link", { name: "Бесплатная версия", exact: true }),
    ).toHaveAttribute("href", "/free");
    await expect(
      page.getByRole("link", { name: "Открыть PRO", exact: true }),
    ).toHaveAttribute("href", "/pro");
  }
  const head = await request.head("/missing-page");
  expect(head.status()).toBe(404);
  expect(head.headers()["content-type"]).toContain("text/html");
  expect((await head.body()).length).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/404/");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath("not-found-mobile.png") });
  await page.getByRole("button", { name: "Включить тёмную тему" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "ENG" }).click();
  await expect(
    page.getByRole("heading", { name: "Page not found", level: 1 }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("heading", { name: "Page not found", level: 1 }),
  ).toBeVisible();
  await page.getByRole("button", { name: "RU", exact: true }).click();
  await page.getByRole("link", { name: "На главную", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Сценарий без хаоса" }),
  ).toBeVisible();
});

test("film history is discoverable and reads as one chronological article", async ({
  page,
  request,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const route = "/blog/istoriya-kino";
  const response = await request.get(route);
  expect(response.status()).toBe(200);
  expect(await response.text()).toContain(
    "<title>История кино — Tyter</title>",
  );
  expect(await (await request.get("/sitemap.xml")).text()).toContain(
    `<loc>https://tyter.app${route}</loc>`,
  );

  await page.goto("/blog/");
  const card = page.getByRole("link", { name: /История кино/ });
  await expect(card).toBeVisible();
  await expect(page.getByRole("img", { name: "Кинопроектор", exact: true })).toBeVisible();
  await card.click();
  await expect(page).toHaveURL(/\/blog\/istoriya-kino\/$/);
  await expect(
    page.getByRole("heading", { name: "История кино", level: 1 }),
  ).toBeVisible();
  const timeline = page.locator(".cinema-timeline");
  const entries = timeline.locator(":scope > li");
  await expect(entries.first()).toBeVisible();
  const years = await entries
    .locator(".cinema-timeline__date")
    .allTextContents();
  expect(years.length).toBeGreaterThan(20);
  expect(years).toContain("1895");
  expect(years).toContain("1995");
  expect(years.at(-1)).toBe("2026");
  expect(years.slice(0, 7)).toEqual([
    "Палеолит", "IV век до н. э.", "1376", "1599", "1832–1833", "1853", "1878",
  ]);
  const numberedYears = years.slice(2).map((year) => Number.parseInt(year, 10));
  expect(numberedYears).toEqual([...numberedYears].sort((a, b) => a - b));
  const editorialEntries = [
    ["1927", /создают Киноакадемию/, /founds the Academy of Motion Picture Arts and Sciences/],
    ["1929", /первые «Оскары»/, /presents the first Oscars/],
    ["1942", /Хеди Ламарр между кино и радиосвязью/, /Hedy Lamarr on screen and on the airwaves/],
    ["1944", /Появляется «Золотой глобус»/, /The Golden Globes begin/],
    ["1946", /первый Каннский кинофестиваль/, /first Cannes Film Festival opens/],
    ["1952", /OXO переносит/, /OXO puts/],
    ["1957", /12 разгневанных мужчин/, /12 Angry Men/],
    ["1958", /Tennis for Two на осциллографе/, /Tennis for Two on an oscilloscope/],
    ["1962", /Spacewar! превращает/, /Spacewar! turns/],
    ["1964", /Билл Пит/, /Bill Peet/],
    ["1981", /первую «Золотую малину»/, /first Golden Raspberry Awards/],
    ["1986", /Иллюзия убийства/, /F\/X/],
    ["1990-е", /Зелёный экран входит/, /Green screen takes hold/, "1990s"],
    ["2005", /«Город грехов» снимают/, /Sin City builds/],
    ["2014", /Киноакадемия выпускает ACES 1\.0/, /The Academy releases ACES 1\.0/],
    ["2023", /Нифариус/, /Nefarious/],
    ["2024", /Тонстудия «Мосфильма» оцифровывает фонотеку/, /Mosfilm digitizes its sound archive/],
  ];
  for (const [year, title] of editorialEntries) {
    const entry = entries.filter({ has: page.getByRole("heading", { name: title }) });
    await expect(entry.locator(".cinema-timeline__date")).toHaveText(year);
    await expect(entry.locator("img.cinema-timeline__thumbnail")).toHaveCount(1);
  }
  const thumbnails = entries.locator(".cinema-timeline__thumbnail");
  await expect(thumbnails).toHaveCount(years.length);
  const stills = entries.locator("img.cinema-timeline__thumbnail");
  const descriptions = await stills.evaluateAll((images) => images.map((image) => image.alt));
  expect(descriptions.every((alt) => /[А-Яа-я]/.test(alt))).toBe(true);
  expect(new Set(descriptions).size).toBe(descriptions.length);
  await expect(entries.first().locator(".cinema-timeline__cover")).toHaveAccessibleDescription(
    "Свет факела освещает рисунок животных на стене пещеры.",
  );
  const urls = await stills.evaluateAll((images) =>
    images.flatMap((image) =>
      image.srcset.split(",").map((source) => source.trim().split(" ")[0]),
    ),
  );
  expect(new Set(urls).size).toBe((await stills.count()) * 2);
  for (const url of urls) {
    const file = await request.head(url);
    expect(file.status(), url).toBe(200);
    expect(file.headers()["content-type"], url).toBe("image/webp");
  }
  await expect
    .poll(() => thumbnails.first().evaluate((image) => image.naturalWidth))
    .toBeGreaterThan(0);
  await expect(entries.filter({ hasNot: page.getByRole("link") })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("navigation", { name: "Категории блога" }),
  ).toHaveCount(0);

  const date = entries.first().locator(".cinema-timeline__date");
  const title = entries.first().getByRole("heading");
  expect((await date.boundingBox()).x).toBeLessThan(
    (await title.boundingBox()).x,
  );

  expect((await thumbnails.first().boundingBox()).width).toBeGreaterThan(190);
  for (const width of [320, 360, 430, 600]) {
    await page.setViewportSize({ width, height: 800 });
    const dateBox = await date.boundingBox();
    const imageBox = await thumbnails.first().boundingBox();
    const titleBox = await title.boundingBox();
    expect(imageBox.y).toBeGreaterThanOrEqual(dateBox.y + dateBox.height);
    expect(imageBox.x).toBeCloseTo(dateBox.x, 0);
    expect(imageBox.width).toBeCloseTo(Math.min(titleBox.width, 420), 0);
    expect(imageBox.height).toBeCloseTo((imageBox.width * 9) / 16, 0);
    expect(imageBox.y + imageBox.height).toBeLessThan(titleBox.y);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await page.getByRole("button", { name: "ENG" }).click();
  await expect(
    page.getByRole("heading", { name: "A History of Cinema", level: 1 }),
  ).toBeVisible();
  const translatedDescriptions = await stills.evaluateAll((images) => images.map((image) => image.alt));
  expect(translatedDescriptions).toHaveLength(descriptions.length);
  expect(new Set(translatedDescriptions).size).toBe(translatedDescriptions.length);
  expect(translatedDescriptions.every((alt, index) => alt.trim() && alt !== descriptions[index])).toBe(true);
  await expect(entries.last().getByRole("heading")).toContainText("Academy");
  await expect(entries.nth(1)).toContainText("Theater at Epidaurus");
  await expect(entries.nth(2)).toContainText("York Mystery Plays");
  await expect(entries.nth(3)).toContainText("Shakespeare’s Globe Theatre");
  for (const [year, , title, enYear = year] of editorialEntries) {
    const entry = entries.filter({ has: page.getByRole("heading", { name: title }) });
    await expect(entry.locator(".cinema-timeline__date")).toHaveText(enYear);
  }
});

test("archive covers prefer GIF, fall back to looping video and open a keyboard gallery", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: "block", reducedMotion: "reduce" });
  try {
    const page = await context.newPage();
    await page.route("**/brand/cinema-history/melies-moon.gif", (route) => route.abort());
    await page.goto("/blog/istoriya-kino/");
    const motion = page.getByRole("button", { name: "Анимация", exact: true });
    await expect(motion).toHaveAttribute("aria-pressed", "false");
    const horse = page.getByAltText(/Галоп Салли Гарднер/);
    await horse.scrollIntoViewIfNeeded();
    await expect(horse).toHaveAttribute("src", /muybridge\.webp$/);

    await motion.click();
    await horse.scrollIntoViewIfNeeded();
    await expect(horse).toHaveAttribute("src", /muybridge\.gif$/);
    const moon = page.getByRole("button", { name: /Открыть обложку.*трюков Мельеса/ });
    await moon.scrollIntoViewIfNeeded();
    const clip = moon.locator("video");
    await expect(clip).toHaveJSProperty("loop", true);
    await expect(clip).toHaveJSProperty("muted", true);
    await expect.poll(() => clip.evaluate((video) => video.currentTime)).toBeGreaterThan(0);
    await page.locator(".cinema-timeline__entry").first().scrollIntoViewIfNeeded();
    await expect(clip).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await moon.click();
    const gallery = page.getByRole("dialog");
    await expect(gallery).toBeVisible();
    const year = gallery.locator(".cinema-gallery__year");
    await expect(year).toHaveText("1902");
    await expect(gallery.locator("video")).toHaveAccessibleName(/капсула попадает ей в глаз/);
    await expect(gallery.locator("video")).toHaveJSProperty("controls", true);
    await gallery.getByRole("button", { name: /С начала|Воспроизвести/ }).click();
    await page.keyboard.press("ArrowLeft");
    await expect(gallery.getByRole("heading")).not.toContainText("Мельеса");
    await expect(gallery.getByRole("heading")).toBeFocused();
    await expect(gallery.getByRole("heading")).toHaveCSS("outline-style", "none");
    await expect(year).toHaveText("1901–1902");
    await page.keyboard.press("ArrowRight");
    await expect(gallery.getByRole("heading")).toContainText("Мельеса");

    await gallery.hover();
    await page.mouse.wheel(0, 120);
    await expect(year).toHaveText("1906");
    await page.mouse.wheel(0, -120);
    await expect(year).toHaveText("1902");

    await page.keyboard.press("Tab");
    await expect(gallery.getByRole("button", { name: "Закрыть галерею" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(gallery).toHaveCount(0);
    await expect(moon).toBeFocused();
    await expect(page.getByText(/Prince of Persia \(1989\)/)).toBeVisible();
  } finally {
    await context.close();
  }
});

test("cinema periods fit on desktop and the cached article reopens offline", async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options) {
      if (this.classList.contains("cinema-timeline__entry")) {
        document.documentElement.dataset.periodScroll = options?.behavior;
      }
      return scroll.call(this, options);
    };
  });
  await page.goto("/blog/istoriya-kino/");
  await page.getByRole("button", { name: "ENG" }).click();
  const date = page.getByText("Paleolithic", { exact: true });
  await expect(date).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [768, 1024, 1440, 2048]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await date.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const cover = element.closest("li").querySelector(".cinema-timeline__cover");
      return cover.getBoundingClientRect().left - range.getBoundingClientRect().right;
    })).toBeGreaterThan(0);
  }

  const period = page.getByRole("combobox", { name: "Period" });
  await period.press("ArrowDown");
  const list = page.getByRole("listbox", { name: "Period" });
  await expect(list).toHaveClass(/site-dropdown__panel/);
  await page.keyboard.press("Escape");
  await expect(period).toBeFocused();
  await period.click();
  await list.getByRole("option", { name: "1980s", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-period-scroll", "smooth");
  await expect(page.getByRole("heading", { name: /first Golden Raspberry Awards/ })).toBeInViewport();
  await expect(page.locator(".cinema-toolbar")).toHaveCSS("backdrop-filter", "blur(12px)");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await period.click();
  await list.getByRole("option", { name: "1950s", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-period-scroll", "instant");
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL), { timeout: 15000 }).toContain("cinema-sw.js");
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole("heading", { name: "A History of Cinema", level: 1 })).toBeVisible();
    const cover = page.getByRole("button", { name: /Open cover: Movement on cave walls/ });
    await cover.click();
    const image = page.getByRole("dialog").locator("img");
    await expect.poll(() => image.evaluate((element) => element.naturalWidth)).toBeGreaterThan(0);
    const range = await page.evaluate(async () => {
      const response = await fetch("/brand/cinema-history/melies-moon.mp4", { headers: { Range: "bytes=0-127" } });
      return [response.status, (await response.arrayBuffer()).byteLength];
    });
    expect(range).toEqual([206, 128]);
  } finally {
    await context.setOffline(false);
  }
});

test("public blog uses a skeleton while the catalogue is loading and prefetches article links", async ({ page }) => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  await page.route("**/blog-index.json*", async (route) => {
    await pending;
    await route.continue();
  });
  await page.goto("/blog/", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".site-skeleton")).toBeVisible();
  release();
  const article = page.getByRole("link", { name: /История кино/ });
  await article.focus();
  await expect(page.locator('link[rel="prefetch"][href="/blog/istoriya-kino/"]')).toHaveCount(1);
});
