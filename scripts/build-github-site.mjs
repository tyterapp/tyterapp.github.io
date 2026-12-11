import { writeLandingMetrika } from "./landing-metrika.mjs";
import { writeCinemaOffline } from "./cinema-offline.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { createProAccessList, PRO_CODES_URL } from "../src/pro-access.js";
import { readBlogCatalog } from "./blog-files.mjs";
import { SITE_ROUTES } from "../src/site-content.js";
import { pageMetadata, writeSiteSeo } from "./site-seo.mjs";
import { writeHouseSocialPages } from "./house-social-pages.mjs";
import { writeTelegramSocialPage } from "./telegram-social-page.mjs";
import { writeTelegraphSocialPage } from "./telegraph-social-page.mjs";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "github-pages");
let codes = process.env.TYTER_PRO_CODES;
if (!codes?.trim()) {
  if (process.env.GITHUB_ACTIONS === "true")
    throw new Error(
      "Секрет TYTER_PRO_CODES отсутствует или пуст. Добавьте список в Settings → Secrets and variables → Actions.",
    );
  try {
    codes = await readFile(path.join(root, "codes-for-pro.txt"), "utf8");
  } catch {
    throw new Error(
      "Для локальной сборки положите codes-for-pro.txt в корень проекта. На GitHub используется секрет TYTER_PRO_CODES.",
    );
  }
}
// Never publish the raw secret: the browser needs only one-way pair proofs.
const accessList = await createProAccessList(codes);
await build({ root, mode: "production", base: "/", build: { outDir: output, manifest: true } });
const articles = readBlogCatalog();
const html = await readFile(path.join(output, "index.html"), "utf8");
await writeSiteSeo(output, articles);
for (const page of [
  "app",
  "free",
  "pay",
  "pro",
  "404",
  ...SITE_ROUTES,
  ...articles.map(({ slug }) => "blog/" + slug),
]) {
  await mkdir(path.join(output, page), { recursive: true });
  await writeFile(
    path.join(output, page, "index.html"),
    pageMetadata(html, page, articles),
  );
}
await writeCinemaOffline(output);
await writeFile(path.join(output, "404.html"), pageMetadata(html, "404"));
await writeHouseSocialPages(output);
await writeTelegramSocialPage(output);
await writeTelegraphSocialPage(output);
await writeLandingMetrika(output);
await writeFile(path.join(output, ".nojekyll"), "");
await writeFile(path.join(output, "codes-for-pro.txt"), accessList, "utf8");
console.log("GitHub Pages готов: " + output);
console.log("Проверка PRO: " + PRO_CODES_URL);
if (!JSON.parse(accessList).pairs.length)
  console.warn(
    "Нет ключей с назначенным email: обновите TYTER_PRO_CODES и повторите публикацию.",
  );
