import assert from "node:assert/strict";
import test from "node:test";
import { accountSchema, brandingSchema } from "../src/routes/settings.js";

test("branding settings accept custom colors and supported card designs", () => {
  const settings = {
    universityName: "Example University",
    shortName: "EU",
    websiteColor: "#1769aa",
    cardHeaderStartColor: "#124c78",
    cardHeaderEndColor: "#397fa8",
    cardTextColor: "#24567b",
    cardBackgroundColor: "#eaf2f8",
    cardDesign: "modern",
  };
  assert.equal(brandingSchema.safeParse(settings).success, true);
  assert.equal(brandingSchema.safeParse({ ...settings, websiteColor: "blue" }).success, false);
  assert.equal(brandingSchema.safeParse({ ...settings, cardDesign: "unrecognized" }).success, false);
});

test("administrator account updates require the current password and validate new passwords", () => {
  const account = {
    firstName: "Aster",
    lastName: "Example",
    email: "ADMIN@example.edu",
    currentPassword: "current-password",
  };
  const parsed = accountSchema.safeParse(account);
  assert.equal(parsed.success, true);
  assert.equal(parsed.data.email, "admin@example.edu");
  assert.equal(accountSchema.safeParse({ ...account, newPassword: "123456789012" }).success, true);
  assert.equal(accountSchema.safeParse({ ...account, newPassword: "short" }).success, false);
  assert.equal(accountSchema.safeParse({ ...account, newPassword: "a".repeat(73) }).success, false);
  assert.equal(accountSchema.safeParse({ ...account, newPassword: "é".repeat(37) }).success, false);
  assert.equal(accountSchema.safeParse({ ...account, currentPassword: "" }).success, false);
  assert.equal(accountSchema.safeParse({ ...account, email: "not-an-email" }).success, false);
});
