import assert from "node:assert/strict";
import test from "node:test";
import QRCode from "qrcode";
import sharp from "sharp";
import { createCardPdf } from "../src/services/cardPdf.js";

test("card PDF contains front and back pages at CR80 dimensions", async () => {
  const photoBuffer = await sharp({
    create: {
      width: 32,
      height: 48,
      channels: 3,
      background: { r: 90, g: 130, b: 170 },
    },
  }).webp().toBuffer();
  const logoBuffer = await sharp({
    create: {
      width: 24,
      height: 24,
      channels: 4,
      background: { r: 20, g: 100, b: 160, alpha: 1 },
    },
  }).png().toBuffer();
  const qrBuffer = await QRCode.toBuffer("http://localhost:5173/verify/test-token");
  const pdf = await createCardPdf({
    cardNumber: "MAU-TEST001",
    cardType: "Student",
    name: "Test Student",
    gender: "Other",
    identificationNumber: "STU-001",
    college: "Demonstration College",
    department: "Computer Science",
    expirationDate: "2027-06-30",
    photoBuffer,
  }, qrBuffer, {
    universityName: "Example University",
    shortName: "EU",
    logoDataUrl: `data:image/png;base64,${logoBuffer.toString("base64")}`,
    cardHeaderStartColor: "#124c78",
    cardHeaderEndColor: "#397fa8",
    cardTextColor: "#24567b",
    cardBackgroundColor: "#eaf2f8",
    cardDesign: "modern",
  });

  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.match(pdf.toString("latin1"), /\/Count 2/);
  assert.match(pdf.toString("latin1"), /Example University ID Management/);
  assert.equal((pdf.toString("latin1").match(/\/MediaBox \[0 0 242\.645669 153\.014173\]/g) || []).length, 2);
  assert.ok((pdf.toString("latin1").match(/\/Subtype \/Image/g) || []).length >= 3);

  const minimalPdf = await createCardPdf({ cardNumber: "MAU-TEST002" }, qrBuffer, {
    universityName: "Example University",
    shortName: "EU",
    cardDesign: "minimal",
  });
  assert.match(minimalPdf.toString("latin1"), /\/Count 2/);
});
