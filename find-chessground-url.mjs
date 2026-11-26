import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";
const ADMIN_EMAIL = process.env.PLAYWRIGHT_ADMIN_EMAIL || "testadmin@iq.in";
const ADMIN_PASSWORD = process.env.PLAYWRIGHT_ADMIN_PASSWORD || "chess123";

const fs = await import("fs");
const path = await import("path");
const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  const urls = [];
  page.on("request", req => urls.push(req.url()));
  await page.goto(`${BASE_URL}/`);
  await page.waitForTimeout(3000);

  const chessgroundUrls = urls.filter(u => u.includes('chessground'));
  const depsUrls = urls.filter(u => u.includes('.vite/deps'));
  await fs.promises.mkdir(OUT_DIR, { recursive: true });
  await fs.promises.writeFile(path.join(OUT_DIR, "requests.json"), JSON.stringify({ urls: urls.slice(0, 50), chessgroundUrls, depsUrls }, null, 2));
  console.log("Chessground URLs:", chessgroundUrls);
  console.log("Deps URLs sample:", depsUrls.slice(0, 5));
  await browser.close();
})();
