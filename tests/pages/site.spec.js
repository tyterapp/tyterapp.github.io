import { test, expect } from "@playwright/test";
import { parseProAccessList } from "../../src/pro-access.js";
import { readFile } from "node:fs/promises";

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
    expect(html).toMatch(
      /property="og:image"\s+content="https:\/\/tyter\.app\/brand\/tyter-social-cover.png"/,
    );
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
  expect(await (await request.get("/robots.txt")).text()).toContain(
    "Sitemap: https://tyter.app/sitemap.xml",
  );
  expect(await (await request.get("/sitemap.xml")).text()).toContain(
    "<loc>https://tyter.app/b</loc>",
  );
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
  for (const route of ["/beta", "/beta/", "/pro/"]) {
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
    await expect(
      page.getByRole("heading", { name: "404", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Страница не найдена" }),
    ).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex",
    );
    await expect(
      page.getByRole("link", { name: "Бесплатная версия", exact: true }),
    ).toHaveAttribute("href", "/free");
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
  await page.getByRole("link", { name: "На главную", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Сценарий без хаоса" }),
  ).toBeVisible();
});

test("film history is discoverable and reads as one chronological article", async ({
  page,
  request,
}) => {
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
  const cover = card.locator("img");
  await expect
    .poll(() => cover.evaluate((img) => img.naturalWidth))
    .toBeGreaterThan(0);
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
  expect(years.length).toBeGreaterThanOrEqual(87);
  expect(years).toContain("1895");
  expect(years).toContain("1995");
  expect(years.at(-1)).toBe("2026");
  expect(years[0]).toBe("Палеолит");
  expect(years[1]).toBe("IV век до н. э.");
  const numberedYears = years.slice(2).map((year) => Number(year.slice(0, 4)));
  expect(numberedYears.every(Number.isFinite)).toBe(true);
  expect(numberedYears).toEqual([...numberedYears].sort((a, b) => a - b));
  expect(years.filter((year) => year === "2016")).toHaveLength(2);
  for (const title of [
    "Театр в Эпидавре",
    "Система Станиславского",
    "Силуэты Лотты Райнигер",
    "Клип в невесомости",
    "Фонотека «Мосфильма»",
    "ИИ для постпродакшена Бена Аффлека",
  ]) {
    await expect(
      timeline.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
  }
  const thumbnails = entries.locator(".cinema-timeline__thumbnail");
  await expect(thumbnails).toHaveCount(years.length);
  const urls = await thumbnails.evaluateAll((images) =>
    images.flatMap((image) =>
      image.srcset.split(",").map((source) => source.trim().split(" ")[0]),
    ),
  );
  expect(new Set(urls).size).toBe(years.length * 2);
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

  expect((await thumbnails.first().boundingBox()).width).toBe(112);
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
  await expect(entries.nth(1).locator(".cinema-timeline__date")).toHaveText(
    "4th century BCE",
  );
  await expect(entries.last().getByRole("heading")).toContainText(
    "Tyter Launches",
  );
});
