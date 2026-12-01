// Utilitas cetak watermark otomatis pada foto laporan kondisi mobil & foto absen driver (Dev 3).
// Watermark dicetak permanen via HTML5 Canvas dengan kompresi otomatis <= 1 MB.
import { MAX_CONDITION_PHOTO_BYTES } from '../api/driverApi';

const MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatWatermarkTimestamp(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '-';
  const tzOffsetHours = -d.getTimezoneOffset() / 60;
  const tzLabel = tzOffsetHours === 8 ? 'WITA' : tzOffsetHours === 7 ? 'WIB' : tzOffsetHours === 9 ? 'WIT' : 'Lokal';
  return `${pad2(d.getDate())} ${MONTHS_ID[d.getMonth()]} ${d.getFullYear()} · ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())} ${tzLabel}`;
}

export function formatCoordsLabel(coords, locationText) {
  const coordPart =
    coords && Number.isFinite(Number(coords.lat)) && Number.isFinite(Number(coords.lng))
      ? `${Number(coords.lat).toFixed(5)}, ${Number(coords.lng).toFixed(5)}${coords.accuracy != null ? ` (±${Math.round(coords.accuracy)} m)` : ''}`
      : 'GPS belum terkunci';
  if (locationText && locationText.trim()) {
    return `${locationText.trim()} · ${coordPart}`;
  }
  return coordPart;
}

function loadImageElement(fileOrBlob) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(fileOrBlob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Gagal membaca file foto untuk diberi watermark.'));
    };
    img.src = objectUrl;
  });
}

function drawWatermarkOverlay(ctx, width, height, lines) {
  const cleanLines = lines.filter(Boolean);
  if (!cleanLines.length) return;

  const baseFont = Math.max(13, Math.min(26, Math.round(width * 0.024)));
  const subFont = Math.max(11, Math.round(baseFont * 0.84));
  const lineGap = Math.round(baseFont * 0.42);
  const padX = Math.max(14, Math.round(width * 0.025));
  const padY = Math.max(12, Math.round(height * 0.022));

  const stripHeight =
    padY * 2 + baseFont + (cleanLines.length - 1) * (subFont + lineGap);
  const stripY = Math.max(0, height - stripHeight);

  // Strip gelap semi-transparan dengan garis aksen hijau Iqra di sisi kiri
  ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
  ctx.fillRect(0, stripY, width, stripHeight);

  ctx.fillStyle = '#159676';
  ctx.fillRect(0, stripY, Math.max(5, Math.round(width * 0.008)), stripHeight);

  const textX = padX + Math.max(6, Math.round(width * 0.01));
  const maxTextWidth = Math.max(80, width - textX - padX);
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  let cursorY = stripY + padY;
  cleanLines.forEach((line, idx) => {
    const isPrimary = idx === 0;
    ctx.font = `${isPrimary ? '700' : '500'} ${isPrimary ? baseFont : subFont}px "Plus Jakarta Sans Variable", "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = isPrimary ? '#FFFFFF' : '#E2E8F0';
    ctx.fillText(line, textX, cursorY, maxTextWidth);
    cursorY += (isPrimary ? baseFont : subFont) + lineGap;
  });
}

/**
 * Cetak watermark berisi nama driver, jam, lokasi, serta label/kode tugas ke foto.
 * Menerima File/Blob atau elemen HTMLVideoElement (kamera langsung).
 * Hasil otomatis dikompres <= maxBytes (default 1 MB).
 */
export async function applyWatermarkToImage(
  source,
  {
    badge = 'LAPORAN KONDISI',
    driverName = 'Mitra Driver',
    orderCode = '',
    plateNumber = '',
    slotLabel = '',
    coords = null,
    locationLabel = '',
    extraLine = '',
    timestamp = new Date(),
    mirrorHorizontal = false,
    fileNamePrefix = 'driver-photo',
  } = {},
  maxBytes = MAX_CONDITION_PHOTO_BYTES
) {
  const isVideo = typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement;
  const drawable = isVideo ? source : await loadImageElement(source);

  const naturalWidth = isVideo ? drawable.videoWidth || 720 : drawable.naturalWidth || drawable.width || 1080;
  const naturalHeight = isVideo ? drawable.videoHeight || 960 : drawable.naturalHeight || drawable.height || 810;

  const formattedTime = formatWatermarkTimestamp(timestamp);
  const locationText = formatCoordsLabel(coords, locationLabel);

  const headerParts = [badge, driverName, slotLabel].filter(Boolean).join(' · ');
  const orderParts = [orderCode ? `#${orderCode}` : '', plateNumber].filter(Boolean).join(' · ');
  const watermarkLines = [
    headerParts,
    `${formattedTime}${orderParts ? ` · ${orderParts}` : ''}`,
    `Lokasi: ${locationText}`,
    extraLine || '',
  ].filter(Boolean);

  const maxDims = [1440, 1200, 960, 800, 640];
  const qualities = [0.85, 0.74, 0.62, 0.5, 0.38];
  let bestBlob = null;

  for (const maxDim of maxDims) {
    const scale = Math.min(1, maxDim / Math.max(naturalWidth, naturalHeight));
    const width = Math.max(320, Math.round(naturalWidth * scale));
    const height = Math.max(240, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, width, height);

    if (mirrorHorizontal) {
      ctx.save();
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(drawable, 0, 0, width, height);
      ctx.restore();
    } else {
      ctx.drawImage(drawable, 0, 0, width, height);
    }

    drawWatermarkOverlay(ctx, width, height, watermarkLines);

    for (const quality of qualities) {
      // eslint-disable-next-line no-await-in-loop
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob) {
        bestBlob = blob;
        if (blob.size <= maxBytes) {
          const safePrefix = String(fileNamePrefix || 'photo').replace(/[^a-z0-9-_]/gi, '-').toLowerCase();
          const file = new File([blob], `${safePrefix}-${Date.now()}.jpg`, {
            type: 'image/jpeg',
            lastModified: Date.now(),
          });
          return {
            file,
            previewUrl: URL.createObjectURL(file),
            size: file.size,
            capturedAt: timestamp instanceof Date ? timestamp.toISOString() : new Date(timestamp).toISOString(),
            formattedTime,
            locationText,
            watermarkLines,
          };
        }
      }
    }
  }

  if (!bestBlob) throw new Error('Gagal memproses gambar dengan watermark.');
  const fallbackFile = new File([bestBlob], `${fileNamePrefix}-${Date.now()}.jpg`, {
    type: 'image/jpeg',
    lastModified: Date.now(),
  });
  return {
    file: fallbackFile,
    previewUrl: URL.createObjectURL(fallbackFile),
    size: fallbackFile.size,
    capturedAt: timestamp instanceof Date ? timestamp.toISOString() : new Date(timestamp).toISOString(),
    formattedTime,
    locationText,
    watermarkLines,
  };
}
