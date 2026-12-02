import { toCanvas } from 'html-to-image';
import { jsPDF } from 'jspdf';

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const MARGIN_MM = 10;

function formatDateStamp(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

export async function exportElementToA4Pdf(
  element: HTMLElement,
  filePrefix: string
): Promise<void> {
  const computedCanvas =
    getComputedStyle(document.documentElement)
      .getPropertyValue('--theme-canvas')
      .trim() || '#F3F7F4';

  const height = Math.max(1, element.scrollHeight);
  const safePixelRatio = Math.max(
    1,
    Math.min(2, Math.floor((12000 / height) * 10) / 10)
  );

  const canvas = await toCanvas(element, {
    backgroundColor: computedCanvas,
    pixelRatio: safePixelRatio,
    cacheBust: true,
    skipFonts: true,
    filter: (node: HTMLElement) => {
      if (node instanceof HTMLElement && node.dataset.pdfIgnore === 'true') {
        return false;
      }
      return true;
    },
  });

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const contentWidthMm = A4_WIDTH_MM - MARGIN_MM * 2;
  const contentHeightMm = A4_HEIGHT_MM - MARGIN_MM * 2;

  const pxPerMm = canvas.width / contentWidthMm;
  const pageSliceHeightPx = Math.floor(contentHeightMm * pxPerMm);

  let offsetY = 0;
  let pageIndex = 0;

  while (offsetY < canvas.height) {
    const sliceHeightPx = Math.min(pageSliceHeightPx, canvas.height - offsetY);

    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceHeightPx;

    const ctx = sliceCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context could not be initialized.');
    }

    ctx.fillStyle = computedCanvas;
    ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
    ctx.drawImage(
      canvas,
      0,
      offsetY,
      canvas.width,
      sliceHeightPx,
      0,
      0,
      canvas.width,
      sliceHeightPx
    );

    const sliceHeightMm = sliceHeightPx / pxPerMm;
    const imgData = sliceCanvas.toDataURL('image/png');

    if (pageIndex > 0) {
      pdf.addPage();
    }

    pdf.addImage(
      imgData,
      'PNG',
      MARGIN_MM,
      MARGIN_MM,
      contentWidthMm,
      sliceHeightMm,
      undefined,
      'FAST'
    );

    offsetY += sliceHeightPx;
    pageIndex += 1;
  }

  const filename = `${filePrefix}_${formatDateStamp(new Date())}.pdf`;
  pdf.save(filename);
}
