// Run only on a disposable loopback server with wave_fixture.py output.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { samples, stages } = JSON.parse(
  fs.readFileSync("testwave.json", "utf8"),
);
const base = process.env.TEST_URL;
assert(
  base &&
    /^http:\/\/127\.0\.0\.1:\d+$/.test(base) &&
    base !== "http://127.0.0.1:8000" &&
    process.env.TEST_KEY,
);
(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const p = await browser.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(String(e)));
    const post = async (path, x, status = 200, key = process.env.TEST_KEY) => {
      const r = await p.request.post(base + "/api/v1/" + path, {
        headers: { Authorization: "Bearer " + key },
        data: x,
      });
      assert.equal(r.status(), status, await r.text());
      return r.json();
    };
    const get = async (path) =>
      await (await p.request.get(base + "/api/v1/" + path)).json();
    await p.goto(base);
    await p.getByText("等待设备接入").waitFor();
    await post("readings", samples[0]);
    const firstPacket = { ...stages[0], frames: stages[0].frames.slice(0, 5) };
    await post("wave", firstPacket, 401, "wrong");
    await post("wave", { ...firstPacket, frames: ["000000"] }, 422);
    await post("wave", { ...firstPacket, sequence: 20 }, 409);
    await post("wave", firstPacket);
    await post("wave", firstPacket);
    assert.equal((await get("wave?device_id=detector-01")).frames.length, 5);
    for (const [i, stage] of stages.entries()) {
      const t0 = Date.now();
      for (let j = 0; j < stage.frames.length; j += 6) {
        const frames = stage.frames.slice(j, j + 6);
        const end = parseInt(frames.at(-1).slice(0, 6), 16) >> 10;
        const wait = end - (Date.now() - t0);
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        await post("wave", { ...stage, frames });
        if (j === 120) {
          assert.equal(await p.locator(".trace canvas").count(), 1);
          assert.equal(
            await p.locator(".averages [title=未测量]").count(),
            3 - i,
          );
          assert.ok(
            (await p.locator(".instant").allTextContents()).every(
              (x) => x !== "— V",
            ),
          );
          assert.match(await p.locator(".timeInfo").innerText(), /采集中/);
          const elapsed = Number(
            await p.locator(".trace").getAttribute("data-end"),
          );
          const offset = (stage.started_ms - stages[0].started_ms) / 1000;
          assert(elapsed > offset + 3 && elapsed < offset + 5);
          await p.locator(".channelPicker button").nth(2).click();
          assert.equal(await p.locator(".tracehead b").innerText(), "IN3");
          assert(
            Number(await p.locator(".trace").getAttribute("data-end")) >=
              elapsed,
          );
          console.log("time", elapsed);
          await p.screenshot({ path: "sampling-" + i + ".png" });
        }
      }
      await post("readings", samples[i + 1]);
      const r = await get("wave?device_id=detector-01");
      assert.equal(r.done, true);
      assert.deepEqual(r.frames, stage.frames);
      console.log("ok", stage.stage, r.frames.length, Date.now() - t0);
    }
    await post("readings", samples[4]);
    await p.waitForTimeout(2300);
    assert.equal((await get("history")).total, 1);
    assert.equal((await get("sessions/1")).snapshots.length, 4);
    assert.equal(await p.locator(".averages [title=未测量]").count(), 0);
    assert(Number(await p.locator(".trace").getAttribute("data-end")) > 24);
    await p.selectOption('[aria-label="回看档位"]', "1");
    await p.getByText("10 ℃ · 回看").waitFor({ timeout: 3000 });
    await post("readings", samples[0]);
    assert.equal(await get("wave?device_id=detector-01"), null);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
