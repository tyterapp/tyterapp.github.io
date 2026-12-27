import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

async function seedCanvas(page, objects, scripts = []) {
  await page.route("**/beta/", route => route.fulfill({ contentType: "text/html", body: "<title>Seed workspace</title>" }), { times: 1 });
  await page.goto("/beta/");
  await page.evaluate(async ({ items, scripts }) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("tyter-editor-example", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("workspace");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("workspace", "readwrite");
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
      transaction.objectStore("workspace").put({
        activeCanvasId: "test-canvas",
        canvases: [{ id: "test-canvas", title: "Медиа", activeId: scripts.at(-1)?.document.id ?? null, scripts, objects: items }],
      }, "beta");
    });
    db.close();
  }, { items: objects, scripts });
}

test("new screenplay and note names follow their first nonempty line", async ({ page }) => {
  await page.goto("/beta/");
  const stage = page.getByRole("main", { name: "Рабочий холст" });
  const title = stage.locator(".canvas__document h1");
  await stage.getByRole("button", { name: "Добавить сценарий" }).click();
  await expect(title).toHaveText("Untitled Draft");
  await page.getByRole("button", { name: "Новый сценарий" }).click();
  await expect(title).toHaveText("Untitled Draft 2");
  const body = stage.locator(".canvas__document .screenplay__text");
  await body.locator(".script-line__content").first().click();
  await page.keyboard.insertText("Первый кадр");
  await expect(title).toHaveText("Первый кадр");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("Вторая строка");
  await expect(title).toHaveText("Первый кадр");

  const addNote = page.getByRole("button", { name: "Добавить заметку" });
  await addNote.click();
  await addNote.click();
  const noteTitles = stage.getByRole("textbox", { name: "Название заметки" });
  await expect(noteTitles.first()).toHaveValue("Untitled Draft");
  await expect(noteTitles.nth(1)).toHaveValue("Untitled Draft 2");
  await stage.getByRole("textbox", { name: "Текст заметки" }).nth(1).fill("\n  Монтаж фильма  \nВторая строка");
  await expect(noteTitles.nth(1)).toHaveValue("Монтаж фильма");
  await stage.getByRole("textbox", { name: "Текст заметки" }).nth(1).fill("  ");
  await expect(noteTitles.nth(1)).toHaveValue("Untitled Draft 2");
  await page.keyboard.press("Control+s");
  await expect(page.getByText("Изменения сохранены локально.")).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(title).toHaveText("Первый кадр");
  await expect(noteTitles.nth(1)).toHaveValue("Untitled Draft 2");
});

test("inactive screenplay stays expanded and retains its full text when switching", async ({ page }) => {
  const scripts = ["first", "second"].map((id, i) => ({
    position: { x: i * 752, y: 0 },
    document: {
      id, title: id, content: {
        type: "doc", content: Array.from({ length: 20 }, (_, n) => ({
          type: "paragraph", attrs: { blockId: id + n, format: n === 0 ? "scene" : "action" },
          content: [{ type: "text", text: id + " line " + n }],
        })),
      },
    },
  }));
  await seedCanvas(page, [], scripts);
  await page.reload({ waitUntil: "domcontentloaded" });
  const card = (id) => page.locator('[data-canvas-item="script:' + id + '"]');
  const first = card("first"), second = card("second");
  await expect(first.locator(".screenplay__body")).toContainText("first line 19");
  const firstBox = await first.boundingBox(), secondBox = await second.boundingBox();
  expect(firstBox.height).toBe(secondBox.height);
  expect(firstBox.x + firstBox.width).toBeLessThanOrEqual(secondBox.x);
  await page.getByRole("button", { name: "Открыть сценарий first" }).focus();
  await page.keyboard.press("Enter");
  await expect(first.locator('[contenteditable="true"]')).toBeAttached();
  await expect(second.locator(".screenplay__body")).toContainText("second line 19");
  await expect(page.locator(".canvas-script__preview")).toHaveCount(0);
});

