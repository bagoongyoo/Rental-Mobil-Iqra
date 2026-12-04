// Pop-up Kamera Langsung untuk Laporan Kondisi Mobil (Dev 3):
// - Hanya mengambil foto langsung dari kamera (tanpa pilih galeri / file picker).
// - Default kamera belakang ('environment') dengan tombol ganti kamera untuk HP maupun laptop.
// - Otomatis mencetak watermark permanen (nama driver, jam, lokasi/GPS, plat/order, odometer) <= 1 MB.
import { useEffect, useRef, useState, useCallback } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  LocateFixed,
  RefreshCw,
  RotateCcw,
  SwitchCamera,
  X,
} from 'lucide-react';
import { Button } from '../../../components/ui';
import { applyWatermarkToImage, formatWatermarkTimestamp } from '../utils/watermarkImage';

export function ConditionCameraModal({
  open,
  driverName = 'Mitra Driver',
  orderCode = '',
  plateNumber = '',
  coords = null,
  locationLabel = 'Palu',
  odometerKm = '',
  onRefreshGps,
  onConfirm,
  onClose,
}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const previewUrlRef = useRef(null);

  const [facingMode, setFacingMode] = useState('environment'); // 'environment' | 'user'
  const [cameraState, setCameraState] = useState('idle'); // idle | starting | ready | error
  const [cameraError, setCameraError] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [captured, setCaptured] = useState(null);
  const [liveTime, setLiveTime] = useState(() => formatWatermarkTimestamp(new Date()));
  const [gpsRefreshing, setGpsRefreshing] = useState(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const clearCaptured = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setCaptured(null);
  }, []);

  // Update jam live di pratinjau watermark setiap detik
  useEffect(() => {
    if (!open || captured) return undefined;
    setLiveTime(formatWatermarkTimestamp(new Date()));
    const timer = setInterval(() => setLiveTime(formatWatermarkTimestamp(new Date())), 1000);
    return () => clearInterval(timer);
  }, [open, captured]);

  // Nyalakan kamera live saat modal terbuka atau saat ganti kamera
  useEffect(() => {
    if (!open) {
      stopCamera();
      clearCaptured();
      setCameraState('idle');
      setCameraError('');
      return undefined;
    }

    let cancelled = false;
    stopCamera();
    setCameraState('starting');
    setCameraError('');

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setCameraState('error');
          setCameraError('Browser atau perangkat ini tidak mendukung kamera langsung.');
        }
        return;
      }

      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 960 } },
            audio: false,
          });
        } catch {
          // Fallback ke kamera apa saja yang tersedia (mis. webcam laptop)
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraState('ready');
      } catch (err) {
        if (!cancelled) {
          setCameraState('error');
          setCameraError(
            err?.name === 'NotAllowedError'
              ? 'Izin kamera ditolak. Izinkan akses kamera di browser untuk memotret kondisi mobil.'
              : 'Kamera tidak ditemukan atau sedang dipakai aplikasi lain.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, facingMode, stopCamera, clearCaptured]);

  if (!open) return null;

  const handleCapture = async () => {
    if (!videoRef.current || cameraState !== 'ready' || capturing) return;
    setCapturing(true);
    try {
      const result = await applyWatermarkToImage(videoRef.current, {
        badge: 'KONDISI MOBIL',
        driverName,
        orderCode,
        plateNumber,
        coords,
        locationLabel,
        extraLine: odometerKm ? `Odometer: ${odometerKm} km` : '',
        mirrorHorizontal: false, // Jangan dibalik agar plat nomor & tulisan tetap terbaca benar
        fileNamePrefix: 'kondisi-mobil',
      });
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = result.previewUrl;
      setCaptured(result);
    } catch (err) {
      setCameraError(err.message || 'Gagal mengambil foto kondisi mobil.');
    } finally {
      setCapturing(false);
    }
  };

  const handleRefreshGpsClick = async () => {
    if (!onRefreshGps) return;
    setGpsRefreshing(true);
    try {
      await onRefreshGps();
    } finally {
      setGpsRefreshing(false);
    }
  };

  const handleConfirmPhoto = () => {
    if (!captured) return;
    const payload = { ...captured };
    previewUrlRef.current = null;
    stopCamera();
    setCaptured(null);
    onConfirm?.(payload);
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Kamera Laporan Kondisi Mobil"
    >
      <div className="flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-[26px] border border-slate-200/80 bg-white text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
        {/* Header pop-up */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-3.5 dark:border-slate-800">
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wide text-brand-700 uppercase dark:text-brand-400">
              Kamera Langsung · Tanpa Galeri
            </p>
            <h2 className="truncate text-base font-extrabold text-slate-900 dark:text-white">
              Foto Kondisi Mobil{orderCode ? ` · #${orderCode}` : ''}
            </h2>
          </div>
          <div className="flex items-center gap-1">
            {!captured && cameraState === 'ready' && (
              <button
                type="button"
                onClick={() => setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))}
                aria-label="Ganti kamera depan atau belakang"
                title="Ganti kamera"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <SwitchCamera className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup kamera"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Area kamera atau pratinjau hasil */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {captured ? (
            <div className="space-y-2.5">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-brand-500/50 bg-slate-950">
                <img
                  src={captured.previewUrl}
                  alt="Hasil foto kondisi mobil ber-watermark"
                  className="h-full w-full object-cover"
                />
              </div>
              <p className="text-center text-xs text-slate-500 tabular-nums dark:text-slate-400">
                Watermark otomatis tercetak · Ukuran {Math.max(1, Math.round(captured.size / 1024))} KB (≤ 1 MB)
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-slate-950">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`h-full w-full object-cover ${cameraState === 'ready' ? 'opacity-100' : 'opacity-0'}`}
                />

                {/* Pratinjau strip watermark live di viewfinder */}
                {cameraState === 'ready' && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 border-l-4 border-brand-500 bg-slate-950/75 px-3 py-2 text-[11px] leading-snug text-slate-100">
                    <p className="truncate font-bold text-white">
                      KONDISI MOBIL · {driverName}
                      {plateNumber ? ` · ${plateNumber}` : ''}
                    </p>
                    <p className="truncate text-slate-200 tabular-nums">
                      {liveTime}
                      {orderCode ? ` · #${orderCode}` : ''}
                    </p>
                    <p className="truncate text-slate-300 tabular-nums">
                      Lokasi:{' '}
                      {coords
                        ? `${locationLabel} · ${Number(coords.lat).toFixed(5)}, ${Number(coords.lng).toFixed(5)}`
                        : 'GPS belum terkunci'}
                    </p>
                  </div>
                )}

                {cameraState === 'starting' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300">
                    <Loader2 className="h-7 w-7 animate-spin text-brand-400" />
                    <p className="text-xs font-semibold">Menyalakan kamera…</p>
                  </div>
                )}

                {cameraState === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-5 text-center text-slate-200">
                    <AlertTriangle className="h-8 w-8 text-amber-400" />
                    <p className="text-sm font-bold">Kamera tidak dapat diakses</p>
                    <p className="text-xs text-slate-400">{cameraError}</p>
                  </div>
                )}
              </div>

              {/* Info GPS + tombol segarkan lokasi sebelum jepret */}
              <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <LocateFixed className="h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-400" />
                  <span className="truncate tabular-nums">
                    {coords
                      ? `${Number(coords.lat).toFixed(5)}, ${Number(coords.lng).toFixed(5)}`
                      : 'GPS belum terkunci'}
                  </span>
                </span>
                {onRefreshGps && (
                  <button
                    type="button"
                    onClick={handleRefreshGpsClick}
                    disabled={gpsRefreshing}
                    className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 text-[11px] font-semibold text-slate-800 shadow-xs hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <RefreshCw className={`h-3 w-3 ${gpsRefreshing ? 'animate-spin' : ''}`} />
                    Perbarui GPS
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer aksi */}
        <div className="flex items-center gap-2 border-t border-slate-200/80 p-4 dark:border-slate-800">
          {captured ? (
            <>
              <Button variant="secondary" className="min-h-11 flex-1" onClick={clearCaptured}>
                <RotateCcw className="h-4 w-4" /> Ulangi
              </Button>
              <Button className="min-h-11 flex-1" onClick={handleConfirmPhoto}>
                <CheckCircle2 className="h-4 w-4" /> Pakai Foto Ini
              </Button>
            </>
          ) : (
            <Button
              size="lg"
              className="min-h-12 w-full"
              loading={capturing}
              disabled={cameraState !== 'ready'}
              onClick={handleCapture}
            >
              {!capturing && <Camera className="h-4 w-4" />}
              {capturing ? 'Mencetak watermark…' : 'Ambil Foto Kondisi Mobil'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export default ConditionCameraModal;
