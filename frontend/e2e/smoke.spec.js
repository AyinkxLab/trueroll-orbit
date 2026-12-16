import { test, expect } from "@playwright/test";

const ADDRESS = "GDWDXEQYLZSJ7W3OKT6HBOJJFWPTZ2LOSY7QWRHHPIDIL67JEYVLJS2YG";

test.beforeEach(async ({ page }) => {
  await page.addInitScript((address) => {
    const nativePostMessage = window.postMessage.bind(window);
    window.postMessage = (data, origin) => {
      if (data && data.source === "FREIGHTER_EXTERNAL_MSG_REQUEST") {
        setTimeout(() => {
          window.dispatchEvent(
            new MessageEvent("message", {
              source: window,
              data: {
                source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
                messagedId: data.messageId,
                messageId: data.messageId,
                isConnected: true,
                publicKey: address,
                network: "TESTNET",
                networkDetails: {
                  network: "TESTNET",
                  networkName: "Testnet",
                  networkUrl: "https://horizon-testnet.stellar.org",
                  networkPassphrase: "Test SDF Network ; September 2015",
                },
              },
            }),
          );
        }, 0);
        return;
      }
      nativePostMessage(data, origin);
    };
  }, ADDRESS);
  // Keep tests hermetic: no Worker calls from the browser.
  await page.route("**/api/**", (route) => route.fulfill({ status: 200, body: "{}" }));
  await page.route("https://trueroll-orbit-api.olayinkaawal00.workers.dev/**", (route) =>
    route.fulfill({ status: 200, body: "{}" }),
  );
});

test("renders the redesigned shell, connects a mock wallet and exposes the modes", async ({
  page,
}) => {
  await page.goto("/");

  await expect(page.getByText("TRUEROLL").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Predict & Roll" })).toBeVisible();

  for (const label of [
    "Exact",
    "Low 1–3",
    "High 4–6",
    "2 Dice Sum",
    "Coin Flip",
    "Plinko",
    "Crash",
    "Mines",
    "Lucky 100",
  ]) {
    await expect(page.locator("#modes button", { hasText: label }).first()).toBeVisible();
  }

  await page.getByRole("button", { name: /connect freighter/i }).click();
  await expect(page.getByText(/GDWD/).first()).toBeVisible();

  await page.getByRole("radio", { name: "Select number 3" }).click();
  await expect(page.getByRole("radio", { name: "Select number 3" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(
    page.getByRole("button", { name: /ROLL FOR|HOUSE|SELECT|CONNECT/i }).first(),
  ).toBeVisible();
});

test("sidebar navigates to separate games, feed, fairness and agent pages", async ({
  page,
}) => {
  await page.goto("/");
  await page.goto("/#/games");
  await expect(page.getByRole("heading", { name: "Pick your game" })).toBeVisible();
  await page.goto("/#/feed");
  await expect(page.getByRole("heading", { name: "Roll feed" })).toBeVisible();
  await page.goto("/#/leaders");
  await expect(page.getByRole("heading", { name: "Top players" })).toBeVisible();
  await page.goto("/#/fairness");
  await expect(page.getByRole("heading", { name: "How fairness works" })).toBeVisible();
  await page.goto("/#/agent");
  await expect(page.locator("section#page-agent")).toBeVisible();
});

test("fairness verifier rejects garbage input with a clear message", async ({ page }) => {
  await page.goto("/#/fairness");
  await page.getByLabel("Game ID").fill("0");
  await page.getByRole("button", { name: /verify game/i }).click();
  await expect(page.getByRole("alert")).toContainText(/valid game id/i);
});