test("canvas shortcuts copy and cut a mixed group while notes keep native clipboard shortcuts", async ({ page, context }) => {
  const script = {
    position: { x: -450, y: -45 },
    history: [],
    document: {
      id: "script", title: "План",
      content: { type: "doc", content: [{ type: "paragraph", attrs: { blockId: "scene", format: "scene" },
        content: [{ type: "text", text: "ИНТ. СТУДИЯ — ДЕНЬ" }] }] },
    },
  };
  await seedCanvas(page, [{ id: "note", type: "note", title: "Монтаж", text: "Сохранить паузу", x: 270, y: 120 }], [script]);
  await page.reload({ waitUntil: "domcontentloaded" });
  const cards = page.locator("[data-canvas-item]");
  const selection = page.locator("[data-canvas-selected]");
  const offset = async (items) => items.evaluateAll(([first, second]) => {
    const script = getComputedStyle(first), note = getComputedStyle(second);
    return ["x", "y"].map((axis) =>
      parseFloat(note.getPropertyValue("--object-" + axis)) - parseFloat(script.getPropertyValue("--document-" + axis)));
  });
  await expect(cards).toHaveCount(2);
  const spacing = await offset(cards);
  await page.getByRole("main", { name: "Рабочий холст" }).focus();
  await page.keyboard.press("Control+a");
  await expect(selection).toHaveCount(2);
  await page.keyboard.press("Control+c");
  await page.mouse.move(620, 540);
  await page.keyboard.press("Control+v");
  await expect(cards).toHaveCount(4);
  await expect(selection).toHaveCount(2);
  expect(await offset(selection)).toEqual(spacing);
  await expect(selection.locator(".screenplay__body")).toContainText("СТУДИЯ");
  await expect(selection.getByRole("textbox", { name: "Текст заметки" })).toHaveValue("Сохранить паузу");

  await page.keyboard.press("Control+x");
  await expect(cards).toHaveCount(2);
  const other = await context.newPage();
  await other.goto("/beta/");
  await expect(other.locator("[data-canvas-item]")).toHaveCount(2);
  await other.getByRole("main", { name: "Рабочий холст" }).focus();
  await other.keyboard.press("Control+v");
  await expect(other.locator("[data-canvas-item]")).toHaveCount(4);
  await other.close();

  await page.bringToFront();
  const text = page.getByRole("textbox", { name: "Текст заметки" });
  await text.focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+x");
  await expect(text).toHaveValue("");
  await expect(cards).toHaveCount(2);
  await page.keyboard.press("Control+v");
  await expect(text).toHaveValue("Сохранить паузу");
  await expect(cards).toHaveCount(2);
});

test("Ctrl+D duplicates canvas selection in place and preserves the native clipboard", async ({ page }) => {
  const objects = [
    { id: "note", type: "note", title: "Монтаж", text: "Пауза", x: -180, y: 30 },
    { id: "video", type: "video", title: "Клип", source: "./sample/platform-sequence.mp4",
      mediaSize: { width: 960, height: 540 }, x: 180, y: 30 },
  ];
  await seedCanvas(page, objects);
  await page.reload({ waitUntil: "domcontentloaded" });
  const text = page.locator('[data-canvas-item="object:note"] textarea');
  await text.focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+c");
  const canvas = page.getByRole("main", { name: "Рабочий холст" });
  await canvas.focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+d");
  const copies = page.locator("[data-canvas-selected]");
  await expect(page.locator("[data-canvas-item]")).toHaveCount(4);
  await expect(copies).toHaveCount(2);
  await expect(copies.locator("video")).toHaveAttribute("src", objects[1].source);
  await expect(copies.getByRole("textbox", { name: "Текст заметки" })).toHaveValue("Пауза");
  await expect(copies.filter({ has: page.locator("video") })).toHaveCSS("--object-x", "204px");
  await expect(copies.filter({ has: page.locator("textarea") })).toHaveCSS("--object-x", "-156px");
  await text.focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Control+v");
  await expect(text).toHaveValue("ПаузаПауза");
});

