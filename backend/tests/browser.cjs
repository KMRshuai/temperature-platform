const assert = require("node:assert/strict");
const base = process.env.TEST_URL;
assert(
  base &&
    /^http:\/\/127\.0\.0\.1:\d+$/.test(base) &&
    base !== "http://127.0.0.1:8000" &&
    process.env.TEST_KEY,
  "Use an isolated loopback test database",
);
const shots = require("node:fs")
  .readFileSync(require("node:path").join(__dirname, "firmware.jsonl"), "utf8")
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line));
const { chromium } = require("playwright-core");
(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("request", (r) => {
      if (!r.url().startsWith(base + "/")) errors.push(r.url());
    });
    await page.addInitScript(() => {
      localStorage.mode = "DEMO";
    });
    await page.goto(base);
    await page.getByText("等待设备接入").waitFor({ timeout: 4000 });
    assert.equal(
      (await (await page.request.get(base + "/api/v1/history")).json()).total,
      0,
    );
    assert.doesNotMatch(
      await page.locator("body").innerText(),
      /DEMO|演示|模拟|REAL/,
    );
    assert.equal(await page.locator(".averages [title=未测量]").count(), 3);
    const upload = async (data) => {
      const r = await page.request.post(base + "/api/v1/readings", {
        data,
        headers: { Authorization: "Bearer " + process.env.TEST_KEY },
      });
      assert.equal(r.status(), 200);
    };
    const click = (s) =>
      page.getByText(s, { exact: true }).first().click({ timeout: 3000 });
    const menu = page.getByRole("button", { name: "更多功能" });
    const navigate = async (s) => {
      await menu.click();
      await page
        .locator("nav")
        .getByRole("button", { name: s, exact: true })
        .click({ timeout: 3000 });
      await page
        .locator(".heading h2")
        .getByText(s, { exact: true })
        .waitFor({ timeout: 3000 });
    };
    const check = async () => {
      if (
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        )
      )
        throw Error("overflow");
    };
    await page.waitForSelector(".ring", { timeout: 5000 });
    await page.waitForTimeout(700);
    for (const [width, height] of [
      [1920, 1080],
      [1440, 900],
      [1366, 768],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(350);
      await check();
      if (await page.locator("aside").count()) throw Error("sidebar");
      const chart = await page.locator(".inputchart").boundingBox();
      if (chart.width < width * 0.89) throw Error("chart width");
      await menu.click();
      await page.keyboard.press("Escape");
      if (await page.locator("#more-links").isVisible())
        throw Error("escape menu");
      await menu.click();
      await page.locator(".heading h2").click();
      if (await page.locator("#more-links").isVisible())
        throw Error("dismiss menu");
      console.log(
        width,
        await page.locator(".card").count(),
        await page.locator(".verdict h2").innerText(),
      );
      await page.screenshot({ path: width + ".png" });
    }
    if ((await page.locator(".trace canvas").count()) !== 1)
      throw Error("expected one plot");
    if ((await page.locator(".channelPicker button").count()) !== 6)
      throw Error("channel picker");
    for (let j = 5; j >= 0; j--) {
      await page.locator(".channelPicker button").nth(j).click();
      if ((await page.locator(".tracehead b").innerText()) !== "IN" + (j + 1))
        throw Error("wrong channel");
      if ((await page.locator(".averages strong").count()) !== 3)
        throw Error("averages");
    }
    await upload(shots[3]);
    await upload(shots[0]);
    await upload(shots[2]);
    await page.getByText("三档测量中").waitFor({ timeout: 5000 });
    assert.equal(await page.locator(".averages [title=未测量]").count(), 1);
    await upload(shots[3]);
    await page.locator(".attention button").first().waitFor({ timeout: 5000 });
    await page.locator(".wavecontrols button").click();
    for (const [i, expected] of ["10.00", "30.00", "60.00"].entries()) {
      if (
        (await page.locator(".averages strong").nth(i).innerText()) !== expected
      )
        throw Error("wrong reading");
    }
    await page.locator(".attention button").first().click();
    await page.waitForSelector("[role=dialog] table");
    await click("查看固件判定顺序与条件");
    await page.waitForSelector("[role=dialog] details[open] p");
    await check();
    await page.keyboard.press("Escape");
    await page.locator(".channelPicker button").nth(4).click();
    await page.locator(".inspect").click();
    await page.waitForSelector("[role=dialog]");
    await page.keyboard.press("Escape");
    for (const s of ["历史记录", "检测报告", "设备管理"]) {
      await navigate(s);
      await page.waitForTimeout(250);
      await check();
      await click("返回总览");
      await page.waitForSelector(".trace canvas");
      if ((await page.locator(".tracehead b").innerText()) !== "IN5")
        throw Error("channel reset");
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await navigate("历史记录");
    await page.waitForSelector("tbody input");
    await page.locator("tbody input").first().check();
    await page.locator("tbody input").nth(1).check();
    console.log("compare", await page.locator("table").count());
    await navigate("检测报告");
    await click("查看报告");
    await page.waitForSelector(".report");
    console.log(await page.locator(".report").innerText());
    await page.pdf({ path: "report.pdf", format: "A4" });
    await click("返回总览");
    if (errors.length) throw Error(errors.join(", "));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
