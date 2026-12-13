import { expect, test } from "@playwright/test";

test.use({ launchOptions: { args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] } });

const header = (blockId, text, sceneVariant = "A") => ({
  type: "paragraph", attrs: { blockId, format: "scene", sceneVariant }, content: [{ type: "text", text }],
});
const action = (blockId, text) => ({
  type: "paragraph", attrs: { blockId, format: "action" }, content: [{ type: "text", text }],
});

async function importScript(page, route = "/beta", mode = "beta", title = "Проверка Typewriter") {
  const blocks = [
    header("main", "ИНТ. КАФЕ — ДЕНЬ"),
    action("start", "Текст варианта A"),
    header("next", "НАТ. ПАРК — ВЕЧЕР"),
    ...Array.from({ length: 65 }, (_, i) => action("line-" + i, "Строка " + i)),
    header("empty", "ИНТ. АРХИВ — НОЧЬ"),
  ];
  await page.goto(route);
  await expect(page.locator(".workbench")).toHaveAttribute("data-mode", mode);
  await expect(page.locator('.project-switcher__trigger')).toBeEnabled();
  await page.getByLabel("Выберите файл TYT").setInputFiles({
    name: "typewriter.tyt", mimeType: "application/vnd.tyter+json",
    buffer: Buffer.from(JSON.stringify({
      format: "tyter", version: 1,
      document: {
        title, id: "typewriter", content: { type: "doc", content: blocks },
        sceneVariants: { main: { B: [header("main", "ИНТ. КАФЕ — НОЧЬ", "B"), action("version-b", "Текст варианта B")] } },
        sceneShots: { main: { A: { frames: [{ id: "shared-frame", durationMs: 5000, image: "" }] } } },
        tyterExample: { shots: { "shared-frame": { title: "Общий кадр" } } },
      },
    })),
  });
  await expect(page.locator(".editor-deck h1")).toHaveText(title);
}

test("long draft titles leave the canvas and fullscreen controls in place", async ({ page }) => {
  const title = "ЫВ".repeat(60);
  await importScript(page, "/beta", "beta", title);
  const deck = page.locator(".canvas__document .editor-deck");
  const heading = deck.locator("h1");
  await expect(heading).toHaveAttribute("title", title);
  await expect(heading).toHaveCSS("text-overflow", "ellipsis");
  expect(await heading.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  const bounds = await deck.boundingBox();
  for (const part of [".editor-deck__expand", ".editor-deck__panes"]) {
    const box = await deck.locator(part).boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width);
  }
  await deck.locator(".editor-deck__expand").click();
  const path = page.locator(".focus-project__path span").last();
  await expect(path).toHaveAttribute("title", title);
  expect(await path.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  const project = await page.locator(".focus-project").boundingBox();
  expect(project.x + project.width).toBeLessThanOrEqual((await page.locator(".top-session").boundingBox()).x);
});

test("repeated paste keeps the fullscreen screenplay and toolbar centered", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1284 });
  await importScript(page);
  await page.locator(".editor-deck__expand").click();
  const line = page.locator('[data-block-id="start"] .script-line__content');
  const chunk = "Сценарий".repeat(5);
  await line.click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+End");
  await page.keyboard.insertText(chunk);
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+End");
  await page.keyboard.press("Control+c");
  await page.keyboard.press("End");
  for (let i = 0; i < 12; i++) await page.keyboard.press("Control+v");
  await expect(line).toHaveText(chunk.repeat(13));

  for (const width of [2560, 1280]) {
    if (width !== page.viewportSize().width) await page.setViewportSize({ width, height: 900 });
    const pane = page.locator(".screenplay");
    expect(await pane.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    for (const part of [".screenplay__paper", ".format-dock"]) {
      const box = await pane.locator(part).boundingBox();
      expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(1);
    }
  }
});

test("fullscreen shortcuts select just the screenplay, replace it and undo", async ({ page }) => {
  await importScript(page);
  await page.locator(".editor-deck__expand").click();
  const editor = page.locator(".screenplay__text[contenteditable=true]");
  const selected = () => editor.evaluate(el => {
    const sel = getSelection();
    return el.contains(sel.anchorNode) && el.contains(sel.focusNode) ? sel.toString() : "";
  });
  await page.keyboard.press("Control+a");
  await expect.poll(selected).toMatch(/^ИНТ\. КАФЕ — ДЕНЬ[\s\S]*ИНТ\. АРХИВ — НОЧЬ$/);
  const line = editor.locator('[data-block-id="start"] .script-line__content');
  await line.click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+End");
  await expect.poll(selected).toBe("Текст варианта A");
  await page.keyboard.press("Control+b");
  await expect(line.locator("strong")).toHaveText("Текст варианта A");
  await page.keyboard.press("Control+a");
  await expect.poll(selected).toMatch(/^ИНТ\. КАФЕ — ДЕНЬ[\s\S]*ИНТ\. АРХИВ — НОЧЬ$/);
  await page.keyboard.insertText("Новая строка");
  await expect(editor.locator(".script-line__content")).toHaveText(["Новая строка"]);
  await page.keyboard.press("Control+z");
  await expect(editor).toContainText("ИНТ. АРХИВ — НОЧЬ");
  await page.getByRole("button", { name: "Печатная машинка", exact: true }).click();
  await page.keyboard.press("Control+a");
  await expect.poll(selected).toMatch(/^ИНТ\. КАФЕ — ДЕНЬ[\s\S]*ИНТ\. АРХИВ — НОЧЬ$/);
});