test("Shift+wheel pans without extending text selection or starting a marquee", async ({ page }) => {
  const objects = [-250, 230].map((x, index) => ({
    id: "image-" + index, type: "image", title: "Кадр " + index, source: "./sample/platform-wide.jpg",
    mediaSize: { width: 960, height: 540 }, x, y: -65,
  }));
  await seedCanvas(page, objects);
  await page.reload({ waitUntil: "domcontentloaded" });
  const stage = page.getByRole("main", { name: "Рабочий холст" });
  const title = (index) => stage.getByText("Кадр " + index, { exact: true });
  const first = stage.getByRole("region", { name: "Кадр 0" });
  const textSelected = () => page.evaluate(() => window.getSelection().toString().trim());
  await title(0).click();
  await page.keyboard.down("Shift");
  await title(1).click();
  await expect.poll(textSelected).not.toBe("");
  await page.mouse.wheel(0, 80);
  await expect(first).toHaveCSS("--object-x", "-330px");
  await expect.poll(textSelected).toBe("");
  await title(0).click();
  await title(1).click();
  await expect.poll(textSelected).toBe("");
  await page.mouse.move(250, 305);
  await page.mouse.down();
  await page.mouse.move(480, 575, { steps: 5 });
  await page.mouse.up();
  await expect(stage.locator("[data-canvas-selected]")).toHaveCount(0);
  await page.keyboard.up("Shift");

  await title(0).click();
  await title(1).click({ modifiers: ["Shift"] });
  await expect.poll(textSelected).not.toBe("");
  await page.mouse.move(250, 305);
  await page.mouse.down();
  await page.mouse.move(480, 575, { steps: 5 });
  await expect(stage.locator(".canvas__marquee")).toBeVisible();
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 20);
  await expect(first).toHaveCSS("--object-x", "-350px");
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await expect(stage.locator("[data-canvas-selected]")).toHaveCount(0);

  await page.mouse.move(250, 305);
  await page.mouse.down();
  await page.mouse.move(480, 575, { steps: 5 });
  await page.mouse.up();
  await expect(first).toHaveAttribute("data-canvas-selected", "true");
});

test("dragging the picture of a playing video previews and commits the move without reloading", async ({ page }) => {
  await seedCanvas(page, [{
    id: "video", type: "video", title: "Клип", source: "./sample/platform-sequence.mp4",
    mediaSize: { width: 960, height: 540 }, x: 0, y: 0,
  }]);
  await page.reload({ waitUntil: "domcontentloaded" });
  const clip = page.getByRole("region", { name: "Клип" });
  const video = clip.locator("video");
  await video.evaluate(async (element) => {
    element.muted = true;
    element.loop = true;
    await element.play();
    window.draggedVideo = element;
    window.videoReloads = 0;
    element.addEventListener("loadstart", () => window.videoReloads++);
  });
  const before = await clip.boundingBox();
  const picture = await video.boundingBox();
  const start = { x: picture.x + picture.width / 2, y: picture.y + picture.height / 3 };
  const offset = async () => {
    const box = await clip.boundingBox();
    return [Math.round(box.x - before.x), Math.round(box.y - before.y)];
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 74, start.y + 46, { steps: 6 });
  await expect.poll(offset).toEqual([74, 46]);
  await expect(clip).toHaveCSS("--object-x", "0px");
  await expect(clip).toHaveCSS("--object-y", "0px");
  await expect(clip).not.toHaveCSS("transform", "none");
  await page.mouse.up();
  await expect(clip).toHaveCSS("--object-x", "74px");
  await expect(clip).toHaveCSS("--object-y", "46px");
  await expect(clip).toHaveCSS("transform", "none");
  await expect.poll(offset).toEqual([74, 46]);
  expect(await video.evaluate((element) =>
    element === window.draggedVideo && !element.paused && window.videoReloads === 0)).toBe(true);
  const controls = await video.boundingBox();
  await page.mouse.move(controls.x + 16, controls.y + controls.height - 18);
  await page.mouse.down();
  await page.mouse.move(controls.x + 45, controls.y + controls.height - 18, { steps: 3 });
  await page.mouse.up();
  await expect.poll(offset).toEqual([74, 46]);
  const chooser = page.waitForEvent("filechooser");
  await clip.getByRole("button", { name: "Добавить субтитры" }).click();
  await (await chooser).setFiles({
    name: "clip.vtt", mimeType: "text/vtt",
    buffer: Buffer.from("WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nТест\n"),
  });
  await expect(clip.getByRole("status")).toHaveText("Субтитры добавлены.");
});

