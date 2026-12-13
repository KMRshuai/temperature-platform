const fs = require("node:fs"),
  assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const source = fs.readFileSync(
  __dirname + "/../../firmware/esp01s_gateway/esp01s_gateway.ino",
  "utf8",
);
const html = source.split('R"HTML(')[1].split(')HTML"')[0];
const { samples, stages } = JSON.parse(
  fs.readFileSync("testwave.json", "utf8"),
);
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(String(e)));
    let pos = 0;
    await p.route("**/*", (r) => {
      const path = new URL(r.request().url()).pathname;
      if (path === "/api/status")
        return r.fulfill({
          json: {
            data: samples[3],
            age_s: 0,
            wifi_connected: true,
            upload_enabled: true,
            http_status: 200,
          },
        });
      if (path === "/api/wave") {
        pos += 6;
        return r.fulfill({
          json: {
            ...stages[2],
            frames: stages[2].frames.slice(Math.max(0, pos - 24), pos),
          },
        });
      }
      return r.fulfill({ body: html, contentType: "text/html" });
    });
    await p.goto("http://127.0.0.1:18129/");
    await p.waitForTimeout(1500);
    assert.equal(await p.locator("canvas").count(), 1);
    assert.equal(await p.locator("#rows tr").count(), 6);
    assert.ok(
      (await p.locator("#summary b").last().innerText()).includes(
        (samples[3].channels[0].voltage_mv[2] / 1000).toFixed(4),
      ),
    );
    assert.ok(pos >= 24);
    await p.locator("#picker button").nth(3).click();
    assert.match(await p.locator("#waveTitle").innerText(), /IN4/);
    assert.deepEqual(errors, []);
    console.log("ESP HTML ok", pos);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