test("fullscreen holds the screenplay and Typewriter settings start off", async ({ page }) => {
  await importScript(page);
  await expect(page.getByLabel("Печатная машинка", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Развернуть во весь экран" }).click();
  const focus = page.getByRole("main", { name: "Полноэкранный редактор" });
  await expect(focus).toBeVisible();
  await expect(page.getByRole("main", { name: "Рабочий холст" })).toHaveCount(0);
  const toggle = focus.getByLabel("Печатная машинка", { exact: true });
  const paper = focus.locator(".screenplay__paper");
  const grainOpacity = () => paper.evaluate((element) => getComputedStyle(element, "::before").opacity);
  const triggerBounds = await toggle.boundingBox();
  expect(await grainOpacity()).not.toBe("0.08");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  const panel = focus.getByRole("region", { name: "Typewriter" });
  await expect(panel).toBeVisible();
  await expect(toggle).toBeHidden();
  await expect.poll(async () => {
    const box = await panel.boundingBox();
    return Math.abs(box.x + box.width - triggerBounds.x - triggerBounds.width) < 1 &&
      Math.abs(box.y + box.height - triggerBounds.y - triggerBounds.height) < 1;
  }).toBe(true);
  await expect.poll(grainOpacity).toBe("0.08");
  await expect(focus.locator(".typewriter-rig")).toBeVisible();
  const lamp = focus.getByRole("button", { name: "Подсветка печатной машинки" });
  const sound = focus.getByRole("button", { name: "Звук печатной машинки" });
  await expect(focus).toHaveCSS("background-color", "oklch(0 0 0)");
  await expect(focus.getByRole("group", { name: "Режим подсветки" })).toHaveCount(0);
  await lamp.click();
  const lightModes = focus.getByRole("group", { name: "Режим подсветки" });
  await expect(lightModes).toBeVisible();
  await expect.poll(async () => {
    const box = await lightModes.boundingBox();
    return box.y + box.height < (await panel.boundingBox()).y;
  }).toBe(true);
  await focus.getByRole("button", { name: "Static", exact: true }).click();
  await expect(focus.locator('img[data-renderer="Static"]')).toBeVisible();
  await expect.poll(() => focus.locator('img[data-renderer="Static"]').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  const illuminatedText = () => page.evaluate(() => {
    const highlight = CSS.highlights.get("tyter-typewriter-light");
    return highlight ? Array.from(highlight, (range) => range.toString()).join("") : "";
  });
  await focus.getByText("Текст варианта A", { exact: true }).click();
  await page.keyboard.press("End");
  await expect.poll(illuminatedText).toBe("аA");
  await page.keyboard.press("Home");
  await expect.poll(illuminatedText).toBe("Те");
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expect.poll(illuminatedText).toBe("ства");
  const glows = focus.locator(".typewriter-rig__glyph:not([hidden])");
  await expect(glows).toHaveText(["с", "т", "в", "а"]);
  await expect(glows.first()).toHaveCSS("text-shadow", /rgb/);
  await expect(focus).toHaveCSS("background-color", "oklch(0 0 0)");
  await lamp.click();
  await expect.poll(illuminatedText).toBe("");
  await sound.click();
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  await focus.getByRole("button", { name: "Закрыть настройки печатной машинки" }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(focus.locator(".typewriter-rig")).toBeVisible();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await focus.getByRole("button", { name: "Выключить печатную машинку" }).click();
  await expect(focus.locator(".typewriter-rig")).toHaveCount(0);
  await expect.poll(grainOpacity).not.toBe("0.08");
  await page.getByRole("button", { name: "Вернуться на канвас" }).click();
  await expect(page.getByRole("main", { name: "Рабочий холст" })).toBeVisible();
  await page.getByRole("button", { name: "Развернуть во весь экран" }).click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});

test("page separators scroll and scene versions share the same shot", async ({ page }) => {
  await importScript(page);
  const scene = page.getByLabel("Версия сцены 1");
  const board = page.getByRole("region", { name: "Раскадровка" });
  const sceneLabel = board.locator(".storyboard__scene-label");
  await expect(sceneLabel).toHaveText("1 A");
  await expect(board.getByRole("combobox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Общий кадр/ })).toBeVisible();
  await scene.selectOption("B");
  await expect(sceneLabel).toHaveText("1 B");
  await expect(page.getByText("Текст варианта B")).toBeVisible();
  await expect(page.getByText("Текст варианта A")).toHaveCount(0);
  await expect(page.getByText("НАТ. ПАРК — ВЕЧЕР").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Общий кадр/ })).toBeVisible();
  await page.getByRole("button", { name: "Развернуть во весь экран" }).click();
  const body = page.locator(".screenplay__body");
  await expect(body.getByLabel("Страница 2")).toHaveCount(1);
  await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await scene.selectOption("A");
  await expect(page.getByText("Текст варианта A")).toBeVisible();
});

test("Beta restores the split card after visiting the fullscreen screenplay", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 730 });
  await importScript(page);
  const card = page.locator(".canvas__document .editor-deck");
  const original = await card.boundingBox();
  await expect(card).toHaveAttribute("data-layout", "split");
  await page.getByRole("button", { name: "Развернуть во весь экран" }).click();
  const focus = page.getByRole("main", { name: "Полноэкранный редактор" });
  await expect(focus).toBeVisible();
  await page.getByRole("button", { name: "Вернуться на канвас" }).click();
  await expect(card).toHaveAttribute("data-layout", "split");
  expect(await card.boundingBox()).toEqual(original);

  await page.getByRole("button", { name: "Развернуть во весь экран" }).click();
  const paper = await focus.locator(".screenplay__paper").boundingBox();
  expect(paper.width).toBe(790);
  expect(paper.x).toBe(325);
  expect(paper.y).toBe(84);
  const path = page.locator(".focus-project__path");
  await expect(path).toContainText("Проверка Typewriter");
  const switcher = page.locator(".top-session");
  await expect(switcher.getByRole("button", { name: "Сценарий", exact: true })).toHaveAttribute("aria-pressed", "true");
  await switcher.getByRole("button", { name: "Раскадровка", exact: true }).click();
  const board = focus.getByRole("region", { name: "Раскадровка" });
  await expect(board.getByRole("button", { name: "Добавить кадр в сцену 1" })).toBeVisible();
  expect((await board.locator(".storyboard__scene").first().boundingBox()).width).toBe(1232);
  const boardScroller = await board.locator(".storyboard__body").boundingBox();
  expect(boardScroller.x + boardScroller.width).toBe(page.viewportSize().width);
  await page.getByRole("button", { name: "Вернуться на канвас" }).click();
  await expect(card).toHaveAttribute("data-layout", "split");
});

test("Beta fullscreen keeps the paper behind the dock and Typewriter", async ({ page }) => {
  await importScript(page);
  await page.getByRole("button", { name: "Развернуть во весь экран" }).click();
  const focus = page.getByRole("main", { name: "Полноэкранный редактор" });
  const body = focus.locator(".screenplay__body");
  const paper = focus.locator(".screenplay__paper");
  const dock = focus.getByRole("group", { name: "Форматы сценария" });
  const machine = focus.getByRole("button", { name: "Печатная машинка", exact: true });
  const last = body.locator('[data-block-id="empty"] .script-line__content');

  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 740 });
    await expect(page.locator(".workbench")).toHaveAttribute("data-expanded", "true");
    if (width > 760) await expect(page.locator(".workbench")).toHaveAttribute("data-focus-layout", "true");
    else await expect(page.locator(".workbench")).not.toHaveAttribute("data-focus-layout");
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect.poll(async () => {
      const view = await focus.boundingBox();
      const scroller = await body.boundingBox();
      return Math.abs(scroller.y + scroller.height - view.y - view.height);
    }).toBeLessThan(2);
    const project = await page.locator(".project-switcher").boundingBox();
    const session = await page.locator(".top-session").boundingBox();
    expect(project.x + project.width).toBeLessThanOrEqual(session.x);
    const scrollBox = await body.boundingBox();
    expect(scrollBox.y).toBe(0);
    expect(scrollBox.x + scrollBox.width).toBe(width);
    const header = width > 760 ? ".focus-project" : ".editor-deck__header";
    await expect(page.locator(header)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await body.evaluate((element) => { element.scrollTop = 200; });
    // Paper must scroll under the header, all the way to the viewport edge.
    expect(await paper.evaluate((element) => element.contains(document.elementFromPoint(innerWidth / 2, 2)))).toBe(true);
    await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    const surface = await paper.boundingBox();
    const formats = await dock.boundingBox();
    const button = await machine.boundingBox();
    expect(formats.y + formats.height).toBeLessThan(surface.y + surface.height);
    expect(button.y + button.height).toBeLessThanOrEqual(740);
    expect(formats.x + formats.width).toBeLessThan(button.x);
    await expect.poll(async () => {
      const lastLine = await last.boundingBox();
      return lastLine.y + lastLine.height - formats.y;
    }).toBeLessThan(0);
    for (const control of [dock, machine]) {
      expect(await control.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));
      })).toBe(true);
    }
  }
  expect(await body.evaluate((element) =>
    getComputedStyle(element).getPropertyValue("--tyter-scrollbar-thumb").trim() ===
    getComputedStyle(element).getPropertyValue("--tyter-color-scrollbar").trim(),
  )).toBe(true);
  await expect.poll(() => body.evaluate((element) =>
    getComputedStyle(element, "::-webkit-scrollbar").width,
  )).toBe("8px");
  await last.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("Последняя строка");
  await expect(body.getByText("Последняя строка", { exact: true })).toBeVisible();
  await expect.poll(async () => {
    const caretBottom = await page.evaluate(() => getSelection().getRangeAt(0).getBoundingClientRect().bottom);
    return caretBottom - (await dock.boundingBox()).y;
  }).toBeLessThan(0);
});

