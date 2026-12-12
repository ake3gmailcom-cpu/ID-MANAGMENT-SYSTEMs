import PDFDocument from "pdfkit";
import fs from "node:fs";
import sharp from "sharp";
import { fileURLToPath } from "node:url";

const cardWidth = (85.6 / 25.4) * 72;
const cardHeight = (53.98 / 25.4) * 72;
const universityLogo = fs.readFileSync(fileURLToPath(new URL("../../../frontend/public/mau-logo.png", import.meta.url)));
const validColor = (value, fallback) => /^#[0-9A-Fa-f]{6}$/.test(value || "") ? value : fallback;

export async function createCardPdf(card, qrBuffer, branding = {}) {
  const photoSource = card.photoBuffer || (card.photoPath && fs.existsSync(card.photoPath) ? card.photoPath : null);
  const photoBuffer = photoSource
    ? await sharp(photoSource).jpeg({ quality: 90 }).toBuffer()
    : null;
  const logoBuffer = branding.logoDataUrl
    ? Buffer.from(branding.logoDataUrl.replace(/^data:image\/png;base64,/, ""), "base64")
    : universityLogo;
  const universityName = branding.universityName || "Mekdela Amba University";
  const shortName = branding.shortName || "MAU";
  const headerStart = validColor(branding.cardHeaderStartColor, "#1f73ba");
  const headerEnd = validColor(branding.cardHeaderEndColor, "#3993ce");
  const cardText = validColor(branding.cardTextColor, "#2d63a0");
  const cardBackground = validColor(branding.cardBackgroundColor, "#edf5fb");
  const cardDesign = ["classic", "modern", "minimal"].includes(branding.cardDesign)
    ? branding.cardDesign
    : "classic";
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({
      size: [cardWidth, cardHeight],
      margin: 0,
      compress: true,
      info: {
        Title: `Demonstration university ID ${card.cardNumber}`,
        Author: `${universityName} ID Management`,
      },
    });
    const chunks = [];
    document.on("data", (chunk) => chunks.push(chunk));
    document.on("error", reject);
    document.on("end", () => resolve(Buffer.concat(chunks)));

    document.roundedRect(1, 1, cardWidth - 2, cardHeight - 2, cardDesign === "modern" ? 11 : 8).fill(cardBackground);
    if (cardDesign === "minimal") {
      document.rect(1, 1, cardWidth - 2, 35).fill("#ffffff");
      document.rect(1, 32, cardWidth - 2, 3).fill(headerStart);
    } else {
      const gradient = document.linearGradient(1, 1, cardWidth - 1, 1)
        .stop(0, headerStart)
        .stop(1, headerEnd);
      document.roundedRect(1, 1, cardWidth - 2, 35, cardDesign === "modern" ? 11 : 8).fill(gradient);
      document.rect(1, 28, cardWidth - 2, 8).fill(headerEnd);
    }
    document.roundedRect(8, 5, 23, 24, 2).fill("#ffffff");
    document.image(logoBuffer, 9, 6, { fit: [21, 22], align: "center", valign: "center" });
    document.fillColor(cardDesign === "minimal" ? headerStart : "#ffffff").fontSize(8)
      .text(universityName, 38, 8, { width: cardWidth - 46, ellipsis: true, lineBreak: false });
    document.fillColor(cardDesign === "minimal" ? cardText : "#ffffff").font("Helvetica").fontSize(6)
      .text(`${shortName} · ${(card.cardType || "UNIVERSITY").toUpperCase()} IDENTIFICATION`, 38, 20, { width: cardWidth - 46, ellipsis: true, lineBreak: false });

    if (photoBuffer) {
      try {
        document.image(photoBuffer, 10, 43, { fit: [54, 68], align: "center", valign: "center" });
      } catch {
        document.rect(10, 43, 54, 68).fill("#dce8f3");
        document.fillColor("#43627f").fontSize(6).text("PHOTO", 10, 74, { width: 54, align: "center", lineBreak: false });
      }
    } else {
      document.rect(10, 43, 54, 68).fill("#dce8f3");
      document.fillColor("#43627f").fontSize(6).text("PHOTO", 10, 74, { width: 54, align: "center", lineBreak: false });
    }

    const detailsX = 71;
    const detailWidth = cardWidth - 132;
    const details = [
      ["ID NUMBER", card.cardNumber],
      ["FULL NAME", card.name],
      ["GENDER", card.gender || "Not specified"],
      ["DEPARTMENT / TITLE", card.department || card.jobTitle || "University"],
      ["COLLEGE / OFFICE", card.college || card.officeName || "University"],
    ];
    let y = 44;
    for (const [label, value] of details) {
      document.fillColor("#6b8198").font("Helvetica").fontSize(4.5).text(label, detailsX, y, { lineBreak: false });
      document.fillColor(cardText).font("Helvetica-Bold").fontSize(6.5)
        .text(String(value), detailsX, y + 6, { width: detailWidth, height: 12, ellipsis: true, lineBreak: false });
      y += 21;
    }

    document.image(qrBuffer, cardWidth - 53, 89, { fit: [42, 42] });
    document.fillColor("#6e7f91").font("Helvetica").fontSize(4.5)
      .text("DEMONSTRATION TEMPLATE", 10, cardHeight - 12, { lineBreak: false });

    document.addPage({ size: [cardWidth, cardHeight], margin: 0 });
    document.roundedRect(1, 1, cardWidth - 2, cardHeight - 2, cardDesign === "modern" ? 11 : 8).fill(cardBackground);
    if (cardDesign === "minimal") {
      document.rect(1, 1, cardWidth - 2, 35).fill("#ffffff");
      document.rect(1, 32, cardWidth - 2, 3).fill(headerStart);
    } else {
      const gradient = document.linearGradient(1, 1, cardWidth - 1, 1)
        .stop(0, headerStart)
        .stop(1, headerEnd);
      document.roundedRect(1, 1, cardWidth - 2, 35, cardDesign === "modern" ? 11 : 8).fill(gradient);
      document.rect(1, 28, cardWidth - 2, 8).fill(headerEnd);
    }
    document.fillColor(cardDesign === "minimal" ? headerStart : "#ffffff").font("Helvetica-Bold").fontSize(8)
      .text("Reminder", 12, 12, { lineBreak: false });
    document.fillColor("#233f5c").font("Helvetica").fontSize(5.8);
    const reminders = [
      "Keep your ID with you at all times.",
      "If your ID is lost or damaged, you will be charged for a replacement.",
      "You must return your ID when you complete your studies or leave the university.",
      "Giving or lending your ID to anyone is prohibited.",
    ];
    let reminderY = 43;
    for (const reminder of reminders) {
      document.circle(15, reminderY + 4, 1.5).fill(headerStart);
      document.text(reminder, 22, reminderY, { width: cardWidth - 35, lineBreak: false });
      reminderY += 20;
    }
    const expiration = card.expirationDate
      ? new Date(`${String(card.expirationDate).slice(0, 10)}T00:00:00`).toLocaleDateString("en", {
          year: "numeric",
          month: "short",
          day: "numeric",
        })
      : "Not specified";
    document.fillColor(cardText).font("Helvetica-Bold").fontSize(5.5)
      .text("Phone: 097654323", 12, cardHeight - 25, { lineBreak: false });
    document.fillColor("#536d86").font("Helvetica-Bold").fontSize(6)
      .text(`Valid until: ${expiration}`, cardWidth - 110, cardHeight - 25, { width: 98, align: "right", lineBreak: false });
    document.fillColor("#77899b").font("Helvetica").fontSize(4.5)
      .text("DEMONSTRATION TEMPLATE - NOT AN OFFICIAL UNIVERSITY CREDENTIAL", 12, cardHeight - 12, { width: cardWidth - 24, align: "center", lineBreak: false });
    document.end();
  });
}
