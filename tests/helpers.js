export const BASE_URL = "http://localhost:5173";

export async function waitForAuth(page) {
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="auth-ready"]');
    if (el) return true;
    const win = typeof window !== "undefined" ? window : {};
    return !!(win.__PLAY_AUTH_READY || false);
  }, { timeout: 30_000 }).catch(() => {});
}

export async function waitForAdminRender(page) {
  await page.waitForFunction(() => {
    const win = typeof window !== "undefined" ? window : {};
    return win.__ADMIN_AUTH_READY === true;
  }, { timeout: 30_000 }).catch(() => {});
}

export async function loginAsAdmin(page) {
  const email = process.env.PLAYWRIGHT_ADMIN_EMAIL;
  const password = process.env.PLAYWRIGHT_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error("Missing PLAYWRIGHT_ADMIN_EMAIL or PLAYWRIGHT_ADMIN_PASSWORD");
  }

  await page.goto(`${BASE_URL}/`, { timeout: 30000, waitUntil: "domcontentloaded" });

  const alreadyLoggedIn = await page
    .locator("button:has-text('Logout')")
    .first()
    .isVisible({ timeout: 2000 })
    .catch(() => false);

  if (alreadyLoggedIn) {
    return;
  }

  const loggedIn = await page.evaluate(
    async (creds) => {
      try {
        const { login } = await import("/src/auth/authService.js");
        await login(creds.email, creds.password);
        return true;
      } catch {
        return false;
      }
    },
    { email, password }
  );

  if (!loggedIn) {
    throw new Error("Programmatic login failed");
  }

  await page.waitForSelector("button:has-text('Logout')", { timeout: 15000 });
}

export function getAiColorSelect(page) {
  return page.locator('select').nth(2);
}

export function getAiLevelSelect(page) {
  return page.locator('select').nth(3);
}

export function getAiStartButton(page) {
  return page.locator('button:has-text("Start")').last();
}

export function getAiStopButton(page) {
  return page.locator('button:has-text("Stop")');
}

export function getBoardResetButton(page) {
  return page.locator('button:has-text("Reset")').last();
}

export async function installAuthHook(page) {
  page.addInitScript(() => {
    window.__PLAY_AUTH_READY = false;
    window.__ADMIN_AUTH_READY = false;
    window.__ENGINE_LOGS = [];
    window.__CONSOLE_MESSAGES = [];
    window.__NETWORK_REQUESTS = [];

    const origLog = console.log;
    const origWarn = console.warn;
    const origError = console.error;

    console.log = (...args) => {
      window.__CONSOLE_MESSAGES.push({ type: "log", args: args.map(String), ts: Date.now() });
      origLog.apply(console, args);
    };
    console.warn = (...args) => {
      window.__CONSOLE_MESSAGES.push({ type: "warn", args: args.map(String), ts: Date.now() });
      origWarn.apply(console, args);
    };
    console.error = (...args) => {
      window.__CONSOLE_MESSAGES.push({ type: "error", args: args.map(String), ts: Date.now() });
      origError.apply(console, args);
    };

    if (typeof XMLHttpRequest !== "undefined") {
      const origXHR = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (method, url) {
        window.__NETWORK_REQUESTS.push({ url: String(url), ts: Date.now() });
        return origXHR.apply(this, arguments);
      };
    }

    if (typeof window.fetch === "function") {
      const origFetch = window.fetch;
      window.fetch = async function patchedFetch(input, init) {
        const url = typeof input === "string" ? input : input.url;
        window.__NETWORK_REQUESTS.push({ url: String(url), ts: Date.now() });
        try {
          const res = await origFetch.call(this, input, init);
          window.__NETWORK_REQUESTS.push({ url: String(url), status: res.status, ts: Date.now() });
          return res;
        } catch (err) {
          window.__NETWORK_REQUESTS.push({ url: String(url), error: String(err), ts: Date.now() });
          throw err;
        }
      };
    }

    window.__WORKER_COUNT = 0;
    window.__WORKER_MESSAGES = [];

    if (typeof Worker === "function") {
      const OrigWorker = Worker;
      window.Worker = function WorkerProxy(url, opts) {
        window.__WORKER_COUNT += 1;
        const worker = new OrigWorker(url, opts);
        const origPost = worker.postMessage.bind(worker);
        const origTerminate = worker.terminate.bind(worker);
        worker.postMessage = function (msg) {
          window.__WORKER_MESSAGES.push({ dir: "out", data: String(msg), ts: Date.now() });
          return origPost(msg);
        };
        worker.terminate = function () {
          window.__WORKER_MESSAGES.push({ dir: "terminate", ts: Date.now() });
          return origTerminate();
        };
        worker.addEventListener("message", (e) => {
          window.__WORKER_MESSAGES.push({ dir: "in", data: String(e.data), ts: Date.now() });
        });
        return worker;
      };
    }

    window.__SET_INTERVAL_CALLS = [];
    const origSetInterval = window.setInterval;
    window.setInterval = function (fn, ms) {
      const id = origSetInterval(fn, ms);
      window.__SET_INTERVAL_CALLS.push({ id, ms, ts: Date.now() });
      return id;
    };
  });

  await page.evaluate(() => undefined);
}
