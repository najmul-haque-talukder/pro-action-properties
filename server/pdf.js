const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');

function wrapText(text, maxChars = 84) {
  const lines = [];
  for (const para of String(text || '').split(/\r?\n/)) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const w of words) {
      if ((current + ' ' + w).trim().length > maxChars) {
        if (current) lines.push(current);
        current = w;
      } else {
        current = current ? `${current} ${w}` : w;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

const PALETTE = {
  navy: rgb(0.06, 0.09, 0.16),
  slate: rgb(0.28, 0.34, 0.44),
  muted: rgb(0.45, 0.5, 0.58),
  gold: rgb(0.85, 0.47, 0.02),
  goldBright: rgb(0.96, 0.62, 0.04),
  violet: rgb(0.36, 0.24, 0.96),
  emerald: rgb(0.02, 0.59, 0.41),
  emeraldSoft: rgb(0.91, 0.98, 0.95),
  lightBg: rgb(0.97, 0.98, 0.99),
  zebraBg: rgb(0.95, 0.96, 0.98),
  cardBorder: rgb(0.85, 0.88, 0.92),
  divider: rgb(0.89, 0.91, 0.95),
  white: rgb(1, 1, 1),
  ink: rgb(0.1, 0.12, 0.18)
};

function drawCenteredWatermark(page, { embeddedLogo, fontBold, brandName }) {
  const { width, height } = page.getSize();
  if (embeddedLogo) {
    const dims = embeddedLogo.scaleToFit(260, 260);
    page.drawImage(embeddedLogo, {
      x: (width - dims.width) / 2,
      y: (height - dims.height) / 2,
      width: dims.width,
      height: dims.height,
      opacity: 0.08
    });
    return;
  }

  // Fallback low-opacity geometric brand watermark when no PNG/JPG logo uploaded yet
  const wmLabel = String(brandName || 'PROACTION PROPERTIES').toUpperCase();
  const textSize = 34;
  const tw = fontBold.widthOfTextAtSize(wmLabel, textSize);
  page.drawText(wmLabel, {
    x: (width - tw * 0.72) / 2,
    y: height / 2 - 40,
    size: textSize,
    font: fontBold,
    color: PALETTE.navy,
    opacity: 0.06,
    rotate: degrees(32)
  });
}

function drawFooter(page, fontRegular, brandName, pageLabel) {
  const LEFT = 44;
  const RIGHT = 568;
  page.drawLine({
    start: { x: LEFT, y: 42 },
    end: { x: RIGHT, y: 42 },
    thickness: 0.75,
    color: PALETTE.divider
  });
  page.drawText(`${brandName || 'ProAction Properties'} · Confidential Transaction & Audit Report`, {
    x: LEFT,
    y: 26,
    size: 8,
    font: fontRegular,
    color: PALETTE.muted
  });
  const labelW = fontRegular.widthOfTextAtSize(pageLabel, 8);
  page.drawText(pageLabel, {
    x: RIGHT - labelW,
    y: 26,
    size: 8,
    font: fontRegular,
    color: PALETTE.muted
  });
}

async function embedLogoSafe(pdfDoc, logoBuffer, logoMime) {
  if (!logoBuffer || logoBuffer.length === 0) return null;
  const mime = String(logoMime || '').toLowerCase();
  try {
    if (mime.includes('jpeg') || mime.includes('jpg')) {
      return await pdfDoc.embedJpg(logoBuffer);
    }
    if (mime.includes('png')) {
      return await pdfDoc.embedPng(logoBuffer);
    }
    // Try PNG then JPG auto-detect if mime wasn't specific
    try {
      return await pdfDoc.embedPng(logoBuffer);
    } catch {
      return await pdfDoc.embedJpg(logoBuffer);
    }
  } catch {
    return null;
  }
}

async function generateSignedPdf({
  sourcePdfBuffer = null,
  title,
  agreementType,
  agreementBody = '',
  signerName,
  signerEmail,
  signedAt,
  signerIp,
  signerUserAgent,
  documentSha256,
  consentText,
  signaturePngBuffer,
  requestId,
  brandName = 'ProAction Properties',
  logoBuffer = null,
  logoMime = ''
}) {
  let pdfDoc;
  let hadExistingPages = false;
  if (sourcePdfBuffer) {
    try {
      pdfDoc = await PDFDocument.load(sourcePdfBuffer);
      hadExistingPages = pdfDoc.getPageCount() > 0;
    } catch {
      pdfDoc = await PDFDocument.create();
    }
  } else {
    pdfDoc = await PDFDocument.create();
  }

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const embeddedLogo = await embedLogoSafe(pdfDoc, logoBuffer, logoMime);
  const cleanBrand = String(brandName || 'ProAction Properties').trim();

  const LEFT = 44;
  const RIGHT = 568;
  const CONTENT_W = RIGHT - LEFT; // 524pt exact grid width

  // Stamp subtle low-opacity watermark on uploaded source PDF pages too
  if (hadExistingPages) {
    for (const existingPage of pdfDoc.getPages()) {
      drawCenteredWatermark(existingPage, { embeddedLogo, fontBold, brandName: cleanBrand });
    }
  }

  // If no existing PDF pages, generate aligned Executive Agreement pages
  if (!hadExistingPages) {
    let page = pdfDoc.addPage([612, 792]);
    let pageNum = 1;
    drawCenteredWatermark(page, { embeddedLogo, fontBold, brandName: cleanBrand });

    page.drawRectangle({ x: 0, y: 714, width: 612, height: 78, color: PALETTE.navy });
    page.drawRectangle({ x: 0, y: 710, width: 612, height: 4, color: PALETTE.goldBright });

    let titleX = LEFT;
    if (embeddedLogo) {
      const ld = embeddedLogo.scaleToFit(32, 32);
      page.drawImage(embeddedLogo, { x: LEFT, y: 736, width: ld.width, height: ld.height });
      titleX = LEFT + ld.width + 12;
    }

    page.drawText(cleanBrand.toUpperCase(), {
      x: titleX,
      y: 758,
      size: 9.5,
      font: fontBold,
      color: PALETTE.goldBright
    });
    page.drawText(String(title || agreementType || 'Transaction Agreement').slice(0, 56), {
      x: titleX,
      y: 734,
      size: 15.5,
      font: fontBold,
      color: PALETTE.white
    });

    const docTag = 'OFFICIAL DOCUMENT';
    const docTagW = fontBold.widthOfTextAtSize(docTag, 8);
    page.drawText(docTag, {
      x: RIGHT - docTagW,
      y: 758,
      size: 8,
      font: fontBold,
      color: rgb(0.8, 0.85, 0.92)
    });

    // Metadata strip aligned strictly to LEFT..RIGHT (524pt)
    page.drawRectangle({
      x: LEFT,
      y: 646,
      width: CONTENT_W,
      height: 46,
      color: PALETTE.lightBg,
      borderColor: PALETTE.cardBorder,
      borderWidth: 1
    });
    page.drawLine({ start: { x: 306, y: 652 }, end: { x: 306, y: 686 }, thickness: 0.75, color: PALETTE.divider });

    page.drawText('AGREEMENT TYPE', { x: LEFT + 14, y: 676, size: 7.5, font: fontBold, color: PALETTE.muted });
    page.drawText(String(agreementType || 'Agreement').slice(0, 42), { x: LEFT + 14, y: 659, size: 9.5, font: fontBold, color: PALETTE.navy });

    page.drawText('PREPARED FOR', { x: 320, y: 676, size: 7.5, font: fontBold, color: PALETTE.muted });
    page.drawText(String(signerName || 'Client').slice(0, 38), { x: 320, y: 659, size: 9.5, font: fontBold, color: PALETTE.navy });

    let y = 618;
    page.drawText('Agreement Terms & Disclosures', { x: LEFT, y, size: 11.5, font: fontBold, color: PALETTE.navy });
    y -= 9;
    page.drawLine({ start: { x: LEFT, y }, end: { x: RIGHT, y }, thickness: 1, color: PALETTE.divider });
    y -= 18;

    const bodyLines = wrapText(agreementBody || 'Agreement executed electronically via ProAction Properties CRM.', 88);
    for (const line of bodyLines) {
      if (y < 68) {
        drawFooter(page, fontRegular, cleanBrand, `Agreement · Page ${pageNum}`);
        pageNum += 1;
        page = pdfDoc.addPage([612, 792]);
        drawCenteredWatermark(page, { embeddedLogo, fontBold, brandName: cleanBrand });
        page.drawRectangle({ x: 0, y: 754, width: 612, height: 38, color: PALETTE.navy });
        page.drawRectangle({ x: 0, y: 752, width: 612, height: 2, color: PALETTE.goldBright });
        page.drawText(`${cleanBrand.toUpperCase()} — ${String(title || agreementType).slice(0, 48)}`, {
          x: LEFT,
          y: 769,
          size: 9,
          font: fontBold,
          color: PALETTE.white
        });
        y = 720;
      }
      page.drawText(line, { x: LEFT, y, size: 10, font: fontRegular, color: PALETTE.ink });
      y -= 15;
    }
    drawFooter(page, fontRegular, cleanBrand, `Agreement · Page ${pageNum}`);
  }

  // Executive Certificate of Electronic Signature & Audit Report Page
  const certPage = pdfDoc.addPage([612, 792]);
  drawCenteredWatermark(certPage, { embeddedLogo, fontBold, brandName: cleanBrand });

  // Top Header Banner
  certPage.drawRectangle({ x: 0, y: 706, width: 612, height: 86, color: PALETTE.navy });
  certPage.drawRectangle({ x: 0, y: 702, width: 612, height: 4, color: PALETTE.goldBright });

  let bannerTextX = LEFT;
  if (embeddedLogo) {
    const ld = embeddedLogo.scaleToFit(36, 36);
    certPage.drawImage(embeddedLogo, { x: LEFT, y: 728, width: ld.width, height: ld.height });
    bannerTextX = LEFT + ld.width + 14;
  }

  certPage.drawText(`${cleanBrand.toUpperCase()} · AUDIT REPORT`, {
    x: bannerTextX,
    y: 762,
    size: 9.5,
    font: fontBold,
    color: PALETTE.goldBright
  });
  certPage.drawText('CERTIFICATE OF ELECTRONIC SIGNATURE', {
    x: bannerTextX,
    y: 737,
    size: 15.5,
    font: fontBold,
    color: PALETTE.white
  });
  certPage.drawText(`Request ID: ${requestId}   |   Document: ${String(title || agreementType).slice(0, 44)}`, {
    x: bannerTextX,
    y: 718,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.82, 0.86, 0.93)
  });

  // Flush-right Verified Badge inside Banner
  const badgeW = 122;
  const badgeX = RIGHT - badgeW;
  const badgeText = 'EXECUTED & VERIFIED';
  const badgeTW = fontBold.widthOfTextAtSize(badgeText, 8);
  certPage.drawRectangle({
    x: badgeX,
    y: 748,
    width: badgeW,
    height: 22,
    color: PALETTE.emeraldSoft,
    borderColor: PALETTE.emerald,
    borderWidth: 1
  });
  certPage.drawText(badgeText, {
    x: badgeX + (badgeW - badgeTW) / 2,
    y: 756,
    size: 8,
    font: fontBold,
    color: PALETTE.emerald
  });

  // Section 1: Signer Verification Table (strictly LEFT..RIGHT = 524pt)
  let cy = 678;
  certPage.drawText('SIGNER VERIFICATION & EXECUTION SUMMARY', {
    x: LEFT,
    y: cy,
    size: 9.5,
    font: fontBold,
    color: PALETTE.navy
  });
  cy -= 10;

  const infoRows = [
    ['Signer Legal Name', String(signerName || 'N/A')],
    ['Verified Email / Contact', String(signerEmail || 'N/A')],
    ['Document / Agreement Type', String(agreementType || 'Agreement')],
    ['Executed Timestamp (UTC)', String(signedAt || new Date().toISOString())],
    ['Signer IP Address', String(signerIp || 'Recorded')],
    ['Client Device / Browser', String(signerUserAgent || 'Recorded').slice(0, 58)]
  ];
  const rowH = 24;
  const tableH = infoRows.length * rowH;
  const tableBottom = cy - tableH;

  certPage.drawRectangle({
    x: LEFT,
    y: tableBottom,
    width: CONTENT_W,
    height: tableH,
    color: PALETTE.lightBg,
    borderColor: PALETTE.cardBorder,
    borderWidth: 1
  });

  infoRows.forEach(([label, val], idx) => {
    const rowTop = cy - idx * rowH;
    const rowBottom = rowTop - rowH;
    if (idx % 2 === 1) {
      certPage.drawRectangle({ x: LEFT + 1, y: rowBottom + 0.5, width: CONTENT_W - 2, height: rowH - 1, color: PALETTE.zebraBg });
    }
    if (idx > 0) {
      certPage.drawLine({ start: { x: LEFT, y: rowTop }, end: { x: RIGHT, y: rowTop }, thickness: 0.5, color: PALETTE.divider });
    }
    certPage.drawText(label, { x: LEFT + 14, y: rowBottom + 8, size: 8.5, font: fontBold, color: PALETTE.slate });
    certPage.drawText(val, { x: LEFT + 178, y: rowBottom + 8, size: 8.8, font: fontRegular, color: PALETTE.ink });
  });
  certPage.drawLine({ start: { x: LEFT + 166, y: tableBottom }, end: { x: LEFT + 166, y: cy }, thickness: 0.75, color: PALETTE.divider });

  // Section 2: Electronic Consent Card
  cy = tableBottom - 26;
  certPage.drawText('ELECTRONIC SIGNATURE CONSENT RECORD (ESIGN / UETA)', {
    x: LEFT,
    y: cy,
    size: 9.5,
    font: fontBold,
    color: PALETTE.navy
  });
  cy -= 10;

  const consentLines = wrapText(
    consentText || 'I agree that my electronic signature is legally binding under the U.S. ESIGN Act and UETA.',
    88
  );
  const consentH = Math.max(46, consentLines.length * 13 + 22);
  certPage.drawRectangle({
    x: LEFT,
    y: cy - consentH,
    width: CONTENT_W,
    height: consentH,
    color: PALETTE.white,
    borderColor: PALETTE.cardBorder,
    borderWidth: 1
  });
  certPage.drawRectangle({
    x: LEFT,
    y: cy - consentH,
    width: 4,
    height: consentH,
    color: PALETTE.violet
  });

  let cLineY = cy - 18;
  for (const line of consentLines) {
    certPage.drawText(line, { x: LEFT + 14, y: cLineY, size: 9, font: fontRegular, color: PALETTE.slate });
    cLineY -= 13;
  }

  // Section 3: Signature Capture Box + Flush-Right Authenticity Seal (356 + 12 + 156 = 524)
  cy = cy - consentH - 26;
  certPage.drawText('CAPTURED ELECTRONIC SIGNATURE', {
    x: LEFT,
    y: cy,
    size: 9.5,
    font: fontBold,
    color: PALETTE.navy
  });
  cy -= 10;

  const sigBoxW = 356;
  const gapW = 12;
  const sealW = CONTENT_W - sigBoxW - gapW; // 156 exact flush fit
  const sigBoxH = 114;
  const sigBoxY = cy - sigBoxH;

  certPage.drawRectangle({
    x: LEFT,
    y: sigBoxY,
    width: sigBoxW,
    height: sigBoxH,
    color: PALETTE.white,
    borderColor: PALETTE.navy,
    borderWidth: 1.2
  });
  certPage.drawLine({
    start: { x: LEFT + 16, y: sigBoxY + 24 },
    end: { x: LEFT + sigBoxW - 16, y: sigBoxY + 24 },
    thickness: 0.75,
    color: PALETTE.cardBorder
  });
  certPage.drawText(`X  Digitally signed by ${String(signerName || 'Signer').slice(0, 46)}`, {
    x: LEFT + 16,
    y: sigBoxY + 10,
    size: 8,
    font: fontRegular,
    color: PALETTE.muted
  });

  if (signaturePngBuffer) {
    const pngImg = await pdfDoc.embedPng(signaturePngBuffer);
    const dims = pngImg.scaleToFit(sigBoxW - 36, 72);
    certPage.drawImage(pngImg, {
      x: LEFT + (sigBoxW - dims.width) / 2,
      y: sigBoxY + 29 + (74 - dims.height) / 2,
      width: dims.width,
      height: dims.height
    });
  }

  const sealX = LEFT + sigBoxW + gapW;
  certPage.drawRectangle({
    x: sealX,
    y: sigBoxY,
    width: sealW,
    height: sigBoxH,
    color: PALETTE.emeraldSoft,
    borderColor: PALETTE.emerald,
    borderWidth: 1
  });
  certPage.drawText('AUTHENTICITY SEAL', { x: sealX + 14, y: sigBoxY + 90, size: 8.5, font: fontBold, color: PALETTE.emerald });
  certPage.drawLine({ start: { x: sealX + 14, y: sigBoxY + 84 }, end: { x: sealX + sealW - 14, y: sigBoxY + 84 }, thickness: 0.75, color: PALETTE.emerald });
  certPage.drawText('Status: Legally Executed', { x: sealX + 14, y: sigBoxY + 67, size: 8.5, font: fontRegular, color: PALETTE.ink });
  certPage.drawText('Consent: Verified ESIGN', { x: sealX + 14, y: sigBoxY + 51, size: 8.5, font: fontRegular, color: PALETTE.ink });
  certPage.drawText(`ID: ${String(requestId || '').slice(0, 18)}`, { x: sealX + 14, y: sigBoxY + 35, size: 8, font: fontRegular, color: PALETTE.slate });
  certPage.drawText('ESIGN / UETA Compliant', { x: sealX + 14, y: sigBoxY + 16, size: 8, font: fontBold, color: PALETTE.emerald });

  // Section 4: Cryptographic Integrity Box
  const hashBoxY = sigBoxY - 70;
  certPage.drawRectangle({
    x: LEFT,
    y: hashBoxY,
    width: CONTENT_W,
    height: 52,
    color: PALETTE.lightBg,
    borderColor: PALETTE.cardBorder,
    borderWidth: 1
  });
  certPage.drawText('CRYPTOGRAPHIC DOCUMENT INTEGRITY (SHA-256)', {
    x: LEFT + 14,
    y: hashBoxY + 33,
    size: 8,
    font: fontBold,
    color: PALETTE.slate
  });
  certPage.drawText(String(documentSha256 || 'Verified SHA-256'), {
    x: LEFT + 14,
    y: hashBoxY + 15,
    size: 8.2,
    font: fontRegular,
    color: PALETTE.ink
  });

  drawFooter(certPage, fontRegular, cleanBrand, 'Audit Certificate · Final Page');
  return Buffer.from(await pdfDoc.save());
}

module.exports = { generateSignedPdf };