test("dragging a selected video moves its group and a single image can move by its surface", async ({ page }) => {
  await seedCanvas(page, [
    { id: "image", type: "image", title: "Раскадровка", source: "./sample/platform-wide.jpg",
      mediaSize: { width: 960, height: 540 }, x: -240, y: 0 },
    { id: "video", type: "video", title: "Клип", source: "./sample/platform-sequence.mp4",
      mediaSize: { width: 960, height: 540 }, x: 240, y: 0 },
  ]);
  await page.reload({ waitUntil: "domcontentloaded" });
  const stage = page.getByRole("main", { name: "Рабочий холст" });
  const image = stage.getByRole("img", { name: "Раскадровка" });
  const imageCard = stage.locator('[data-canvas-item="object:image"]');
  const videoCard = stage.locator('[data-canvas-item="object:video"]');
  await expect(image).toBeVisible();
  await stage.focus();
  await page.keyboard.press("Control+a");
  await expect(stage.locator("[data-canvas-selected]")).toHaveCount(2);
  const video = videoCard.locator("video");
  await expect(video).toBeVisible();
  const picture = await video.boundingBox();
  await page.mouse.move(picture.x + picture.width / 2, picture.y + picture.height / 3);
  await page.mouse.down();
  await page.mouse.move(picture.x + picture.width / 2 + 64, picture.y + picture.height / 3 + 35, { steps: 5 });
  await page.mouse.up();
  await expect(imageCard).toHaveCSS("--object-x", "-176px");
  await expect(videoCard).toHaveCSS("--object-x", "304px");
  await expect(stage.locator("[data-canvas-selected]")).toHaveCount(2);

  await page.keyboard.press("Escape");
  const still = await image.boundingBox();
  await page.mouse.move(still.x + still.width / 2, still.y + still.height / 2);
  await page.mouse.down();
  await page.mouse.move(still.x + still.width / 2 + 48, still.y + still.height / 2 + 23, { steps: 5 });
  await page.mouse.up();
  await expect(imageCard).toHaveCSS("--object-x", "-128px");
  await expect(videoCard).toHaveCSS("--object-x", "304px");
});

test("audio artwork and YouTube cover drag while their play controls still respond", async ({ page }) => {
  const asset = (path) => new URL("../../public/ds/multiplayer/" + path, import.meta.url);
  const audio = await readFile(asset("audio/typewriter/001.mp3"));
  const poster = await readFile(asset("sample/platform-wide.jpg"));
  await page.route("https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg",
    (route) => route.fulfill({ contentType: "image/jpeg", body: poster }));
  await page.route("https://www.youtube-nocookie.com/embed/abcdefghijk?**",
    (route) => route.fulfill({ contentType: "text/html", body: "<title>Тестовый плеер</title>" }));
  await seedCanvas(page, [
    { id: "audio", type: "audio", title: "Звук", source: "data:audio/mpeg;base64," + audio.toString("base64"), x: -240, y: 0 },
    { id: "youtube", type: "video", title: "YouTube", source: "https://youtu.be/abcdefghijk", x: 240, y: 0 },
  ]);
  await page.reload({ waitUntil: "domcontentloaded" });
  const sound = page.getByRole("region", { name: "Звук" });
  const clip = page.getByRole("region", { name: "YouTube" });
  const play = clip.getByRole("link", { name: "Смотреть на YouTube в новой вкладке" });

  for (const surface of [sound.locator(".canvas-audio__record"), play]) {
    await expect(surface).toBeVisible();
    const bounds = await surface.boundingBox();
    const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y + 20, { steps: 5 });
    await page.mouse.up();
  }
  await expect(sound).toHaveCSS("--object-x", "-200px");
  await expect(clip).toHaveCSS("--object-x", "280px");
  await expect(play).toBeVisible();
  expect(page.context().pages()).toHaveLength(1);
  await clip.getByRole("button", { name: "Смотреть на холсте" }).click();
  await expect(clip.locator("iframe")).toBeVisible();

  await sound.locator("audio").evaluate((element) => { element.loop = true; });
  await sound.getByRole("button", { name: "Воспроизвести аудио" }).click();
  await expect(sound.getByRole("button", { name: "Пауза" })).toBeVisible();
  await expect(sound).toHaveCSS("--object-x", "-200px");
});

