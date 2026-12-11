import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { SITE_ORIGIN } from "../src/site-origin.js";

const counter = `<!-- Yandex.Metrika counter -->
    <script>
      if (location.origin === "${SITE_ORIGIN}" && location.pathname === "/") {
        (function (m, e, t, r, i, k, a) {
          m[i] = m[i] || function () { (m[i].a = m[i].a || []).push(arguments); };
          m[i].l = Date.now();
          for (var j = 0; j < e.scripts.length; j++) {
            if (e.scripts[j].src === r) return;
          }
          k = e.createElement(t);
          a = e.getElementsByTagName(t)[0];
          k.async = true;
          k.src = r;
          a.parentNode.insertBefore(k, a);
        })(window, document, "script", "https://mc.yandex.ru/metrika/tag.js", "ym");

        ym(91913661, "init", {
          clickmap: true,
          referrer: document.referrer,
          url: location.href,
          accurateTrackBounce: true,
          trackLinks: true
        });
      }
    </script>
    <noscript><div><img src="https://mc.yandex.ru/watch/91913661" style="position:absolute; left:-9999px;" alt="" /></div></noscript>
    <!-- /Yandex.Metrika counter -->`;

// Other routes, including house snapshots, copy index.html during the build.
export async function writeLandingMetrika(output) {
  const index = path.join(output, "index.html");
  const html = await readFile(index, "utf8");
  if (html.includes("<!-- Yandex.Metrika counter -->")) return;
  if (!html.includes("<body>")) throw new Error("Missing landing page body");
  await writeFile(index, html.replace("<body>", `<body>
    ${counter}`));
}