test("Enter unfolds a scene and collapsing it recovers the caret in the heading", async ({ page }) => {
  await importScript(page);
  await page.getByRole("button", { name: "Развернуть во весь экран" }).click();
  const heading = page.locator('[data-block-id="main"] .script-line__content');
  const action = page.locator('[data-block-id="start"]');
  const collapse = page.getByRole("button", { name: "Свернуть сцену 1", exact: true });
  const expand = page.getByRole("button", { name: "Развернуть сцену 1", exact: true });
  const nextLine = (id) => page.locator(".screenplay__text .script-line").evaluateAll((rows, blockId) => {
    const index = rows.findIndex((row) => row.dataset.blockId === blockId);
    const row = rows[index + 1];
    return index >= 0 && row ? { id: row.dataset.blockId, format: row.dataset.format } : null;
  }, id);
  const caret = () => page.evaluate(() => {
    const { focusNode, focusOffset } = getSelection();
    const element = focusNode instanceof Element ? focusNode : focusNode?.parentElement;
    const row = element?.closest("[data-block-id]");
    return { id: row?.dataset.blockId, offset: focusOffset };
  });

  await action.locator(".script-line__content").click();
  await collapse.click();
  await expect(action).toBeHidden();
  await expect(expand).toBeVisible();
  await expect(page.locator(".screenplay__text")).toBeFocused();
  await expect.poll(caret).toEqual({ id: "main", offset: (await heading.textContent()).length });
  await page.keyboard.press("Enter");
  await expect(action).toBeVisible();
  await expect.poll(caret).toEqual({ id: "start", offset: 0 });
  await expect(heading).toHaveText("ИНТ. КАФЕ — ДЕНЬ");
  expect(await nextLine("main")).toEqual({ id: "start", format: "action" });

  const emptyHeading = page.locator('[data-block-id="empty"] .script-line__content');
  await page.getByRole("button", { name: "Свернуть сцену 3", exact: true }).click();
  await emptyHeading.click();
  await page.keyboard.press("Enter");
  await expect(emptyHeading).toHaveText("ИНТ. АРХИВ — НОЧЬ");
  await expect.poll(() => nextLine("empty")).toMatchObject({ format: "action" });
  await expect.poll(caret).toEqual({ id: (await nextLine("empty")).id, offset: 0 });
});

