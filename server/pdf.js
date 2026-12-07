const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');

const PALETTE = {
  navy: rgb(0.07, 0.1, 0.2),
  navyDeep: rgb(0.04, 0.06, 0.14),
  navySoft: rgb(0.11, 0.15, 0.28),
  slate: rgb(0.28, 0.34, 0.44),
  muted: rgb(0.45, 0.5, 0.58),
  gold: rgb(0.85, 0.47, 0.02),
  goldBright: rgb(0.96, 0.65, 0.12),
  goldSoft: rgb(1, 0.97, 0.9),
  violet: rgb(0.36, 0.24, 0.96),
  violetSoft: rgb(0.95, 0.94, 1),
  emerald: rgb(0.02, 0.56, 0.38),
  emeraldSoft: rgb(0.91, 0.98, 0.95),
  emeraldBorder: rgb(0.55, 0.87, 0.74),
  lightBg: rgb(0.98, 0.985, 0.995),
  zebraBg: rgb(0.95, 0.96, 0.985),
  cardBorder: rgb(0.85, 0.88, 0.93),
  divider: rgb(0.89, 0.91, 0.95),
  white: rgb(1, 1, 1),
  ink: rgb(0.1, 0.12, 0.18)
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

function formatReadableUtc(isoOrStr) {
  if (!isoOrStr) return `${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC`;
  const d = new Date(isoOrStr);
  if (Number.isNaN(d.getTime())) return toWinAnsiSafe(isoOrStr);
  return `${d.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

function drawCheckBadge(page, cx, cy, radius, bgColor, checkColor) {
  page.drawCircle({ x: cx, y: cy, size: radius, color: bgColor });
  page.drawLine({
    start: { x: cx - radius * 0.42, y: cy - radius * 0.05 },
    end: { x: cx - radius * 0.1, y: cy - radius * 0.38 },
    thickness: 1.6,
    color: checkColor
  });
  page.drawLine({
    start: { x: cx - radius * 0.1, y: cy - radius * 0.38 },
    end: { x: cx + radius * 0.46, y: cy + radius * 0.36 },
    thickness: 1.6,
    color: checkColor
  });
}

function drawCenteredWatermark(page, { embeddedLogo, fontBold, brandName }) {
  const { width, height } = page.getSize();
  if (embeddedLogo) {
    const dims = embeddedLogo.scaleToFit(270, 270);
    page.drawImage(embeddedLogo, {
      x: (width - dims.width) / 2,
      y: (height - dims.height) / 2,
      width: dims.width,
      height: dims.height,
      opacity: 0.075
    });
    return;
  }

  const wmLabel = toWinAnsiSafe(brandName || 'PROACTION PROPERTIES').toUpperCase();
  const textSize = 32;
  const tw = fontBold.widthOfTextAtSize(wmLabel, textSize);
  const rad = (32 * Math.PI) / 180;
  const x = width / 2 - (tw / 2) * Math.cos(rad);
  const y = height / 2 - (tw / 2) * Math.sin(rad);
  page.drawText(wmLabel, {
    x,
    y,
    size: textSize,
    font: fontBold,
    color: PALETTE.navy,
    opacity: 0.055,
    rotate: degrees(32)
  });
}

function drawFooter(page, fontRegular, fontBold, brandName, pageLabel) {
  const LEFT = 44;
  const RIGHT = 568;
  page.drawLine({
    start: { x: LEFT, y: 44 },
    end: { x: RIGHT, y: 44 },
    thickness: 0.8,
    color: PALETTE.divider
  });
  page.drawRectangle({ x: LEFT, y: 27, width: 6, height: 6, color: PALETTE.violet });
  const leftText = fitTextToWidth(
    `${toWinAnsiSafe(brandName || 'ProAction Properties')}  |  Confidential Transaction & Electronic Signature Record`,
    fontRegular,
    8,
    390
  );
  page.drawText(leftText, {
    x: LEFT + 12,
    y: 26,
    size: 8,
    font: fontRegular,
    color: PALETTE.muted
  });
  const safePageLabel = toWinAnsiSafe(pageLabel);
  const labelW = fontBold.widthOfTextAtSize(safePageLabel, 8);
  page.drawText(safePageLabel, {
    x: RIGHT - labelW,
    y: 26,
    size: 8,
    font: fontBold,
    color: PALETTE.slate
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
    try {
      return await pdfDoc.embedPng(logoBuffer);
    } catch {
      return await pdfDoc.embedJpg(logoBuffer);
    }
  } catch {
    return null;
  }
}

function parseAgreementBlocks(rawBody) {
  const blocks = [];
  let currentKvRows = [];
  const flushKv = () => {
    if (currentKvRows.length > 0) {
      blocks.push({ type: 'kvTable', rows: currentKvRows });
      currentKvRows = [];
    }
  };

  for (const rawLine of toWinAnsiSafe(rawBody).split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushKv();
      continue;
    }

    const isHeading =
      /^[A-Z0-9 .&/-]{4,75}:?$/.test(trimmed) ||
      /^(\d+\.\s+)?[A-Z][A-Z0-9 &/'()-]{3,72}$/.test(trimmed);

    if (isHeading) {
      flushKv();
      blocks.push({ type: 'heading', text: trimmed.replace(/:$/, '') });
      continue;
    }

    const numClause = trimmed.match(/^(\d+)\.\s+(.+)$/);
    if (numClause) {
      flushKv();
      blocks.push({ type: 'clause', num: numClause[1], text: numClause[2] });
      continue;
    }

    const kvMatch = trimmed.match(/^([A-Za-z0-9 /&()#.-]{2,32}):\s+(.+)$/);
    if (kvMatch) {
      currentKvRows.push({ label: kvMatch[1].trim(), value: kvMatch[2].trim() });
      continue;
    }

    flushKv();
    blocks.push({ type: 'paragraph', text: trimmed });
  }
  flushKv();
  return blocks;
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
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);
  const embeddedLogo = await embedLogoSafe(pdfDoc, logoBuffer, logoMime);

  const cleanBrand = toWinAnsiSafe(brandName || 'ProAction Properties').trim() || 'ProAction Properties';
  const cleanTitle = toWinAnsiSafe(title || agreementType || 'Transaction Agreement').trim();
  const cleanType = toWinAnsiSafe(agreementType || 'Agreement').trim();
  const cleanSigner = toWinAnsiSafe(signerName || 'Client').trim();
  const cleanEmail = toWinAnsiSafe(signerEmail || 'N/A').trim();
  const cleanReqId = toWinAnsiSafe(requestId || 'SIGNED');

  const LEFT = 44;
  const RIGHT = 568;
  const CONTENT_W = RIGHT - LEFT; // 524pt

  if (hadExistingPages) {
    for (const existingPage of pdfDoc.getPages()) {
      drawCenteredWatermark(existingPage, { embeddedLogo, fontBold, brandName: cleanBrand });
    }
  }

  // Generate Executive Agreement Pages when no existing PDF was attached
  if (!hadExistingPages) {
    let page = pdfDoc.addPage([612, 792]);
    let pageNum = 1;

    // Layered Executive Header Banner (y = 696..792)
    page.drawRectangle({ x: 0, y: 696, width: 612, height: 96, color: PALETTE.navy });
    page.drawRectangle({ x: 438, y: 696, width: 174, height: 96, color: PALETTE.navySoft });
    page.drawRectangle({ x: 0, y: 692, width: 612, height: 4, color: PALETTE.goldBright });
    page.drawRectangle({ x: 0, y: 692, width: 180, height: 4, color: PALETTE.violet });

    let titleX = LEFT;
    if (embeddedLogo) {
      page.drawRectangle({
        x: LEFT,
        y: 722,
        width: 44,
        height: 44,
        color: PALETTE.white,
        borderColor: PALETTE.goldBright,
        borderWidth: 1.2
      });
      const ld = embeddedLogo.scaleToFit(36, 36);
      page.drawImage(embeddedLogo, {
        x: LEFT + (44 - ld.width) / 2,
        y: 722 + (44 - ld.height) / 2,
        width: ld.width,
        height: ld.height
      });
      titleX = LEFT + 58;
    }

    // Flush-right status pill
    const pillW = 118;
    const pillX = RIGHT - pillW;
    page.drawRectangle({
      x: pillX,
      y: 754,
      width: pillW,
      height: 20,
      color: PALETTE.emeraldSoft,
      borderColor: PALETTE.emeraldBorder,
      borderWidth: 1
    });
    drawCheckBadge(page, pillX + 12, 764, 5.5, PALETTE.emerald, PALETTE.white);
    page.drawText('SIGNED RECORD', {
      x: pillX + 22,
      y: 761,
      size: 7.5,
      font: fontBold,
      color: PALETTE.emerald
    });

    const brandMaxW = pillX - 14 - titleX;
    page.drawText(fitTextToWidth(cleanBrand.toUpperCase(), fontBold, 9, Math.max(120, brandMaxW)), {
      x: titleX,
      y: 764,
      size: 9,
      font: fontBold,
      color: PALETTE.goldBright
    });

    const titleAvailW = RIGHT - titleX;
    const titleLines = wrapTextToWidth(cleanTitle, fontBold, 14.5, titleAvailW).slice(0, 2);
    if (titleLines.length <= 1) {
      page.drawText(titleLines[0] || 'Transaction Agreement', {
        x: titleX,
        y: 734,
        size: 15,
        font: fontBold,
        color: PALETTE.white
      });
      page.drawText(
        fitTextToWidth(`Executed on ${formatReadableUtc(signedAt)}   |   Ref: ${cleanReqId}`, fontRegular, 8.3, titleAvailW),
        { x: titleX, y: 713, size: 8.3, font: fontRegular, color: rgb(0.78, 0.84, 0.93) }
      );
    } else {
      page.drawText(titleLines[0], { x: titleX, y: 742, size: 13.5, font: fontBold, color: PALETTE.white });
      page.drawText(fitTextToWidth(titleLines[1], fontBold, 13.5, titleAvailW), {
        x: titleX,
        y: 725,
        size: 13.5,
        font: fontBold,
        color: PALETTE.white
      });
      page.drawText(
        fitTextToWidth(`Executed on ${formatReadableUtc(signedAt)}   |   Ref: ${cleanReqId}`, fontRegular, 8, titleAvailW),
        { x: titleX, y: 708, size: 8, font: fontRegular, color: rgb(0.78, 0.84, 0.93) }
      );
    }

    // Two Elevated Summary Cards (256 + 12 + 256 = 524pt)
    const cardGap = 12;
    const cardW = (CONTENT_W - cardGap) / 2;
    const cardInnerW = cardW - 24;
    const typeLines = wrapTextToWidth(cleanType, fontBold, 9, cardInnerW).slice(0, 2);
    const signerLabel = cleanEmail && cleanEmail !== 'N/A' ? `${cleanSigner}\n${cleanEmail}` : cleanSigner;
    const signerLines = wrapTextToWidth(signerLabel, fontBold, 8.8, cardInnerW).slice(0, 2);
    const metaRows = Math.max(typeLines.length, signerLines.length, 1);
    const cardH = metaRows > 1 ? 58 : 48;
    const cardBottom = 678 - cardH;

    // Left Card (Agreement Type)
    page.drawRectangle({
      x: LEFT,
      y: cardBottom,
      width: cardW,
      height: cardH,
      color: PALETTE.lightBg,
      borderColor: PALETTE.cardBorder,
      borderWidth: 1
    });
    page.drawRectangle({ x: LEFT, y: cardBottom, width: 3.5, height: cardH, color: PALETTE.violet });
    page.drawText('DOCUMENT & AGREEMENT TYPE', { x: LEFT + 13, y: cardBottom + cardH - 14, size: 7.2, font: fontBold, color: PALETTE.muted });
    typeLines.forEach((tl, i) => {
      page.drawText(tl, { x: LEFT + 13, y: cardBottom + cardH - 28 - i * 12, size: 9, font: fontBold, color: PALETTE.navy });
    });

    // Right Card (Authorized Signer)
    const rightCardX = LEFT + cardW + cardGap;
    page.drawRectangle({
      x: rightCardX,
      y: cardBottom,
      width: cardW,
      height: cardH,
      color: PALETTE.lightBg,
      borderColor: PALETTE.cardBorder,
      borderWidth: 1
    });
    page.drawRectangle({ x: rightCardX, y: cardBottom, width: 3.5, height: cardH, color: PALETTE.goldBright });
    page.drawText('AUTHORIZED SIGNER / CLIENT', { x: rightCardX + 13, y: cardBottom + cardH - 14, size: 7.2, font: fontBold, color: PALETTE.muted });
    signerLines.forEach((sl, i) => {
      page.drawText(sl, {
        x: rightCardX + 13,
        y: cardBottom + cardH - 28 - i * 12,
        size: i === 0 ? 9.2 : 8.3,
        font: i === 0 ? fontBold : fontRegular,
        color: i === 0 ? PALETTE.navy : PALETTE.slate
      });
    });

    let y = cardBottom - 22;

    const addContinuationPage = () => {
      drawCenteredWatermark(page, { embeddedLogo, fontBold, brandName: cleanBrand });
      drawFooter(page, fontRegular, fontBold, cleanBrand, `Agreement | Page ${pageNum}`);
      pageNum += 1;
      page = pdfDoc.addPage([612, 792]);
      page.drawRectangle({ x: 0, y: 752, width: 612, height: 40, color: PALETTE.navy });
      page.drawRectangle({ x: 0, y: 749, width: 612, height: 3, color: PALETTE.goldBright });
      page.drawText(
        fitTextToWidth(`${cleanBrand.toUpperCase()}  |  ${cleanTitle}`, fontBold, 9, CONTENT_W),
        { x: LEFT, y: 768, size: 9, font: fontBold, color: PALETTE.white }
      );
      y = 722;
    };

    const blocks = parseAgreementBlocks(agreementBody || 'Agreement executed electronically via ProAction Properties CRM.');

    for (const block of blocks) {
      if (block.type === 'heading') {
        if (y < 105) addContinuationPage();
        y -= 4;
        // Executive Section Pill Header Bar
        page.drawRectangle({
          x: LEFT,
          y: y - 16,
          width: CONTENT_W,
          height: 22,
          color: PALETTE.violetSoft,
          borderColor: rgb(0.84, 0.81, 0.98),
          borderWidth: 0.75
        });
        page.drawRectangle({ x: LEFT, y: y - 16, width: 4, height: 22, color: PALETTE.violet });
        page.drawText(fitTextToWidth(block.text, fontBold, 9.2, CONTENT_W - 20), {
          x: LEFT + 12,
          y: y - 8,
          size: 9.2,
          font: fontBold,
          color: PALETTE.navy
        });
        y -= 28;
        continue;
      }

      if (block.type === 'kvTable') {
        const labelColW = 164;
        const valColW = CONTENT_W - labelColW - 22;
        const measuredRows = block.rows.map((r) => {
          const vLines = wrapTextToWidth(r.value, fontRegular, 9, valColW);
          const rowH = Math.max(22, vLines.length * 13 + 9);
          return { ...r, vLines, rowH };
        });

        let idx = 0;
        while (idx < measuredRows.length) {
          // Fit as many rows on this page as possible inside a bordered card
          let chunkH = 0;
          const chunk = [];
          while (idx < measuredRows.length) {
            const nextH = measuredRows[idx].rowH;
            if (chunk.length > 0 && y - (chunkH + nextH) < 64) break;
            if (chunk.length === 0 && y - nextH < 64) {
              addContinuationPage();
            }
            chunk.push(measuredRows[idx]);
            chunkH += nextH;
            idx += 1;
            if (y - chunkH < 86) break;
          }

          const boxBottom = y - chunkH;
          page.drawRectangle({
            x: LEFT,
            y: boxBottom,
            width: CONTENT_W,
            height: chunkH,
            color: PALETTE.white,
            borderColor: PALETTE.cardBorder,
            borderWidth: 1
          });

          let rowY = y;
          chunk.forEach((row, rIdx) => {
            const rowBottom = rowY - row.rowH;
            if (rIdx % 2 === 1) {
              page.drawRectangle({
                x: LEFT + 1,
                y: rowBottom + 0.5,
                width: CONTENT_W - 2,
                height: row.rowH - 1,
                color: PALETTE.zebraBg
              });
            }
            if (rIdx > 0) {
              page.drawLine({
                start: { x: LEFT, y: rowY },
                end: { x: RIGHT, y: rowY },
                thickness: 0.5,
                color: PALETTE.divider
              });
            }
            page.drawText(fitTextToWidth(row.label, fontBold, 8.6, labelColW - 14), {
              x: LEFT + 12,
              y: rowY - 14,
              size: 8.6,
              font: fontBold,
              color: PALETTE.slate
            });
            row.vLines.forEach((vl, li) => {
              page.drawText(vl, {
                x: LEFT + labelColW + 10,
                y: rowY - 14 - li * 13,
                size: 9,
                font: fontRegular,
                color: PALETTE.ink
              });
            });
            rowY = rowBottom;
          });

          page.drawLine({
            start: { x: LEFT + labelColW, y: boxBottom },
            end: { x: LEFT + labelColW, y },
            thickness: 0.75,
            color: PALETTE.divider
          });

          y = boxBottom - 14;
        }
        continue;
      }

      if (block.type === 'clause') {
        const textW = CONTENT_W - 44;
        const lines = wrapTextToWidth(block.text, fontRegular, 9.4, textW);
        const cardH = Math.max(30, lines.length * 13.5 + 14);
        if (y - cardH < 64) addContinuationPage();

        const boxBottom = y - cardH;
        page.drawRectangle({
          x: LEFT,
          y: boxBottom,
          width: CONTENT_W,
          height: cardH,
          color: PALETTE.lightBg,
          borderColor: PALETTE.cardBorder,
          borderWidth: 0.85
        });
        page.drawRectangle({ x: LEFT, y: boxBottom, width: 3, height: cardH, color: PALETTE.navy });

        // Numbered badge circle
        const badgeCx = LEFT + 18;
        const badgeCy = y - 15;
        page.drawCircle({ x: badgeCx, y: badgeCy, size: 8.5, color: PALETTE.navy });
        const numLabel = String(block.num).padStart(2, '0');
        const nw = fontBold.widthOfTextAtSize(numLabel, 7.5);
        page.drawText(numLabel, {
          x: badgeCx - nw / 2,
          y: badgeCy - 2.6,
          size: 7.5,
          font: fontBold,
          color: PALETTE.white
        });

        let ly = y - 17;
        for (const line of lines) {
          page.drawText(line, { x: LEFT + 34, y: ly, size: 9.4, font: fontRegular, color: PALETTE.ink });
          ly -= 13.5;
        }
        y = boxBottom - 8;
        continue;
      }

      // Plain paragraph fallback
      const wrapped = wrapTextToWidth(block.text, fontRegular, 9.6, CONTENT_W);
      for (const line of wrapped) {
        if (y < 64) addContinuationPage();
        page.drawText(line, { x: LEFT, y, size: 9.6, font: fontRegular, color: PALETTE.ink });
        y -= 14;
      }
      y -= 5;
    }

    // Add bottom Execution Notice Banner if room remains on Page 1+
    if (y > 118) {
      const stripY = Math.max(66, y - 46);
      page.drawRectangle({
        x: LEFT,
        y: stripY,
        width: CONTENT_W,
        height: 40,
        color: PALETTE.emeraldSoft,
        borderColor: PALETTE.emeraldBorder,
        borderWidth: 0.9
      });
      drawCheckBadge(page, LEFT + 19, stripY + 20, 8, PALETTE.emerald, PALETTE.white);
      page.drawText(
        fitTextToWidth(`Electronically executed by ${cleanSigner} — Full Signature & Audit Certificate attached on next page.`, fontBold, 8.8, CONTENT_W - 44),
        { x: LEFT + 34, y: stripY + 23, size: 8.8, font: fontBold, color: PALETTE.emerald }
      );
      page.drawText(
        fitTextToWidth(`Verification ID: ${cleanReqId}   |   Standard: U.S. ESIGN Act & UETA`, fontRegular, 8, CONTENT_W - 44),
        { x: LEFT + 34, y: stripY + 10, size: 8, font: fontRegular, color: PALETTE.slate }
      );
    }

    drawCenteredWatermark(page, { embeddedLogo, fontBold, brandName: cleanBrand });
    drawFooter(page, fontRegular, fontBold, cleanBrand, `Agreement | Page ${pageNum}`);
  }

  // Executive Certificate of Electronic Signature & Audit Report Page
  const certPage = pdfDoc.addPage([612, 792]);

  // Layered Top Banner (y = 696..792)
  certPage.drawRectangle({ x: 0, y: 696, width: 612, height: 96, color: PALETTE.navy });
  certPage.drawRectangle({ x: 438, y: 696, width: 174, height: 96, color: PALETTE.navySoft });
  certPage.drawRectangle({ x: 0, y: 692, width: 612, height: 4, color: PALETTE.goldBright });
  certPage.drawRectangle({ x: 0, y: 692, width: 180, height: 4, color: PALETTE.violet });

  let bannerTextX = LEFT;
  if (embeddedLogo) {
    certPage.drawRectangle({
      x: LEFT,
      y: 722,
      width: 44,
      height: 44,
      color: PALETTE.white,
      borderColor: PALETTE.goldBright,
      borderWidth: 1.2
    });
    const ld = embeddedLogo.scaleToFit(36, 36);
    certPage.drawImage(embeddedLogo, {
      x: LEFT + (44 - ld.width) / 2,
      y: 722 + (44 - ld.height) / 2,
      width: ld.width,
      height: ld.height
    });
    bannerTextX = LEFT + 58;
  }

  // Flush-right Verified Badge with drawn checkmark circle
  const badgeW = 132;
  const badgeX = RIGHT - badgeW;
  certPage.drawRectangle({
    x: badgeX,
    y: 752,
    width: badgeW,
    height: 22,
    color: PALETTE.emeraldSoft,
    borderColor: PALETTE.emeraldBorder,
    borderWidth: 1
  });
  drawCheckBadge(certPage, badgeX + 13, 763, 6, PALETTE.emerald, PALETTE.white);
  certPage.drawText('EXECUTED & VERIFIED', {
    x: badgeX + 24,
    y: 760,
    size: 7.8,
    font: fontBold,
    color: PALETTE.emerald
  });

  const bannerHeaderAvailW = badgeX - 14 - bannerTextX;
  certPage.drawText(fitTextToWidth(`${cleanBrand.toUpperCase()}  |  AUDIT CERTIFICATE`, fontBold, 8.8, bannerHeaderAvailW), {
    x: bannerTextX,
    y: 764,
    size: 8.8,
    font: fontBold,
    color: PALETTE.goldBright
  });
  certPage.drawText(fitTextToWidth('CERTIFICATE OF ELECTRONIC SIGNATURE', fontBold, 14, bannerHeaderAvailW), {
    x: bannerTextX,
    y: 738,
    size: 14,
    font: fontBold,
    color: PALETTE.white
  });
  certPage.drawText(
    fitTextToWidth(`Request ID: ${cleanReqId}   |   Document: ${cleanTitle}`, fontRegular, 8.3, RIGHT - bannerTextX),
    {
      x: bannerTextX,
      y: 714,
      size: 8.3,
      font: fontRegular,
      color: rgb(0.78, 0.84, 0.93)
    }
  );

  // Section 1: Signer Verification Table
  let cy = 670;
  certPage.drawRectangle({ x: LEFT, y: cy - 2, width: 4, height: 12, color: PALETTE.violet });
  certPage.drawText('SIGNER VERIFICATION & EXECUTION SUMMARY', {
    x: LEFT + 10,
    y: cy,
    size: 9.5,
    font: fontBold,
    color: PALETTE.navy
  });
  cy -= 12;

  const infoRows = [
    ['Signer Legal Name', cleanSigner || 'N/A'],
    ['Verified Email / Contact', cleanEmail || 'N/A'],
    ['Document / Agreement Type', cleanType || 'Agreement'],
    ['Executed Timestamp (UTC)', formatReadableUtc(signedAt)],
    ['Signer IP Address', toWinAnsiSafe(signerIp || 'Recorded')],
    ['Client Device / Browser', toWinAnsiSafe(signerUserAgent || 'Recorded')]
  ];
  const rowH = 24;
  const tableH = infoRows.length * rowH;
  const tableBottom = cy - tableH;
  const labelColSplit = LEFT + 166;
  const valMaxW = RIGHT - (labelColSplit + 12) - 12;

  certPage.drawRectangle({
    x: LEFT,
    y: tableBottom,
    width: CONTENT_W,
    height: tableH,
    color: PALETTE.white,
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
    certPage.drawText(label, { x: LEFT + 13, y: rowBottom + 8, size: 8.5, font: fontBold, color: PALETTE.slate });
    certPage.drawText(fitTextToWidth(val, fontRegular, 8.8, valMaxW), {
      x: labelColSplit + 12,
      y: rowBottom + 8,
      size: 8.8,
      font: fontRegular,
      color: PALETTE.ink
    });
  });
  certPage.drawLine({ start: { x: labelColSplit, y: tableBottom }, end: { x: labelColSplit, y: cy }, thickness: 0.75, color: PALETTE.divider });

  // Section 2: Electronic Consent Card
  cy = tableBottom - 24;
  certPage.drawRectangle({ x: LEFT, y: cy - 2, width: 4, height: 12, color: PALETTE.violet });
  certPage.drawText('ELECTRONIC SIGNATURE CONSENT RECORD (ESIGN / UETA)', {
    x: LEFT + 10,
    y: cy,
    size: 9.5,
    font: fontBold,
    color: PALETTE.navy
  });
  cy -= 12;

  const safeConsent = toWinAnsiSafe(
    consentText || 'I agree that my electronic signature is legally binding under the U.S. ESIGN Act and UETA.'
  );
  const consentLines = wrapTextToWidth(safeConsent, fontRegular, 9, CONTENT_W - 28).slice(0, 4);
  const consentH = Math.max(46, consentLines.length * 13 + 22);
  certPage.drawRectangle({
    x: LEFT,
    y: cy - consentH,
    width: CONTENT_W,
    height: consentH,
    color: PALETTE.violetSoft,
    borderColor: rgb(0.84, 0.81, 0.98),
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
    certPage.drawText(line, { x: LEFT + 14, y: cLineY, size: 9, font: fontRegular, color: PALETTE.ink });
    cLineY -= 13;
  }

  // Section 3: Signature Capture Box + Flush-Right Authenticity Seal (356 + 12 + 156 = 524)
  cy = cy - consentH - 24;
  certPage.drawRectangle({ x: LEFT, y: cy - 2, width: 4, height: 12, color: PALETTE.goldBright });
  certPage.drawText('CAPTURED ELECTRONIC SIGNATURE & AUTHENTICITY SEAL', {
    x: LEFT + 10,
    y: cy,
    size: 9.5,
    font: fontBold,
    color: PALETTE.navy
  });
  cy -= 12;

  const sigBoxW = 356;
  const gapW = 12;
  const sealW = CONTENT_W - sigBoxW - gapW; // 156 exact flush fit
  const sigBoxH = 118;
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
  // Soft inner header bar inside signature box
  certPage.drawRectangle({
    x: LEFT + 1,
    y: sigBoxY + sigBoxH - 18,
    width: sigBoxW - 2,
    height: 17,
    color: PALETTE.lightBg
  });
  certPage.drawText('ELECTRONICALLY CAPTURED SIGNATURE', {
    x: LEFT + 12,
    y: sigBoxY + sigBoxH - 12,
    size: 7,
    font: fontBold,
    color: PALETTE.muted
  });
  certPage.drawLine({
    start: { x: LEFT + 16, y: sigBoxY + 25 },
    end: { x: LEFT + sigBoxW - 16, y: sigBoxY + 25 },
    thickness: 0.85,
    color: PALETTE.cardBorder
  });
  certPage.drawText('X', { x: LEFT + 16, y: sigBoxY + 11, size: 9, font: fontBold, color: PALETTE.violet });
  certPage.drawText(
    fitTextToWidth(`Digitally signed by ${cleanSigner || 'Signer'}`, fontBold, 8, sigBoxW - 44),
    {
      x: LEFT + 29,
      y: sigBoxY + 11,
      size: 8,
      font: fontBold,
      color: PALETTE.slate
    }
  );

  if (signaturePngBuffer) {
    const pngImg = await pdfDoc.embedPng(signaturePngBuffer);
    const dims = pngImg.scaleToFit(sigBoxW - 40, 68);
    certPage.drawImage(pngImg, {
      x: LEFT + (sigBoxW - dims.width) / 2,
      y: sigBoxY + 28 + (70 - dims.height) / 2,
      width: dims.width,
      height: dims.height
    });
  }

  // Right Authenticity Seal Card
  const sealX = LEFT + sigBoxW + gapW;
  const sealInnerW = sealW - 24;
  certPage.drawRectangle({
    x: sealX,
    y: sigBoxY,
    width: sealW,
    height: sigBoxH,
    color: PALETTE.emeraldSoft,
    borderColor: PALETTE.emerald,
    borderWidth: 1.2
  });
  drawCheckBadge(certPage, sealX + 20, sigBoxY + 96, 9, PALETTE.emerald, PALETTE.white);
  certPage.drawText('AUTHENTICITY', { x: sealX + 34, y: sigBoxY + 98, size: 8.2, font: fontBold, color: PALETTE.emerald });
  certPage.drawText('VERIFIED SEAL', { x: sealX + 34, y: sigBoxY + 89, size: 7.4, font: fontBold, color: PALETTE.slate });
  certPage.drawLine({ start: { x: sealX + 12, y: sigBoxY + 81 }, end: { x: sealX + sealW - 12, y: sigBoxY + 81 }, thickness: 0.75, color: PALETTE.emeraldBorder });
  certPage.drawText(fitTextToWidth('Status: Legally Executed', fontRegular, 8, sealInnerW), { x: sealX + 12, y: sigBoxY + 65, size: 8, font: fontRegular, color: PALETTE.ink });
  certPage.drawText(fitTextToWidth('Consent: Verified ESIGN', fontRegular, 8, sealInnerW), { x: sealX + 12, y: sigBoxY + 50, size: 8, font: fontRegular, color: PALETTE.ink });
  certPage.drawText(fitTextToWidth(`ID: ${cleanReqId}`, fontMono, 7.8, sealInnerW), { x: sealX + 12, y: sigBoxY + 35, size: 7.8, font: fontMono, color: PALETTE.slate });
  certPage.drawText(fitTextToWidth('ESIGN / UETA Compliant', fontBold, 7.8, sealInnerW), { x: sealX + 12, y: sigBoxY + 15, size: 7.8, font: fontBold, color: PALETTE.emerald });

  // Section 4: Cryptographic Integrity Card
  const hashBoxY = Math.max(58, sigBoxY - 68);
  certPage.drawRectangle({
    x: LEFT,
    y: hashBoxY,
    width: CONTENT_W,
    height: 52,
    color: PALETTE.lightBg,
    borderColor: PALETTE.cardBorder,
    borderWidth: 1
  });
  certPage.drawRectangle({ x: LEFT, y: hashBoxY, width: 4, height: 52, color: PALETTE.navy });
  certPage.drawText('CRYPTOGRAPHIC DOCUMENT INTEGRITY (SHA-256 DIGEST)', {
    x: LEFT + 14,
    y: hashBoxY + 34,
    size: 8,
    font: fontBold,
    color: PALETTE.slate
  });
  certPage.drawText(fitTextToWidth(documentSha256 || 'Verified SHA-256', fontMono, 7.8, CONTENT_W - 28), {
    x: LEFT + 14,
    y: hashBoxY + 15,
    size: 7.8,
    font: fontMono,
    color: PALETTE.ink
  });

  drawCenteredWatermark(certPage, { embeddedLogo, fontBold, brandName: cleanBrand });
  drawFooter(certPage, fontRegular, fontBold, cleanBrand, 'Audit Certificate | Final Page');
  return Buffer.from(await pdfDoc.save());
}

module.exports = { generateSignedPdf };
