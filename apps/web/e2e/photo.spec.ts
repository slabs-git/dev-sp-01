import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { audit, freshEmail, signIn } from "./helpers";
import { illustratedHeadshot } from "./photo-fixture";

const stamp = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

test("add a headshot to the card; it's cropped, stripped and only public with the card", async ({
  page,
  request,
}, info) => {
  await signIn(page, freshEmail(info), "/profile");
  const card = page.locator("#card");
  // Without a photo, the portrait frame shows initials.
  await expect(card.locator(".tcg-portrait img")).toHaveCount(0);
  await expect(card.locator(".tcg-monogram")).toBeVisible();

  // Something that isn't an image is refused with a clear message.
  await card.getByLabel("Photo (optional)").setInputFiles({
    name: "notes.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("not a photo"),
  });
  await card.getByRole("button", { name: "Upload photo" }).click();
  await expect(
    page.locator("#card").getByText("We couldn’t read that file as a photo. Try a JPG or PNG."),
  ).toBeVisible();

  const original = await illustratedHeadshot();
  expect((await sharp(original).metadata()).exif).toBeDefined();
  await page
    .locator("#card")
    .getByLabel("Photo (optional)")
    .setInputFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer: original });
  await page.locator("#card").getByRole("button", { name: "Upload photo" }).click();
  await expect(page.getByRole("status").first()).toHaveText("Photo saved.");
  const preview = page.locator("#card .tcg-portrait img");
  await expect(preview).toBeVisible();
  await expect(preview).toHaveJSProperty("complete", true);
  expect(await preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(480);
  await expect(page.locator("#card").getByRole("button", { name: "Replace photo" })).toBeVisible();

  // Private card: the public photo address doesn't exist yet.
  const handle = `e2e-${stamp()}`;
  expect((await request.get(`/p/${handle}/photo`)).status()).toBe(404);

  await page.locator("#card").getByLabel("Show my card publicly").check();
  await page.locator("#card").getByLabel("Handle").fill(handle);
  await page.locator("#card").getByLabel("Name on the card").fill("Sky Example");
  await page.locator("#card").getByRole("button", { name: "Save card" }).click();
  await expect(page.getByRole("status").first()).toHaveText("Card settings saved.");

  await page.goto(`/p/${handle}`);
  const img = page.locator(".tcg .tcg-portrait img");
  await expect(img).toHaveAttribute("alt", "Sky Example");
  const src = (await img.getAttribute("src")) ?? "";
  expect(src).toMatch(new RegExp(`^/p/${handle}/photo\\?v=[0-9a-f]{12}$`));
  const res = await request.get(src);
  expect(res.headers()["content-type"]).toBe("image/jpeg");
  expect(res.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
  const served = await sharp(await res.body()).metadata();
  expect([served.width, served.height, served.exif]).toEqual([480, 480, undefined]);
  expect(await audit(page)).toEqual([]);

  // Removing the photo brings the initials back.
  await page.goto("/profile#card");
  await page.locator("#card").getByRole("button", { name: "Remove photo" }).click();
  await expect(page.getByRole("status").first()).toHaveText("Photo removed.");
  await expect(page.locator("#card .tcg-monogram")).toBeVisible();
  expect((await request.get(`/p/${handle}/photo`)).status()).toBe(404);
});

test("the owner's photo preview needs the owner's session", async ({ request }) => {
  expect((await request.get("/profile/photo")).status()).toBe(404);
});