test("the Typewriter lamp plays the legacy switch click on and off", async ({ page }) => {
  await page.addInitScript(() => {
    window.lampClicks = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer) window.lampClicks.push(this.buffer.duration);
      return start.apply(this, args);
    };
  });
  await importScript(page);
  await page.getByRole("button", { name: "Развернуть во весь экран" }).click();
  await page.getByLabel("Печатная машинка", { exact: true }).click();
  const lamp = page.getByRole("button", { name: "Подсветка печатной машинки" });
  await lamp.click();
  await expect(lamp).toHaveAttribute("aria-pressed", "true");
  await lamp.click();
  await expect(lamp).toHaveAttribute("aria-pressed", "false");
  const clicks = await page.evaluate(() => window.lampClicks);
  expect(clicks).toHaveLength(2);
  for (const duration of clicks) expect(duration).toBeCloseTo(0.035, 4);
});

test("large shot and canvas images are resized with alpha and persist after reload", async ({ page }) => {
  await importScript(page);
  const png = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 4200;
    canvas.height = 2800;
    const context = canvas.getContext("2d");
    context.fillStyle = "#e84155";
    context.fillRect(400, 400, 3400, 2000);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  const image = { name: "large-frame.png", mimeType: "image/png", buffer: Buffer.from(png) };
  const originalShot = page.getByRole("button", { name: /Редактировать кадр.*Общий кадр/ });
  await originalShot.click();
  const modal = page.locator(".shot-modal");
  const processor = page.waitForEvent("worker", (worker) => worker.url().includes("image-import-worker"));
  await modal.locator('input[type="file"]').setInputFiles(image);
  await processor;
  const preview = modal.locator(".shot-modal__preview > img");
  const dimensions = (locator) => locator.evaluate((img) => [img.naturalWidth, img.naturalHeight]);
  await expect(preview).toBeVisible();
  await expect.poll(() => dimensions(preview)).toEqual([2048, 1365]);
  expect(await preview.evaluate((img) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d");
    context.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data[3];
  })).toBe(0);
  await modal.getByLabel("Название", { exact: true }).fill("Готовый кадр");
  await modal.getByRole("button", { name: "Закрыть кадр" }).click();
  await page.getByLabel("Выберите файлы для проекта").setInputFiles(image);
  const card = page.locator(".canvas-object__media");
  await expect(card).toBeVisible();
  await expect.poll(() => dimensions(card)).toEqual([2048, 1365]);
  await page.reload();
  await expect(card).toBeVisible();
  await page.getByRole("button", { name: /Редактировать кадр.*Готовый кадр/ }).click();
  await expect.poll(() => dimensions(preview)).toEqual([2048, 1365]);
});

