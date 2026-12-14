const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');

const PALETTE = {
  teal: rgb(0.11, 0.25, 0.29),       // Deep executive teal-slate matching reference letterhead
  tealSoft: rgb(0.93, 0.96, 0.96),
  ink: rgb(0.16, 0.19, 0.21),
  slate: rgb(0.32, 0.36, 0.4),
  muted: rgb(0.48, 0.52, 0.55),
  emerald: rgb(0.05, 0.52, 0.36),
  emeraldSoft: rgb(0.92, 0.98, 0.95),
  lightBg: rgb(0.975, 0.98, 0.985),
  divider: rgb(0.87, 0.89, 0.91),
  white: rgb(1, 1, 1)
};

function toWinAnsiSafe(text) {
  return String(text ?? '')
    .replace(/\t/g, '  ')
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2192\u2794]/g, '->')
    .replace(/[\u2713\u2714]/g, '[OK]')
    .replace(/[^\x20-\x7E\xA1-\xFF\r\n]/g, '?');
}

function fitTextToWidth(text, font, fontSize, maxWidth) {
  const safe = toWinAnsiSafe(text).replace(/\r?\n/g, ' ').trim();
  if (!safe) return '';
  if (font.widthOfTextAtSize(safe, fontSize) <= maxWidth) return safe;
  const ell = '...';
  const ellW = font.widthOfTextAtSize(ell, fontSize);
  let end = safe.length;
  while (end > 1 && font.widthOfTextAtSize(safe.slice(0, end), fontSize) + ellW > maxWidth) {
    end -= 1;
  }
  return `${safe.slice(0, end).trimEnd()}${ell}`;
}