test("YouTube cards save the official title and Play opens the signed-in site", async ({ page, context }) => {
  const id = "abcdefghijk";
  const title = "Название из YouTube";
  const watchUrl = "https://www.youtube.com/watch?v=" + id + "&t=90";
  let requests = 0;
  await context.route("https://www.youtube.com/oembed?**", async (route) => {
    const endpoint = new URL(route.request().url());
    expect(endpoint.searchParams.get("url")).toBe("https://www.youtube.com/watch?v=" + id);
    requests++;
    await route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { title, html: "<iframe>unused</iframe>" } });
  });
  await context.route("https://www.youtube.com/watch?**", route => route.fulfill({ body: "YouTube watch page" }));
  await context.route("https://i.ytimg.com/**", route => route.abort());
  await seedCanvas(page, [{ id: "clip", type: "video", title: "Видео YouTube", source: "https://youtu.be/" + id + "?t=90", x: 0, y: 0 }]);
  await page.reload({ waitUntil: "domcontentloaded" });
  const card = page.getByRole("region", { name: title });
  await expect(card.getByText(title)).toBeVisible();
  const [watch] = await Promise.all([
    context.waitForEvent("page"),
    card.getByRole("link", { name: "Смотреть на YouTube в новой вкладке" }).click(),
  ]);
  await expect(watch).toHaveURL(watchUrl);
  await watch.close();
  await expect(card.locator("iframe")).toHaveCount(0);
  await page.keyboard.press("Control+s");
  await expect(page.getByText("Изменения сохранены локально.")).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(card.getByText(title)).toBeVisible();
  expect(requests).toBe(1);
});

test("Beta zooms down to 5% from the keyboard and toolbar", async ({ page }) => {
  await page.goto("/beta/");
  const stage = page.getByRole("main", { name: "Рабочий холст" });
  await stage.getByRole("button", { name: "Добавить сценарий" }).waitFor();
  const scale = page.locator(".viewport-controls__scale");
  const zoomOut = page.getByRole("button", { name: "Уменьшить масштаб (−)" });
  await stage.focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press("-");
  await expect(scale).toHaveText(/^5%/);
  await expect(zoomOut).toBeDisabled();
  await page.getByRole("button", { name: "Увеличить масштаб (+)" }).click();
  await expect(scale).toHaveText(/^10%/);
  await zoomOut.click();
  await expect(scale).toHaveText(/^5%/);
  await page.mouse.move(1200, 610);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -120);
  await expect(scale).toHaveText(/^10%/);
  await page.mouse.wheel(0, 120);
  await page.keyboard.up("Control");
  await expect(scale).toHaveText(/^5%/);
  await scale.click();
  await expect(scale).toHaveText(/^100%/);
});