test("canvas panning moves cards before committing their positions in React", async ({ page }) => {
  await importScript(page);
  const deck = page.locator(".canvas__document");
  const initialBox = await deck.boundingBox();
  const initialStyle = await deck.getAttribute("style");
  await page.getByRole("button", { name: "Рука (H)", exact: true }).click();
  await page.mouse.move(520, 470);
  await page.mouse.down();
  await page.mouse.move(600, 508, { steps: 12 });
  await expect.poll(async () => Math.round((await deck.boundingBox()).x - initialBox.x)).toBe(80);
  expect(await deck.getAttribute("style")).toBe(initialStyle);
  await page.mouse.up();
  await expect(deck).not.toHaveAttribute("style", initialStyle);
  await expect.poll(async () => Math.round((await deck.boundingBox()).x - initialBox.x)).toBe(80);
});

test("Beta pans by wheel and temporarily activates the hand with Space", async ({ page }) => {
  await importScript(page);
  const stage = page.getByRole("main", { name: "Рабочий холст" });
  const deck = stage.locator(".canvas__document");
  const initial = await deck.boundingBox();
  const position = async () => {
    const box = await deck.boundingBox();
    return [Math.round(box.x - initial.x), Math.round(box.y - initial.y)];
  };
  await page.mouse.move(1420, 410);
  await page.mouse.wheel(0, 72);
  await expect.poll(position).toEqual([0, -72]);
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 96);
  await page.keyboard.up("Shift");
  await expect.poll(position).toEqual([-96, -72]);

  await page.keyboard.down("Space");
  await expect(stage).toHaveAttribute("data-hand", "true");
  await page.mouse.down();
  await page.mouse.move(1390, 433, { steps: 3 });
  await page.keyboard.up("Space");
  await expect(stage).not.toHaveAttribute("data-hand");
  await page.mouse.move(1370, 442, { steps: 3 });
  await page.mouse.up();
  await expect.poll(position).toEqual([-146, -40]);

  const paper = stage.locator(".screenplay__body");
  await paper.hover();
  await page.mouse.wheel(0, 120);
  await expect.poll(() => paper.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  expect(await position()).toEqual([-146, -40]);
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 40);
  await page.keyboard.up("Shift");
  await expect.poll(position).toEqual([-186, -40]);
  const line = stage.locator('[data-block-id="start"] .script-line__content');
  await line.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Space");
  await page.keyboard.insertText("Б");
  await expect(line).toHaveText("Текст варианта A Б");
  await expect(stage).not.toHaveAttribute("data-hand");
});

test("Beta zooms in and out around the cursor even after panning", async ({ page }) => {
  await importScript(page);
  const deck = page.locator(".canvas__document");
  const scale = page.locator(".viewport-controls__scale");
  await page.mouse.move(1420, 410);
  await page.mouse.wheel(0, 62);
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 104);
  await page.keyboard.up("Shift");
  await expect(deck).toHaveCSS("--document-x", "-104px");
  await expect(deck).toHaveCSS("--document-y", "-62px");

  async function zoomAt(x, y, zoom, action) {
    await page.mouse.move(x, y);
    const before = await deck.boundingBox();
    const fractionX = (x - before.x) / before.width;
    const fractionY = (y - before.y) / before.height;
    await action();
    await expect(scale).toHaveText(new RegExp("^" + zoom + "%"));
    const after = await deck.boundingBox();
    expect(Math.abs(after.x + after.width * fractionX - x)).toBeLessThan(1);
    expect(Math.abs(after.y + after.height * fractionY - y)).toBeLessThan(1);
  }

  await page.keyboard.down("Control");
  await zoomAt(1090, 390, 110, () => page.mouse.wheel(0, -120));
  await zoomAt(825, 625, 100, () => page.mouse.wheel(0, 120));
  await page.keyboard.up("Control");
  await zoomAt(1030, 600, 110, () => page.keyboard.press("="));
  await zoomAt(890, 410, 100, () => page.keyboard.press("-"));

  await zoomAt(1060, 420, 130, () => page.locator(".canvas").evaluate((element) => {
    for (let i = 0; i < 3; i++) {
      element.dispatchEvent(new WheelEvent("wheel", {
        ctrlKey: true, clientX: 1060, clientY: 420, deltaY: -120, cancelable: true,
      }));
    }
  }));
});