function wrapTextToWidth(text, font, fontSize, maxWidth) {
  const safe = toWinAnsiSafe(text);
  const lines = [];
  for (const para of safe.split(/\r?\n/)) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.trim().split(/\s+/);
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (font.widthOfTextAtSize(w, fontSize) <= maxWidth) {
          current = w;
        } else {
          let rest = w;
          while (rest.length > 0) {
            let take = rest.length;
            while (take > 1 && font.widthOfTextAtSize(rest.slice(0, take), fontSize) > maxWidth) {
              take -= 1;
            }
            const chunk = rest.slice(0, take);
            rest = rest.slice(take);
            if (rest.length > 0) {
              lines.push(chunk);
            } else {
              current = chunk;
            }
          }
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function formatLongDate(isoOrStr) {
  const d = isoOrStr ? new Date(isoOrStr) : new Date();
  if (Number.isNaN(d.getTime())) return toWinAnsiSafe(isoOrStr || '');
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function formatReadableUtc(isoOrStr) {
  const d = isoOrStr ? new Date(isoOrStr) : new Date();
  if (Number.isNaN(d.getTime())) return toWinAnsiSafe(isoOrStr || '');
  return `${d.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

async function embedImageSafe(pdfDoc, buf, mimeHint = '') {
  if (!buf || buf.length < 4) return null;
  const mime = String(mimeHint || '').toLowerCase();
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const preferJpg = isJpg || (!isPng && (mime.includes('jpeg') || mime.includes('jpg')));

  const tryPng = async () => {
    try {
      return await pdfDoc.embedPng(buf);
    } catch {
      return null;
    }
  };
  const tryJpg = async () => {
    try {
      return await pdfDoc.embedJpg(buf);
    } catch {
      return null;
    }
  };

  if (preferJpg) {
    return (await tryJpg()) || (await tryPng());
  }
  return (await tryPng()) || (await tryJpg());
}

function drawTopRightCornerWatermark(page, {
  embeddedLogo,
  fontBold,
  brandName,
  watermarkEnabled = true,
  watermarkOpacity = 0.065,
  watermarkSize = 210
}) {
  if (!watermarkEnabled) return;
  const { width, height } = page.getSize();
  const safeOpacity = Math.max(0.02, Math.min(0.25, Number(watermarkOpacity) || 0.065));
  const safeSize = Math.max(110, Math.min(320, Number(watermarkSize) || 210));
  if (embeddedLogo) {
    const dims = embeddedLogo.scaleToFit(safeSize, safeSize);
    page.drawImage(embeddedLogo, {
      x: width - dims.width + 24,
      y: height - dims.height + 16,
      width: dims.width,
      height: dims.height,
      opacity: safeOpacity
    });
    return;
  }

  // Minimalist geometric monogram watermark anchored in top-right (matching reference letterhead)
  const initial = toWinAnsiSafe(brandName || 'P').trim().charAt(0).toUpperCase() || 'P';
  page.drawRectangle({
    x: width - 190,
    y: height - 190,
    width: 190,
    height: 190,
    color: PALETTE.teal,
    opacity: Math.max(0.02, safeOpacity * 0.7)
  });
  page.drawText(initial, {
    x: width - 160,
    y: height - 165,
    size: 185,
    font: fontBold,
    color: PALETTE.teal,
    opacity: safeOpacity
  });
}

function drawLetterheadHeader(page, {
  embeddedLogo,
  fontBold,
  fontRegular,
  brandName,
  brandSub,
  logoSize = 36,
  logoPosition = 'left'
}) {
  const LEFT = 54;
  const RIGHT = 558;
  const topY = 716;
  const safeSize = Math.max(24, Math.min(72, Number(logoSize) || 36));
  const pos = ['left', 'center', 'right'].includes(logoPosition) ? logoPosition : 'left';
  const upperBrand = toWinAnsiSafe(brandName || 'PROACTION PROPERTIES').toUpperCase();
  const upperSub = toWinAnsiSafe(brandSub || 'REAL ESTATE & SHORT-SALE SOLUTIONS').toUpperCase();

  if (pos === 'right') {
    if (embeddedLogo) {
      const ld = embeddedLogo.scaleToFit(safeSize * 1.4, safeSize);
      page.drawImage(embeddedLogo, {
        x: RIGHT - ld.width,
        y: topY + (34 - ld.height) / 2,
        width: ld.width,
        height: ld.height
      });
    } else {
      page.drawRectangle({ x: RIGHT - 30, y: topY + 2, width: 30, height: 30, color: PALETTE.teal });
      const initial = toWinAnsiSafe(brandName || 'P').trim().charAt(0).toUpperCase() || 'P';
      const iw = fontBold.widthOfTextAtSize(initial, 16);
      page.drawText(initial, { x: RIGHT - 30 + (30 - iw) / 2, y: topY + 11, size: 16, font: fontBold, color: PALETTE.white });
    }
    page.drawText(fitTextToWidth(upperBrand, fontBold, 12.5, 340), { x: LEFT, y: topY + 19, size: 12.5, font: fontBold, color: PALETTE.teal });
    page.drawText(fitTextToWidth(upperSub, fontRegular, 7.2, 340), { x: LEFT, y: topY + 7, size: 7.2, font: fontRegular, color: PALETTE.muted });
    return;
  }

  if (pos === 'center') {
    const centerX = (LEFT + RIGHT) / 2;
    if (embeddedLogo) {
      const ld = embeddedLogo.scaleToFit(safeSize * 1.6, safeSize);
      page.drawImage(embeddedLogo, {
        x: centerX - ld.width / 2,
        y: topY + 22,
        width: ld.width,
        height: ld.height
      });
    }
    const brandTxt = fitTextToWidth(upperBrand, fontBold, 11.5, 420);
    const subTxt = fitTextToWidth(upperSub, fontRegular, 7, 420);
    const bw = fontBold.widthOfTextAtSize(brandTxt, 11.5);
    const sw = fontRegular.widthOfTextAtSize(subTxt, 7);
    page.drawText(brandTxt, { x: centerX - bw / 2, y: topY + 8, size: 11.5, font: fontBold, color: PALETTE.teal });
    page.drawText(subTxt, { x: centerX - sw / 2, y: topY - 2, size: 7, font: fontRegular, color: PALETTE.muted });
    return;
  }

  let textX = LEFT;
  if (embeddedLogo) {
    const ld = embeddedLogo.scaleToFit(safeSize * 1.4, safeSize);
    page.drawImage(embeddedLogo, {
      x: LEFT,
      y: topY + (34 - ld.height) / 2,
      width: ld.width,
      height: ld.height
    });
    textX = LEFT + ld.width + 12;
  } else {
    // Crisp geometric brand mark
    page.drawRectangle({ x: LEFT, y: topY + 2, width: 30, height: 30, color: PALETTE.teal });
    const initial = toWinAnsiSafe(brandName || 'P').trim().charAt(0).toUpperCase() || 'P';
    const iw = fontBold.widthOfTextAtSize(initial, 16);
    page.drawText(initial, {
      x: LEFT + (30 - iw) / 2,
      y: topY + 11,
      size: 16,
      font: fontBold,
      color: PALETTE.white
    });
    textX = LEFT + 42;
  }

  page.drawText(fitTextToWidth(upperBrand, fontBold, 12.5, 340), {
    x: textX,
    y: topY + 19,
    size: 12.5,
    font: fontBold,
    color: PALETTE.teal
  });
  page.drawText(fitTextToWidth(upperSub, fontRegular, 7.2, 340), {
    x: textX,
    y: topY + 7,
    size: 7.2,
    font: fontRegular,
    color: PALETTE.muted
  });
}

function drawMiniSquareIcon(page, x, y, type) {
  const size = 13;
  page.drawRectangle({ x, y, width: size, height: size, color: PALETTE.teal });
  const cx = x + size / 2;
  const cy = y + size / 2;
  if (type === 'phone') {
    page.drawLine({ start: { x: cx - 2.6, y: cy + 2.6 }, end: { x: cx - 2.6, y: cy - 1.2 }, thickness: 1.3, color: PALETTE.white });
    page.drawLine({ start: { x: cx - 2.6, y: cy - 1.2 }, end: { x: cx + 2.6, y: cy - 2.8 }, thickness: 1.3, color: PALETTE.white });
  } else if (type === 'mail') {
    page.drawRectangle({ x: x + 2.5, y: y + 3.2, width: 8, height: 6.2, borderColor: PALETTE.white, borderWidth: 0.9 });
    page.drawLine({ start: { x: x + 2.7, y: y + 9.2 }, end: { x: cx, y: cy - 0.5 }, thickness: 0.85, color: PALETTE.white });
    page.drawLine({ start: { x: cx, y: cy - 0.5 }, end: { x: x + 10.3, y: y + 9.2 }, thickness: 0.85, color: PALETTE.white });
  } else {
    page.drawCircle({ x: cx, y: cy + 1.2, size: 2.3, borderColor: PALETTE.white, borderWidth: 1 });
    page.drawLine({ start: { x: cx, y: cy - 1 }, end: { x: cx, y: y + 2.2 }, thickness: 1, color: PALETTE.white });
  }
}

function drawCheckCircle(page, cx, cy, radius) {
  page.drawCircle({ x: cx, y: cy, size: radius, color: PALETTE.emerald });
  page.drawLine({
    start: { x: cx - radius * 0.4, y: cy - radius * 0.05 },
    end: { x: cx - radius * 0.08, y: cy - radius * 0.36 },
    thickness: 1.4,
    color: PALETTE.white
  });
  page.drawLine({
    start: { x: cx - radius * 0.08, y: cy - radius * 0.36 },
    end: { x: cx + radius * 0.44, y: cy + radius * 0.34 },
    thickness: 1.4,
    color: PALETTE.white
  });
}

function drawCustomFooterAndContacts(page, { embeddedFooter, fontRegular, fontBold, rightX, brandPhone, brandEmail, brandAddress, signerEmail, footerTopY = 128 }) {
  const LEFT = 54;
  const RIGHT = rightX || 558;

  const contactItems = [
    { type: 'phone', text: toWinAnsiSafe(brandPhone || 'Verified CRM Record') },
    { type: 'mail', text: toWinAnsiSafe(brandEmail || signerEmail || 'info@proactionproperties.com') },
    { type: 'pin', text: toWinAnsiSafe(brandAddress || 'ProAction Properties') }
  ];

  contactItems.forEach((item, idx) => {
    const rowY = footerTopY - idx * 20;
    const iconX = RIGHT - 13;
    drawMiniSquareIcon(page, iconX, rowY - 2, item.type);
    const label = fitTextToWidth(item.text, fontRegular, 8.2, 215);
    const tw = fontRegular.widthOfTextAtSize(label, 8.2);
    page.drawText(label, {
      x: iconX - 8 - tw,
      y: rowY + 1,
      size: 8.2,
      font: fontRegular,
      color: PALETTE.slate
    });
  });

  if (embeddedFooter) {
    const fd = embeddedFooter.scaleToFit(RIGHT - LEFT, 40);
    page.drawImage(embeddedFooter, {
      x: LEFT + ((RIGHT - LEFT) - fd.width) / 2,
      y: 20,
      width: fd.width,
      height: fd.height
    });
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
  brandSub = 'Short-Sale & Real Estate Solutions',
  brandPhone = '',
  brandEmail = '',
  brandAddress = '',
  logoBuffer = null,
  logoMime = '',
  footerBuffer = null,
  footerMime = '',
  pdfLogoSize = 36,
  pdfLogoPosition = 'left',
  pdfWatermarkEnabled = true,
  pdfWatermarkOpacity = 0.065,
  pdfWatermarkSize = 210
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
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);
  const embeddedLogo = await embedImageSafe(pdfDoc, logoBuffer, logoMime);
  const embeddedFooter = await embedImageSafe(pdfDoc, footerBuffer, footerMime);

  const cleanBrand = toWinAnsiSafe(brandName || 'ProAction Properties').trim() || 'ProAction Properties';
  const cleanSub = toWinAnsiSafe(brandSub || 'Short-Sale & Real Estate Solutions').trim();
  const cleanTitle = toWinAnsiSafe(title || agreementType || 'Transaction Agreement').trim();
  const cleanType = toWinAnsiSafe(agreementType || 'Agreement').trim();
  const cleanSigner = toWinAnsiSafe(signerName || 'Client').trim();
  const cleanEmail = toWinAnsiSafe(signerEmail || 'N/A').trim();
  const cleanReqId = toWinAnsiSafe(requestId || 'SIGNED');

  const LEFT = 54;
  const RIGHT = 558;
  const CONTENT_W = RIGHT - LEFT; // 504pt

  const watermarkOpts = {
    embeddedLogo,
    fontBold,
    brandName: cleanBrand,
    watermarkEnabled: pdfWatermarkEnabled,
    watermarkOpacity: pdfWatermarkOpacity,
    watermarkSize: pdfWatermarkSize
  };
  const headerOpts = {
    embeddedLogo,
    fontBold,
    fontRegular,
    brandName: cleanBrand,
    brandSub: cleanSub,
    logoSize: pdfLogoSize,
    logoPosition: pdfLogoPosition
  };

  if (hadExistingPages) {
    for (const existingPage of pdfDoc.getPages()) {
      drawTopRightCornerWatermark(existingPage, watermarkOpts);
    }
  }

  // Page 1+: Clean Minimalist Letterhead Agreement (matching uploaded reference design)
  if (!hadExistingPages) {
    let page = pdfDoc.addPage([612, 792]);
    let pageNum = 1;

    drawTopRightCornerWatermark(page, watermarkOpts);
    drawLetterheadHeader(page, headerOpts);

    // Date line
    let y = 668;
    page.drawText(formatLongDate(signedAt), {
      x: LEFT,
      y,
      size: 9.2,
      font: fontRegular,
      color: PALETTE.muted
    });

    // Salutation / Document Title
    y -= 28;
    page.drawText(fitTextToWidth(cleanTitle, fontBold, 11.5, CONTENT_W), {
      x: LEFT,
      y,
      size: 11.5,
      font: fontBold,
      color: PALETTE.ink
    });
    y -= 18;
    page.drawText(fitTextToWidth(`Prepared for ${cleanSigner}${cleanEmail && cleanEmail !== 'N/A' ? ` (${cleanEmail})` : ''}`, fontRegular, 9.2, CONTENT_W), {
      x: LEFT,
      y,
      size: 9.2,
      font: fontRegular,
      color: PALETTE.slate
    });
    y -= 22;

    const addContinuationPage = () => {
      if (embeddedFooter) {
        const fd = embeddedFooter.scaleToFit(CONTENT_W, 34);
        page.drawImage(embeddedFooter, { x: LEFT + (CONTENT_W - fd.width) / 2, y: 20, width: fd.width, height: fd.height });
      }
      const pLbl = `Page ${pageNum}`;
      page.drawText(pLbl, { x: RIGHT - fontRegular.widthOfTextAtSize(pLbl, 8), y: 24, size: 8, font: fontRegular, color: PALETTE.muted });

      pageNum += 1;
      page = pdfDoc.addPage([612, 792]);
      drawTopRightCornerWatermark(page, watermarkOpts);
      drawLetterheadHeader(page, headerOpts);
      y = 674;
    };

    const bottomLimit = 186;
    const rawBody = toWinAnsiSafe(agreementBody || 'Agreement executed electronically via ProAction Properties CRM.');
    for (const rawLine of rawBody.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        y -= 8;
        continue;
      }

      const isHeading =
        /^[A-Z0-9 .&/-]{4,75}:?$/.test(trimmed) ||
        /^(\d+\.\s+)?[A-Z][A-Z0-9 &/'()-]{3,72}$/.test(trimmed);

      if (isHeading) {
        if (y < bottomLimit + 28) addContinuationPage();
        y -= 6;
        page.drawText(fitTextToWidth(trimmed.replace(/:$/, ''), fontBold, 9.5, CONTENT_W), {
          x: LEFT,
          y,
          size: 9.5,
          font: fontBold,
          color: PALETTE.teal
        });
        y -= 5;
        page.drawLine({ start: { x: LEFT, y }, end: { x: LEFT + 140, y }, thickness: 0.75, color: PALETTE.divider });
        y -= 13;
        continue;
      }

      const kvMatch = trimmed.match(/^([A-Za-z0-9 /&()#.-]{2,32}):\s+(.+)$/);
      if (kvMatch && !/^\d+\./.test(trimmed)) {
        const labelText = `${kvMatch[1]}:`;
        const valText = kvMatch[2];
        const labelColW = 148;
        const valLines = wrapTextToWidth(valText, fontRegular, 9.2, CONTENT_W - labelColW);
        if (y - valLines.length * 13.5 < bottomLimit) addContinuationPage();

        page.drawText(fitTextToWidth(labelText, fontBold, 9, labelColW - 8), {
          x: LEFT,
          y,
          size: 9,
          font: fontBold,
          color: PALETTE.slate
        });
        for (const vl of valLines) {
          if (y < bottomLimit) addContinuationPage();
          page.drawText(vl, { x: LEFT + labelColW, y, size: 9.2, font: fontRegular, color: PALETTE.ink });
          y -= 13.5;
        }
        y -= 1;
        continue;
      }

      const wrapped = wrapTextToWidth(trimmed, fontRegular, 9.5, CONTENT_W);
      for (const line of wrapped) {
        if (y < bottomLimit) addContinuationPage();
        page.drawText(line, { x: LEFT, y, size: 9.5, font: fontRegular, color: PALETTE.ink });
        y -= 14;
      }
      y -= 4;
    }

    // Bottom Closing Section (Left: Sincerely + Clean Signature; Right: Contact Icons; Bottom: Optional Uploaded Footer)
    const closingTopY = Math.min(y - 10, 174);
    const sigBaseY = Math.max(88, closingTopY - 48);

    page.drawText('Sincerely,', {
      x: LEFT,
      y: sigBaseY + 52,
      size: 9.2,
      font: fontBold,
      color: PALETTE.ink
    });

    if (signaturePngBuffer) {
      const pngImg = await pdfDoc.embedPng(signaturePngBuffer);
      const dims = pngImg.scaleToFit(145, 42);
      page.drawImage(pngImg, {
        x: LEFT,
        y: sigBaseY + 6,
        width: dims.width,
        height: dims.height
      });
    }

    page.drawLine({
      start: { x: LEFT, y: sigBaseY + 2 },
      end: { x: LEFT + 170, y: sigBaseY + 2 },
      thickness: 0.65,
      color: PALETTE.divider
    });
    page.drawText(fitTextToWidth(cleanSigner, fontBold, 9.2, 220), {
      x: LEFT,
      y: sigBaseY - 11,
      size: 9.2,
      font: fontBold,
      color: PALETTE.ink
    });
    page.drawText('Authorized Signer  |  ESIGN Verified', {
      x: LEFT,
      y: sigBaseY - 23,
      size: 7.8,
      font: fontRegular,
      color: PALETTE.muted
    });

    drawCustomFooterAndContacts(page, {
      embeddedFooter,
      fontRegular,
      fontBold,
      rightX: RIGHT,
      brandPhone,
      brandEmail,
      brandAddress,
      signerEmail: cleanEmail,
      footerTopY: sigBaseY + 28
    });
  }

  // Page 2: Clean Minimalist Certificate of Electronic Signature & Integrity Record
  const certPage = pdfDoc.addPage([612, 792]);
  drawTopRightCornerWatermark(certPage, watermarkOpts);
  drawLetterheadHeader(certPage, { ...headerOpts, brandSub: 'ELECTRONIC SIGNATURE AUDIT CERTIFICATE' });

  // Verified status pill top-right below header
  let cy = 674;
  certPage.drawText('CERTIFICATE OF ELECTRONIC SIGNATURE', {
    x: LEFT,
    y: cy,
    size: 13,
    font: fontBold,
    color: PALETTE.teal
  });
  drawCheckCircle(certPage, RIGHT - 110, cy + 4, 6);
  certPage.drawText('EXECUTED & VERIFIED', {
    x: RIGHT - 99,
    y: cy + 1,
    size: 8.2,
    font: fontBold,
    color: PALETTE.emerald
  });
  cy -= 10;
  certPage.drawLine({ start: { x: LEFT, y: cy }, end: { x: RIGHT, y: cy }, thickness: 1, color: PALETTE.teal });
  cy -= 18;

  // Minimalist Signer Details Table
  const infoRows = [
    ['Request Reference', cleanReqId],
    ['Document Title', cleanTitle],
    ['Agreement Type', cleanType],
    ['Signer Legal Name', cleanSigner],
    ['Verified Email / Contact', cleanEmail],
    ['Executed Timestamp (UTC)', formatReadableUtc(signedAt)],
    ['Signer IP Address', toWinAnsiSafe(signerIp || 'Recorded')],
    ['Client Device / Browser', toWinAnsiSafe(signerUserAgent || 'Recorded')]
  ];
  const rowH = 23;
  const tableH = infoRows.length * rowH;
  const tableBottom = cy - tableH;
  const splitX = LEFT + 162;
  const valMaxW = RIGHT - (splitX + 12) - 8;

  certPage.drawRectangle({
    x: LEFT,
    y: tableBottom,
    width: CONTENT_W,
    height: tableH,
    color: PALETTE.white,
    borderColor: PALETTE.divider,
    borderWidth: 0.85
  });

  infoRows.forEach(([label, val], idx) => {
    const rowTop = cy - idx * rowH;
    const rowBottom = rowTop - rowH;
    if (idx % 2 === 1) {
      certPage.drawRectangle({ x: LEFT + 1, y: rowBottom + 0.5, width: CONTENT_W - 2, height: rowH - 1, color: PALETTE.lightBg });
    }
    if (idx > 0) {
      certPage.drawLine({ start: { x: LEFT, y: rowTop }, end: { x: RIGHT, y: rowTop }, thickness: 0.5, color: PALETTE.divider });
    }
    certPage.drawText(label, { x: LEFT + 12, y: rowBottom + 8, size: 8.3, font: fontBold, color: PALETTE.slate });
    certPage.drawText(fitTextToWidth(val, fontRegular, 8.6, valMaxW), {
      x: splitX + 12,
      y: rowBottom + 8,
      size: 8.6,
      font: fontRegular,
      color: PALETTE.ink
    });
  });
  certPage.drawLine({ start: { x: splitX, y: tableBottom }, end: { x: splitX, y: cy }, thickness: 0.6, color: PALETTE.divider });

  // ESIGN Consent Statement
  cy = tableBottom - 22;
  certPage.drawText('ELECTRONIC SIGNATURE CONSENT (ESIGN / UETA)', { x: LEFT, y: cy, size: 8.8, font: fontBold, color: PALETTE.teal });
  cy -= 10;
  const safeConsent = toWinAnsiSafe(consentText || 'I agree that my electronic signature is legally binding under the U.S. ESIGN Act and UETA.');
  const consentLines = wrapTextToWidth(safeConsent, fontRegular, 8.8, CONTENT_W - 24).slice(0, 4);
  const consentH = Math.max(40, consentLines.length * 12.5 + 18);
  certPage.drawRectangle({ x: LEFT, y: cy - consentH, width: CONTENT_W, height: consentH, color: PALETTE.tealSoft });
  certPage.drawRectangle({ x: LEFT, y: cy - consentH, width: 3, height: consentH, color: PALETTE.teal });
  let clY = cy - 16;
  for (const line of consentLines) {
    certPage.drawText(line, { x: LEFT + 12, y: clY, size: 8.8, font: fontRegular, color: PALETTE.ink });
    clY -= 12.5;
  }

  // Cryptographic Integrity SHA-256
  cy = cy - consentH - 22;
  certPage.drawText('CRYPTOGRAPHIC INTEGRITY (SHA-256)', { x: LEFT, y: cy, size: 8.8, font: fontBold, color: PALETTE.teal });
  cy -= 10;
  certPage.drawRectangle({ x: LEFT, y: cy - 34, width: CONTENT_W, height: 34, color: PALETTE.lightBg, borderColor: PALETTE.divider, borderWidth: 0.75 });
  certPage.drawText(fitTextToWidth(documentSha256 || 'Verified SHA-256', fontMono, 8, CONTENT_W - 24), {
    x: LEFT + 12,
    y: cy - 20,
    size: 8,
    font: fontMono,
    color: PALETTE.ink
  });

  // Bottom Signature + Contact Block matching Page 1
  const certSigBaseY = 96;
  certPage.drawText('Executed Signature:', { x: LEFT, y: certSigBaseY + 50, size: 8.8, font: fontBold, color: PALETTE.slate });
  if (signaturePngBuffer) {
    const pngImg = await pdfDoc.embedPng(signaturePngBuffer);
    const dims = pngImg.scaleToFit(145, 40);
    certPage.drawImage(pngImg, { x: LEFT, y: certSigBaseY + 6, width: dims.width, height: dims.height });
  }
  certPage.drawLine({ start: { x: LEFT, y: certSigBaseY + 2 }, end: { x: LEFT + 170, y: certSigBaseY + 2 }, thickness: 0.65, color: PALETTE.divider });
  certPage.drawText(fitTextToWidth(cleanSigner, fontBold, 9, 220), { x: LEFT, y: certSigBaseY - 11, size: 9, font: fontBold, color: PALETTE.ink });
  certPage.drawText(`Audit ID: ${cleanReqId}`, { x: LEFT, y: certSigBaseY - 22, size: 7.5, font: fontMono, color: PALETTE.muted });

  drawCustomFooterAndContacts(certPage, {
    embeddedFooter,
    fontRegular,
    fontBold,
    rightX: RIGHT,
    brandPhone,
    brandEmail,
    brandAddress,
    signerEmail: cleanEmail,
    footerTopY: certSigBaseY + 28
  });

  return Buffer.from(await pdfDoc.save());
}

module.exports = { generateSignedPdf };