test("a stored video reveals ASCII from its first decoded frame without resizing", async ({ page }) => {
  await page.addInitScript(() => {
    const drawImage = CanvasRenderingContext2D.prototype.drawImage;
    window.videoAsciiSamples = [];
    CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
      const result = drawImage.call(this, source, ...args);
      if (source instanceof HTMLVideoElement && source.nextElementSibling?.matches("canvas.canvas-load__ascii")) {
        window.videoAsciiSamples.push({
          decoded: source.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA,
          time: source.currentTime,
          paused: source.paused,
          overlaySize: Array.from(["width", "height"], (key) => source.nextElementSibling.getBoundingClientRect()[key]),
        });
      }
      return result;
    };
  });
  await seedCanvas(page, [{
    id: "video", type: "video", title: "Клип", source: "./sample/platform-sequence.mp4",
    mediaSize: { width: 3, height: 2 }, x: 0, y: 0,
  }]);
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  await page.route("**/sample/platform-sequence.mp4", async (route) => {
    await pending;
    await route.continue();
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  const card = page.getByRole("region", { name: "Клип" });
  let box;
  try {
    const skeleton = card.locator(".canvas-skeleton");
    await expect(skeleton).toBeVisible();
    await expect.poll(async () => {
      const current = await skeleton.boundingBox();
      return Math.abs(current.height - current.width * 2 / 3);
    }).toBeLessThan(1);
    box = await skeleton.boundingBox();
  } finally {
    release();
  }
  await expect(card.locator("video")).toBeVisible();
  const frame = await card.locator("video").boundingBox();
  expect(frame).toEqual(box);
  await expect.poll(() => page.evaluate(() => window.videoAsciiSamples)).toEqual([
    { decoded: true, time: 0, paused: true, overlaySize: [box.width, box.height] },
  ]);
  await expect(card.locator(".canvas-load__ascii, .canvas-skeleton")).toHaveCount(0);
  await expect(card.locator("video")).toHaveCSS("opacity", "1");
});

test("batch imports reserve the complete image and video cards before reveal", async ({ page }) => {
  await page.addInitScript(() => {
    const originalRead = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function (file) {
      if (file.type === "video/mp4") {
        window.releaseClip = () => originalRead.call(this, file);
        return;
      }
      originalRead.call(this, file);
    };
  });
  await page.goto("/beta/");
  await expect(page.locator(".project-switcher__trigger")).toBeEnabled();
  const path = (file) => new URL("../../public/ds/multiplayer/sample/" + file, import.meta.url);
  await page.getByLabel("Выберите файлы для проекта").setInputFiles([
    { name: "frame.jpg", mimeType: "image/jpeg", buffer: await readFile(path("platform-wide.jpg")) },
    { name: "clip.mp4", mimeType: "video/mp4", buffer: await readFile(path("platform-sequence.mp4")) },
  ]);
  await page.waitForFunction(() => typeof window.releaseClip === "function");
  const pending = page.locator(".canvas-object--pending");
  await expect(pending).toHaveCount(2);
  await expect(pending.locator(".canvas-skeleton")).toHaveCount(2);
  const first = await pending.filter({ hasText: "frame.jpg" }).boundingBox();
  const second = await pending.filter({ hasText: "clip.mp4" }).boundingBox();
  await page.evaluate(() => window.releaseClip());
  const image = page.getByRole("region", { name: "frame.jpg" });
  const video = page.getByRole("region", { name: "clip.mp4" });
  await expect(image.getByRole("img")).toBeVisible();
  await expect(video.locator("video")).toBeVisible();
  expect(await image.boundingBox()).toEqual(first);
  expect(await video.boundingBox()).toEqual(second);
});

test("canvas image scans in while the resource is pending and clears on load or error", async ({ page }) => {
  await page.addInitScript(() => {
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      if (this.canvas.classList.contains("canvas-load__ascii") && !window.asciiRevealGeometry) {
        window.asciiRevealGeometry = {
          overlay: this.canvas.getBoundingClientRect().toJSON(),
          image: this.canvas.previousElementSibling.getBoundingClientRect().toJSON(),
        };
      }
      return fillText.apply(this, args);
    };
  });
  await seedCanvas(page, [
    { id: "wide", type: "image", title: "Панорама", source: "./sample/platform-wide.jpg", mediaSize: { width: 1280, height: 720 }, x: -200, y: 0 },
    { id: "detail", type: "image", title: "Деталь", source: "./sample/platform-detail.jpg", mediaSize: { width: 1280, height: 720 }, x: 200, y: 0 },
  ]);

  let releaseImages;
  const pending = new Promise((resolve) => { releaseImages = resolve; });
  await page.route("**/sample/platform-wide.jpg", async (route) => {
    await pending;
    await route.continue();
  });
  await page.route("**/sample/platform-detail.jpg", async (route) => {
    await pending;
    await route.abort();
  });

  await page.reload({ waitUntil: "domcontentloaded" });
  const good = page.getByRole("region", { name: "Панорама" });
  const broken = page.getByRole("region", { name: "Деталь" });
  try {
    const loader = good.locator(".canvas-skeleton");
    await expect(loader).toBeVisible({ timeout: 3000 });
    await expect(loader).toHaveAttribute("aria-hidden", "true");
    await expect(good.locator('[aria-busy="true"]')).toBeVisible();
    await expect(broken.locator(".canvas-skeleton")).toBeVisible();
    const glyphs = loader.locator(".canvas-skeleton__glyphs");
    await expect(glyphs).toHaveCSS("background-clip", "text");
    await expect(glyphs).toHaveCSS("background-image", /linear-gradient/);
    await expect(glyphs).toHaveCSS("animation-name", "canvas-skeleton-scan");
    expect(await loader.evaluate((element) => getComputedStyle(element, "::after").content)).toBe("none");
    expect(await glyphs.evaluate((element) => {
      const scan = element.getAnimations().find((animation) => animation.animationName === "canvas-skeleton-scan");
      scan.pause();
      scan.currentTime = 300;
      const first = getComputedStyle(element).backgroundPosition;
      scan.currentTime = 1000;
      return getComputedStyle(element).backgroundPosition !== first;
    })).toBe(true);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(glyphs).toHaveCSS("animation-name", "none");
    await expect(glyphs).toHaveCSS("background-image", "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
  } finally {
    releaseImages();
  }
  const image = good.getByRole("img", { name: "Панорама" });
  const overlay = good.locator("canvas.canvas-load__ascii");
  await page.waitForFunction(() => window.asciiRevealGeometry);
  const geometry = await page.evaluate(() => window.asciiRevealGeometry);
  expect(geometry.overlay).toEqual(geometry.image);
  await expect(overlay).toHaveCount(0);
  await expect(image).toHaveCSS("opacity", "1");
  await expect(image).toHaveCSS("animation-name", "none");
  await expect(good.locator('[aria-busy="true"], .canvas-skeleton')).toHaveCount(0);
  await expect(broken.getByText("Не удалось загрузить изображение")).toBeVisible();
  await expect(broken.locator(".canvas-skeleton")).toHaveCount(0);
});

test("a pending text import shows a skeleton inside a card and releases it when the note is ready", async ({ page }) => {
  await page.addInitScript(() => {
    const read = Blob.prototype.text;
    Blob.prototype.text = async function () {
      if (this.name === "scene-notes.md") {
        await new Promise((resolve) => { window.releaseNote = resolve; });
      }
      return read.call(this);
    };
  });
  await page.goto("/beta/");
  await expect(page.locator(".project-switcher__trigger")).toBeEnabled();
  await page.getByLabel("Выберите файлы для проекта").setInputFiles({
    name: "scene-notes.md", mimeType: "text/markdown", buffer: Buffer.from("Пометки к сцене"),
  });
  const loading = page.locator(".canvas-object--pending");
  await expect(loading).toContainText("scene-notes.md");
  await expect(loading.locator(".canvas-skeleton")).toBeVisible();
  await page.evaluate(() => window.releaseNote());
  await expect(loading).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Текст заметки" })).toHaveValue("Пометки к сцене");
});

test("a portrait image reserves the size of its final canvas card while importing", async ({ page }) => {
  await page.addInitScript(() => {
    const OriginalWorker = window.Worker;
    window.Worker = class extends OriginalWorker {
      constructor(url, options) {
        super(url, options);
        if (!String(url).includes("image-import-worker")) return;
        let release = false;
        this.addEventListener("message", event => {
          if (!event.data.image || release) return;
          event.stopImmediatePropagation();
          window.releasePortrait = () => {
            release = true;
            this.dispatchEvent(new MessageEvent("message", { data: event.data }));
          };
        });
      }
    };
  });
  await page.goto("/beta/");
  await expect(page.locator(".project-switcher__trigger")).toBeEnabled();
  const png = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 960;
    const context = canvas.getContext("2d");
    context.fillStyle = "#3238c6";
    context.fillRect(0, 0, 600, 960);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await page.getByLabel("Выберите файлы для проекта").setInputFiles({
    name: "portrait.png", mimeType: "image/png", buffer: Buffer.from(png),
  });
  await page.waitForFunction(() => typeof window.releasePortrait === "function");
  const placeholder = page.locator(".canvas-object--pending .canvas-object__placeholder");
  await expect.poll(async () => {
    const { width, height } = await placeholder.boundingBox();
    return Math.abs(height - width * 960 / 600);
  }, { timeout: 3500 }).toBeLessThan(2);

  const pending = await placeholder.boundingBox();
  const pendingCard = await page.locator(".canvas-object--pending").boundingBox();
  await page.evaluate(() => window.releasePortrait());
  const image = page.getByRole("img", { name: "portrait.png" });
  await expect(image).toBeVisible();
  const ready = await image.boundingBox();
  expect(Math.abs(ready.height - pending.height)).toBeLessThan(2);
  expect(Math.abs(ready.width - pending.width)).toBeLessThan(2);
  expect(await page.getByRole("region", { name: "portrait.png" }).boundingBox()).toEqual(pendingCard);
});

test("Beta connects cards, fits the selection and restores its links", async ({ page }) => {
  await seedCanvas(page, [
    { id: "a", type: "note", title: "Пролог", text: "Дождь", x: -300, y: -40 },
    { id: "b", type: "note", title: "Финал", text: "Солнце", x: 300, y: 40 },
  ]);
  await page.reload();
  const cards = page.locator(".canvas-object");
  const links = page.locator(".node-link");
  const button = name => page.getByRole("button", { name, exact: true });
  await expect(cards).toHaveCount(2);
  await button("Связать карточки").click();
  await cards.first().click();
  await cards.last().click();
  await expect(links).toHaveCount(1);
  await button("Мини-карта").click();
  await expect(page.locator(".node-map rect")).toHaveCount(3);
  await page.keyboard.press("Control+s");
  await expect(page.locator(".workbench__toast")).toContainText("сохранены локально");
  await page.reload();
  await expect(links).toHaveCount(1);
  await links.focus();
  await page.keyboard.press("Enter");
  await expect(links).toHaveCount(0);
  await cards.first().hover();
  await cards.first().locator(".node-port").dragTo(cards.last());
  await expect(links).toHaveCount(1);
  await page.locator("main").click({ position: {x:100, y:380} });
  await page.keyboard.press("Control+a");
  await button("Выровнять по горизонтали").click();
  await expect.poll(async () => (await cards.first().boundingBox()).y - (await cards.last().boundingBox()).y).toBe(0);
  await page.keyboard.press("Shift+Digit2");
  await button("Дублировать выделение").click();
  await expect(cards).toHaveCount(4);
  await expect(links).toHaveCount(2);
});

test("Beta links selected screenplay text to the component and comment panels", async ({ page }) => {
  await page.goto("/beta/");
  await page.getByRole("button", { name: "Добавить сценарий" }).click();
  const first = page.locator(".script-line__content").first();
  await first.click();
  await page.keyboard.insertText("Нина");
  await expect(first).toHaveText("Нина");
  await page.keyboard.press("Control+a");
  await page.getByRole("button", { name: "Создать компонент из выделения" }).click();
  await expect(page.getByLabel("Название компонента", { exact:true })).toHaveValue("Нина");
  await page.keyboard.press("Escape");
  await first.click();
  await page.keyboard.press("Control+a");
  await page.getByRole("button", { name: "Комментировать выделение" }).click();
  await expect(page.getByLabel("Новый комментарий")).toBeVisible();
});

test("Beta asks before removing a card and lets Escape cancel", async ({ page }) => {
  await seedCanvas(page, [
    { id:"to-keep", type:"note", title:"Финал", text:"Рассвет", x:0, y:0 },
  ]);
  await page.reload();
  const remove = page.getByRole("button", { name:"Убрать с холста", exact:true });
  const confirm = page.getByRole("button", { name:"Подтвердить удаление", exact:true });
  await remove.click();
  await expect(confirm).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(remove).toBeFocused();
  await expect(page.getByLabel("Текст заметки", { exact:true })).toHaveValue("Рассвет");
  await remove.click();
  await confirm.click();
  await expect(page.locator(".canvas-object")).toHaveCount(0);
});

test("Beta links to interactive Tyter UI guides and back to the editor", async ({ page }) => {
  await page.goto("/beta/");
  await page.locator(".project-switcher__trigger").click();
  const guide = page.getByRole("link", { name:"Руководство Tyter UI" });
  await expect(guide).toHaveAttribute("href", "/ds/#canvas");
  await page.goto(await guide.getAttribute("href"));
  await expect(page.getByRole("heading", { level:1 })).toHaveText("Холст и ноды");
  await expect(page.getByRole("link", { name:"Открыть редактор" })).toHaveAttribute("href", "/beta/");
  await page.goto("/ds/#library");
  await expect(page.getByText(/TYTL/).first()).toBeVisible();
});

test("Tyter UI keeps its editor link and full controls on narrow screens", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 810 });
  await page.goto("/ds/#timer");
  await expect(page.locator(".editor-guide")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const id of ["timer", "format", "media", "storyboard"]) {
    await page.goto("/ds/#" + id);
    await expect(page.locator('.sidenav [aria-current="page"]')).toHaveAttribute("href", "#" + id);
    await expect(page.locator(".topbar .source-link")).toBeVisible();
    const strip = page.locator(".lab-strip");
    const layout = await strip.evaluate(el => ({
      rows: new Set([...el.children].map(button => button.getBoundingClientRect().top)).size,
      clipped: el.scrollWidth > el.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth,
    }));
    expect(layout.clipped).toBe(false);
    expect(layout.rows).toBeLessThanOrEqual(id === "format" ? 2 : 1);
    const last = strip.getByRole("button").last();
    await last.click();
    await expect(last).toHaveAttribute("aria-pressed", "true");
  }
});