test("Beta pans while the middle button is held and restores the previous tool", async ({ page }) => {
  await importScript(page);
  const stage = page.getByRole("main", { name: "Рабочий холст" });
  const deck = stage.locator(".canvas__document");
  const start = await deck.boundingBox();
  const position = async () => {
    const box = await deck.boundingBox();
    return [Math.round(box.x - start.x), Math.round(box.y - start.y)];
  };
  const paper = stage.locator('[data-block-id="start"] .script-line__content');
  await paper.hover();
  const box = await paper.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.down({ button: "middle" });
  await expect(stage).toHaveAttribute("data-hand", "true", { timeout: 2000 });
  await expect(stage).toHaveCSS("cursor", "grabbing");
  await page.mouse.move(x + 64, y + 36, { steps: 4 });
  await expect.poll(position).toEqual([64, 36]);
  await page.mouse.up({ button: "middle" });
  await expect(stage).not.toHaveAttribute("data-hand");
  await page.mouse.move(x + 110, y + 70);
  await expect.poll(position).toEqual([64, 36]);
  await expect(stage.locator(".canvas__marquee")).toBeHidden();
  await expect(page.getByRole("button", { name: "Выбор (V)" })).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.down("Space");
  await page.mouse.down({ button: "middle" });
  await page.mouse.up({ button: "middle" });
  await expect(stage).toHaveAttribute("data-hand", "true");
  await page.keyboard.up("Space");
  await expect(stage).not.toHaveAttribute("data-hand");

  await page.getByRole("button", { name: "Рука (H)" }).click();
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.up({ button: "middle" });
  await expect(stage).toHaveAttribute("data-hand", "true");
});

test("Beta releases middle-button panning when the window loses focus", async ({ page }) => {
  await importScript(page);
  const stage = page.getByRole("main", { name: "Рабочий холст" });
  await page.mouse.move(1410, 470);
  await page.mouse.down({ button: "middle" });
  await expect(stage).toHaveAttribute("data-hand", "true", { timeout: 2000 });
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(stage).not.toHaveAttribute("data-hand");
  await page.mouse.up({ button: "middle" });
});

