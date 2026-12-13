const base = process.env.TEST_URL || "http://127.0.0.1:8000";
const { chromium } = require("playwright-core");
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage();
    await p.route("**/*", (r) =>
      r
        .request()
        .url()
        .startsWith(base + "/")
        ? r.continue()
        : r.abort(),
    );
    await p.goto(base);
    await p.waitForSelector(".card");
    await p.locator(".channelPicker button").nth(2).click();
    await p.waitForTimeout(550);
    console.log(
      "plots and averages",
      await p.locator(".trace canvas").count(),
      await p.locator(".averages strong").count(),
    );
    await p.route("**/api/v1/devices*", (r) => r.abort());
    await p.waitForSelector("text=服务连接中断", { timeout: 7000 });
    console.log("disconnect");
    await p.unroute("**/api/v1/devices*");
    await p.waitForSelector("text=服务连接中断", {
      state: "hidden",
      timeout: 7000,
    });
    console.log("recovered");
  } finally {
    await b.close();
  }
})();
