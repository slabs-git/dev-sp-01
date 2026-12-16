import { expect, type Page, test } from "@playwright/test";
import { audit, freshEmail, magicLinkFor, signIn } from "./helpers";

const PASSWORD = "maple river lantern";

/** A username unique to this test run (3–30 characters). */
const freshUsername = () => `u${Date.now().toString(36)}${Math.floor(Math.random() * 1e6)}`;

async function signUp(page: Page, username: string, email: string, password = PASSWORD) {
  await page.goto("/signup");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
}

async function passwordSignIn(page: Page, login: string, password = PASSWORD) {
  await page.goto("/signin/password");
  await page.getByLabel("Username or email").fill(login);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("the sign-in page offers LinkedIn, X, an email link and a password", async ({ page }) => {
  await page.goto("/signin");
  await expect(page.getByRole("button", { name: "Continue with LinkedIn" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with X" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await page.getByRole("link", { name: "Sign in with a username and password" }).click();
  await expect(page.getByRole("heading", { name: "Sign in with a password" })).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await page.goto("/signup");
  expect(await audit(page)).toEqual([]);
});

test("Continue with X goes to X and asks for the confirmed email", async ({ page }) => {
  let authorizeUrl = "";
  await page.route("https://x.com/**", (route) => {
    authorizeUrl = route.request().url();
    return route.fulfill({ status: 200, body: "x" });
  });
  await page.goto("/signin");
  await page.getByRole("button", { name: "Continue with X" }).click();
  await expect.poll(() => authorizeUrl).toContain("https://x.com/i/oauth2/authorize");
  const url = new URL(authorizeUrl);
  expect(url.searchParams.get("client_id")).toBe("e2e-x");
  expect(url.searchParams.get("scope")).toContain("users.email");
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
});

test("sign up with a password, confirm the email, sign out and back in", async ({ page }, info) => {
  const email = freshEmail(info);
  const username = freshUsername();
  await signUp(page, username, email);
  await expect(page).toHaveURL(/\/account\?welcome=1/);
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  const card = page.locator("#signing-in");
  await expect(card.getByText("Confirm your email", { exact: true })).toBeVisible();

  // The confirmation email: opening the link changes nothing until the button is pressed.
  const link = new URL(await magicLinkFor(email));
  expect(link.pathname).toBe("/signup/confirm");
  await page.goto(link.pathname + link.search);
  await page.getByRole("button", { name: "Confirm my email" }).click();
  await expect(page.getByRole("heading", { name: "Email confirmed" })).toBeVisible();
  await page.goto("/account");
  await expect(card.getByText("On", { exact: true })).toBeVisible();

  await card.getByRole("button", { name: "Sign out" }).click();
  // Signing out lands on the home page; going elsewhere before it does cancels the sign-out.
  await page.waitForURL((url) => url.pathname === "/");
  await passwordSignIn(page, username.toUpperCase(), "not the password at all");
  await expect(page.getByText("That username or email and password don’t match.")).toBeVisible();
  await expect(page.getByLabel("Username or email")).toHaveValue(username.toLowerCase());
  await passwordSignIn(page, email);
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
});

test("sign-up explains what to fix", async ({ page }, info) => {
  const email = freshEmail(info);
  await signUp(page, "x y", email);
  await expect(page.getByText("Use 3 to 30 letters")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(email);
  // Skip the browser's own length check to reach the server's.
  await page.goto("/signup");
  await page.locator("form", { has: page.getByLabel("Username") }).evaluate((f) => {
    f.setAttribute("novalidate", "");
  });
  await page.getByLabel("Username").fill(freshUsername());
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Use at least 10 characters.")).toBeVisible();
});

test("an address with an account can't be signed up again", async ({ page, browser }, info) => {
  const email = freshEmail(info);
  await signIn(page, email);
  const other = await browser.newPage();
  await signUp(other, freshUsername(), email);
  await expect(other.getByText("That email already has an account.")).toBeVisible();
  await other.close();
});

test("a link-only account can add a password and use it", async ({ page }, info) => {
  const email = freshEmail(info);
  const username = freshUsername();
  await signIn(page, email);
  const card = page.locator("#signing-in");
  await card.getByText("Add a password").click();
  await card.getByLabel("Username").fill(username);
  await card.getByLabel("Password").fill(PASSWORD);
  await card.getByRole("button", { name: "Save password" }).click();
  await expect(card.getByText("Password saved.")).toBeVisible();
  // Signed in by email link, so the address is already confirmed.
  await expect(card.getByText("On", { exact: true })).toBeVisible();
  const data = (await (await page.request.get("/account/export")).json()) as {
    signInMethods: string[];
  };
  expect(data.signInMethods).toEqual(["email", "password"]);
  expect(JSON.stringify(data)).not.toContain("scrypt");
  await card.getByRole("button", { name: "Sign out" }).click();
  // Signing out lands on the home page; going elsewhere before it does cancels the sign-out.
  await page.waitForURL((url) => url.pathname === "/");
  await passwordSignIn(page, username);
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
});

test("the address's owner takes back an account someone else signed up with", async ({
  page,
  browser,
}, info) => {
  const email = freshEmail(info);
  const username = freshUsername();
  const squatter = await browser.newPage();
  await signUp(squatter, username, email);
  await expect(squatter).toHaveURL(/\/account/);
  // The owner signs in with an email link; the unconfirmed password and its session go.
  await signIn(page, email);
  await expect(page.locator("#signing-in").getByText("Not set")).toBeVisible();
  await squatter.goto("/account");
  await expect(squatter).toHaveURL(/\/signin/);
  await passwordSignIn(squatter, username);
  await expect(squatter.getByText("don’t match")).toBeVisible();
  await squatter.close();
});