test("Beta selects multiple canvas objects with a left-button marquee", async ({ page }) => {
  await page.route("**/beta/", (route) => route.fulfill({
    contentType: "text/html", body: "<title>Seed workspace</title>",
  }), { times: 1 });
  await page.goto("/beta/");
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("tyter-editor-example", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("workspace");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const canvas = { id: "marquee", title: "Выделение", activeId: null, scripts: [], objects:
      [-400, -30, 340].map((x, i) => ({ id: "note-" + i, type: "note", title: "Заметка " + i, text: "", x, y: -55 })),
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction("workspace", "readwrite");
      tx.objectStore("workspace").put({ activeCanvasId: canvas.id, canvases: [canvas] }, "beta");
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.reload();
  const stage = page.getByRole("main", { name: "Рабочий холст" });
  const first = stage.getByRole("region", { name: "Заметка 0" });
  const second = stage.getByRole("region", { name: "Заметка 1" });
  const third = stage.getByRole("region", { name: "Заметка 2" });
  await expect(first).toBeVisible();
  const left = await first.boundingBox();
  const right = await second.boundingBox();
  const x = left.x - 15;
  const y = left.y - 15;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(right.x + right.width + 10, right.y + right.height + 10, { steps: 8 });
  await expect(stage.locator(".canvas__marquee")).toBeVisible();
  await page.mouse.up();
  await expect(stage.locator(".canvas__marquee")).toBeHidden();
  await expect(first).toHaveAttribute("data-canvas-selected", "true");
  await expect(second).toHaveAttribute("data-canvas-selected", "true");
  await expect(third).not.toHaveAttribute("data-canvas-selected");
  await page.mouse.click(x, y);
  await expect(stage.locator("[data-canvas-selected]")).toHaveCount(0);
});

test("Beta moves a selected screenplay and note together at 50% zoom", async ({ page }) => {
  await page.route("**/beta/", (route) => route.fulfill({ contentType: "text/html", body: "<title>Seed canvas</title>" }), { times: 1 });
  await page.goto("/beta/");
  await page.evaluate(async (content) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("tyter-editor-example", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("workspace");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const canvas = {
      id: "group-drag", title: "Перемещение", activeId: "script",
      scripts: [{ position: { x: -100, y: 0 }, document: { id: "script", title: "Сценарий для группы", content } }],
      objects: [
        { id: "selected", type: "note", title: "Переносимая заметка", text: "", x: 665, y: 80 },
        { id: "stationary", type: "note", title: "Неподвижная заметка", text: "", x: 665, y: 540 },
      ],
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction("workspace", "readwrite");
      tx.objectStore("workspace").put({ activeCanvasId: canvas.id, canvases: [canvas] }, "beta");
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, { type: "doc", content: [header("scene", "НАТ. ПЛОЩАДЬ — ДЕНЬ")] });
  await page.reload();
  const stage = page.getByRole("main", { name: "Рабочий холст" });
  const script = stage.locator('[data-canvas-item="script:script"]');
  const note = stage.getByRole("region", { name: "Переносимая заметка" });
  const stationary = stage.getByRole("region", { name: "Неподвижная заметка" });
  for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "Уменьшить масштаб (−)" }).click();
  await expect(page.locator(".viewport-controls__scale")).toHaveText(/^50%/);

  const cards = [script, note, stationary];
  const original = await Promise.all(cards.map((card) => card.boundingBox()));
  await page.mouse.move(original[0].x - 12, original[0].y - 12);
  await page.mouse.down();
  await page.mouse.move(original[1].x + original[1].width + 12, original[1].y + original[1].height + 12, { steps: 6 });
  await page.mouse.up();
  await expect(stage.locator("[data-canvas-selected]")).toHaveCount(2);
  await expect(stationary).not.toHaveAttribute("data-canvas-selected");

  const positions = async () => Promise.all(cards.map(async (card, index) => {
    const box = await card.boundingBox();
    return [Math.round(box.x - original[index].x), Math.round(box.y - original[index].y)];
  }));
  const handle = await note.locator(".canvas-object__header").boundingBox();
  await page.mouse.move(handle.x + 8, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + 80, handle.y + handle.height / 2 + 44, { steps: 5 });
  await expect.poll(positions, { timeout: 2500 }).toEqual([[72, 44], [72, 44], [0, 0]]);
  await expect(script).not.toHaveCSS("transform", "none");
  await expect(note).not.toHaveCSS("transform", "none");
  await expect(stationary).toHaveCSS("transform", "none");
  await page.mouse.up();
  await expect.poll(positions).toEqual([[72, 44], [72, 44], [0, 0]]);
  await expect(script).toHaveCSS("transform", "none");
  await expect(note).toHaveCSS("transform", "none");
  await expect(stage.locator("[data-canvas-selected]")).toHaveCount(2);

  const shiftedHandle = await script.locator(".editor-deck__header h1").boundingBox();
  const x = shiftedHandle.x + 10, y = shiftedHandle.y + shiftedHandle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 36, { steps: 3 });
  await expect.poll(positions).toEqual([[112, 80], [112, 80], [0, 0]]);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(positions).toEqual([[72, 44], [72, 44], [0, 0]]);

  await expect.poll(() => page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("tyter-editor-example", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const workspace = await new Promise((resolve, reject) => {
      const request = db.transaction("workspace").objectStore("workspace").get("beta");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const canvas = workspace.canvases[0];
    return [canvas.scripts[0].position, ...canvas.objects.map(({ x, y }) => ({ x, y }))];
  })).toEqual([{ x: 44, y: 88 }, { x: 809, y: 168 }, { x: 665, y: 540 }]);

  const text = note.getByRole("textbox", { name: "Текст заметки" });
  await text.fill("Текст заметки");
  await text.press("Control+a");
  await expect.poll(() => text.evaluate((node) => node.value.slice(node.selectionStart, node.selectionEnd)))
    .toBe("Текст заметки");
  await expect(stage.locator("[data-canvas-selected]")).toHaveCount(2);

  const editor = script.locator('[contenteditable="true"]');
  await editor.press("Control+a");
  await expect.poll(() => editor.evaluate((node) => node.contains(window.getSelection().anchorNode))).toBe(true);
  await expect(stage.locator("[data-canvas-selected]")).toHaveCount(2);

  await stage.focus();
  await page.keyboard.press("Control+a");
  await expect(stage.locator("[data-canvas-selected]")).toHaveCount(3);
  await page.keyboard.press("Escape");
  await expect(stage.locator("[data-canvas-selected]")).toHaveCount(0);
});

test("multiplayer Pro shows the scene label and Free has no storyboard", async ({ page }) => {
  await importScript(page, "/ds/multiplayer/pro/", "pro");
  const board = page.getByRole("region", { name: "Раскадровка" });
  await expect(board.locator(".storyboard__scene-label")).toHaveText("1 A");
  await expect(board.getByRole("combobox")).toHaveCount(0);
  await expect(board.getByRole("group", { name: "Формат нового кадра" })).toBeVisible();

  await importScript(page, "/ds/multiplayer/free/", "free");
  await expect(page.locator(".storyboard")).toHaveCount(0);
  await expect(page.getByLabel("Версия сцены 1")).toBeVisible();
});

test("viewer alias opens the read-only storyboard and scene selection follows the screenplay", async ({ page }) => {
  expect((await page.goto("/ds/viewer")).status()).toBe(200);
  await expect(page).toHaveURL(/\/ds\/multiplayer\/view\/$/);
  await expect(page.locator(".workbench")).toHaveAttribute("data-mode", "view");
  const board = page.getByRole("region", { name: "Раскадровка" });
  const sceneLabel = board.locator(".storyboard__scene-label");
  await expect(sceneLabel).toHaveText("1 A");
  await expect(board.getByRole("combobox")).toHaveCount(0);
  await page.getByRole("button", { name: /^Выбрать сцену 2 ·/ }).click();
  await expect(sceneLabel).toHaveText("2 A");
  await expect(board.getByRole("button", { name: /Отражение в окне/ })).toBeVisible();
});

test("Tyter UI documents Typewriter and removes cinema history from the brand page", async ({ page }) => {
  await page.goto("/ds/#typewriter");
  await expect(page.getByRole("heading", { name: "Typewriter", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Печатная машинка", exact: true }).click();
  await expect(page.getByRole("button", { name: "Звук печатной машинки" })).toBeVisible();
  await page.goto("/ds/#brand");
  await expect(page.locator("#brand-history")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "История кино" })).toHaveCount(0);
});


test("lamp draws independent particles while the carriage moves and recovers from context loss", async ({ page }) => {
  await page.addInitScript(() => {
    const draw = WebGLRenderingContext.prototype.drawArrays;
    WebGLRenderingContext.prototype.drawArrays = function (...args) {
      draw.apply(this, args);
      if (this.canvas.dataset.renderer !== "WebGL" || !window.sampleBeam) return;
      const { drawingBufferWidth: width, drawingBufferHeight: height } = this;
      const pixels = new Uint8Array(width * height * 4);
      this.readPixels(0, 0, width, height, this.RGBA, this.UNSIGNED_BYTE, pixels);
      let brightest = 0;
      let difference = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < Math.floor(width / 2); x++) {
          const left = pixels[(y * width + x) * 4 + 3];
          const right = pixels[(y * width + width - 1 - x) * 4 + 3];
          brightest = Math.max(brightest, left, right);
          difference = Math.max(difference, Math.abs(left - right));
        }
      }
      window.sampleBeam = false;
      window.beamSample = { brightest, difference };
    };
  });
  await importScript(page);
  await page.getByRole("button", { name: "Развернуть во весь экран" }).click();
  await page.getByRole("button", { name: "Печатная машинка", exact: true }).click();
  await page.getByRole("button", { name: "Подсветка печатной машинки" }).click();
  const beam = page.locator('canvas[data-renderer="WebGL"]');
  await expect(beam).toBeVisible();
  await expect.poll(() => beam.evaluate((canvas) => {
    const gl = canvas.getContext("webgl");
    return gl?.getProgramParameter(gl.getParameter(gl.CURRENT_PROGRAM), gl.LINK_STATUS) === true;
  })).toBe(true);
  async function sampleBeam() {
    await page.evaluate(() => { window.sampleBeam = true; });
    await page.waitForFunction(() => !window.sampleBeam);
    return page.evaluate(() => window.beamSample);
  }
  await expect(page.getByRole("main", { name: "Полноэкранный редактор" })).toHaveCSS("background-color", "oklch(0 0 0)");
  await page.getByText("Текст варианта A", { exact: true }).click();
  await page.keyboard.press("Home");
  await expect.poll(() => beam.evaluate((canvas) => {
    const rect = canvas.getBoundingClientRect();
    const caret = getSelection().getRangeAt(0).getBoundingClientRect();
    return Math.abs(rect.left + rect.width / 2 - caret.left);
  })).toBeLessThan(2);
  const start = await beam.boundingBox();
  const samples = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("ArrowRight");
    samples.push(await sampleBeam());
  }
  expect((await beam.boundingBox()).x).toBeGreaterThan(start.x + 20);
  // The light cone is symmetric, but moving dust must not form mirrored pairs.
  expect(samples.filter(({ difference }) => difference > 12).length).toBeGreaterThanOrEqual(4);
  await page.evaluate(() => {
    matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => {
      window.sampleBeam = true;
    }, { once: true });
    window.beamSample = null;
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => window.beamSample);
  const still = await page.evaluate(() => window.beamSample);
  expect(still.brightest).toBeGreaterThan(45);
  expect(still.difference).toBeLessThan(8);
  await beam.evaluate((canvas) => {
    canvas.getContext("webgl").getExtension("WEBGL_lose_context").loseContext();
  });
  await expect(page.getByRole("button", { name: "Static", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('img[data-renderer="Static"]')).toBeVisible();
});

test.describe("Touch viewport", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 740 } });
  test("Typewriter settings fit the fullscreen screenplay on a narrow touch viewport", async ({ page }) => {
    await importScript(page);
    await page.getByRole("button", { name: "Развернуть во весь экран" }).tap();
    await page.getByRole("button", { name: "Печатная машинка", exact: true }).tap();
    await page.getByRole("button", { name: "Подсветка печатной машинки" }).tap();
    const panel = page.getByRole("region", { name: "Typewriter" });
    await expect(panel).toBeVisible();
    const bounds = await panel.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    await page.getByRole("button", { name: "Закрыть настройки печатной машинки" }).tap();
    await expect(page.getByRole("button", { name: "Вернуться на канвас" })).toBeVisible();
  });
});
