// Pop-up Kamera Serah Terima Kunci Bersama Client (Dev 3 — Khusus SELF_DRIVE):
// - Kamera langsung tanpa pilih galeri, bisa ganti kamera depan/belakang (tanpa bingkai oval 1 wajah)
//   agar dapat memotret driver + client + kunci/mobil bersama.
// - Validasi geofencing titik serah terima (radius dari pin pelanggan, bila ada) & simpan koordinat GPS.
// - Otomatis mencetak watermark permanen berisi timestamp lengkap, nama driver, nama client, nomor order,
//   plat nomor, dan koordinat GPS (<= 1 MB), lalu mengirim bukti langsung ke server.
import { useEffect, useRef, useState, useCallback } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  KeyRound,
  Loader2,
  LocateFixed,
  MapPin,
  Navigation,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SwitchCamera,
  X,
} from 'lucide-react';
import { Button } from '../../../components/ui';
import { buildPoolDirectionsUrl, evaluatePoolGeofence } from '../utils/geofence';
import { applyWatermarkToImage, formatWatermarkTimestamp } from '../utils/watermarkImage';

export function HandoverCameraModal({
  open,
  driverName = 'Mitra Driver',
  customerName = 'Pelanggan',
  orderCode = '',
  plateNumber = '',
  coords = null,
  pickupPoint = null,
  locationLabel = 'Lokasi Serah Terima',
  onRefreshGps,
  onSimulateTarget,
  isSimulated = false,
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
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const geofence = evaluatePoolGeofence(coords, pickupPoint || undefined);
  const showGeofence = Boolean(pickupPoint);
  const pickupWithoutPin = !pickupPoint;
  const isGeofenceBlocked = showGeofence && !geofence.withinRadius;
  const missingCoords = !coords || !Number.isFinite(Number(coords.lat)) || !Number.isFinite(Number(coords.lng));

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

  // Update jam live di viewfinder setiap detik
  useEffect(() => {
    if (!open || captured) return undefined;
    setLiveTime(formatWatermarkTimestamp(new Date()));
    const timer = setInterval(() => setLiveTime(formatWatermarkTimestamp(new Date())), 1000);
    return () => clearInterval(timer);
  }, [open, captured]);

  // Nyalakan kamera live saat modal dibuka atau saat ganti kamera
  useEffect(() => {
    if (!open) {
      stopCamera();
      clearCaptured();
      setCameraState('idle');
      setCameraError('');
      setSubmitError('');
      setSubmitting(false);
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
          setCameraError('Browser atau perangkat ini tidak mendukung akses kamera langsung.');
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
              ? 'Izin kamera ditolak. Izinkan akses kamera di browser untuk foto serah terima kunci.'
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

  const handleRefreshLocationClick = async () => {
    if (!onRefreshGps) return;
    setGpsRefreshing(true);
    try {
      await onRefreshGps();
    } finally {
      setGpsRefreshing(false);
    }
  };

  const handleCapture = async () => {
    if (!videoRef.current || cameraState !== 'ready' || isGeofenceBlocked || missingCoords || capturing) return;
    setCapturing(true);
    setSubmitError('');
    try {
      const distanceNote = showGeofence
        ? `Jarak ${geofence.formattedDistance} (batas ${geofence.pool.radiusMeters} m)`
        : 'Lokasi GPS tercatat';
      const result = await applyWatermarkToImage(videoRef.current, {
        badge: 'SERAH TERIMA KUNCI · LEPAS KUNCI',
        driverName,
        orderCode,
        plateNumber,
        coords,
        locationLabel: showGeofence ? geofence.pool.name : locationLabel,
        extraLine: `Client: ${customerName || 'Pelanggan'} · ${distanceNote}`,
        mirrorHorizontal: facingMode === 'user',
        fileNamePrefix: 'serah-terima-kunci',
      });
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = result.previewUrl;
      setCaptured(result);
    } catch (err) {
      setCameraError(err.message || 'Gagal mengambil foto serah terima kunci.');
    } finally {
      setCapturing(false);
    }
  };

  const handleRetake = () => {
    clearCaptured();
    setSubmitError('');
  };

  const handleConfirmSubmit = async () => {
    if (!captured || isGeofenceBlocked || missingCoords || submitting) return;
    const payload = {
      ...captured,
      mode: 'pickup',
      coords: coords ? { lat: coords.lat, lng: coords.lng, accuracy: coords.accuracy } : null,
      verificationStatus: 'PENDING_ADMIN',
      syncedToServer: false,
      pickupWithoutPin,
      geofence: showGeofence
        ? {
            target: 'PICKUP',
            poolName: geofence.pool.name,
            distanceMeters: geofence.distanceMeters,
            radiusMeters: geofence.pool.radiusMeters,
            withinRadius: geofence.withinRadius,
            isSimulated,
          }
        : null,
    };
    setSubmitting(true);
    setSubmitError('');
    const ownedUrl = previewUrlRef.current;
    previewUrlRef.current = null;
    try {
      await onConfirm?.(payload);
      stopCamera();
      setCaptured(null);
    } catch (err) {
      previewUrlRef.current = ownedUrl;
      setSubmitError(err?.message || 'Gagal mengirim foto serah terima kunci. Coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Foto Serah Terima Kunci Bersama Client"
    >
      <div className="flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-[26px] border border-slate-200/80 bg-white text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
        {/* Header pop-up */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-3.5 dark:border-slate-800">
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wide text-brand-700 uppercase dark:text-brand-400">
              Lepas Kunci · GPS &amp; Timestamp
            </p>
            <h2 className="truncate text-base font-extrabold text-slate-900 dark:text-white">
              Serah Terima Kunci{orderCode ? ` · #${orderCode}` : ''}
            </h2>
          </div>
          <div className="flex items-center gap-1">
            {!captured && cameraState === 'ready' && (
              <button
                type="button"
                onClick={() => setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))}
                aria-label="Ganti kamera depan atau belakang"
                title="Ganti kamera depan/belakang"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <SwitchCamera className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Konten scrollable */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          <div className="flex items-start gap-2 rounded-2xl border border-brand-200/80 bg-brand-50/60 p-3 text-xs text-brand-900 dark:border-brand-800/50 dark:bg-brand-950/40 dark:text-brand-100">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-brand-700 dark:text-brand-300" />
            <p>
              Foto <span className="font-bold">bersama client ({customerName || 'Pelanggan'}) &amp; kunci/mobil</span>. Anda bisa
              ganti kamera depan/belakang; waktu &amp; lokasi GPS otomatis tercetak di foto.
            </p>
          </div>

          {/* Pelanggan tanpa pin lokasi */}
          {pickupWithoutPin && (
            <div role="status" className="flex items-start gap-2 rounded-2xl border border-amber-400/50 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <p>
                  <span className="font-bold">Pelanggan tidak memasang pin lokasi.</span> Koordinat GPS Anda saat serah
                  terima tetap dicatat di foto dan diperiksa admin.
                </p>
                {missingCoords && onRefreshGps && (
                  <button
                    type="button"
                    onClick={handleRefreshLocationClick}
                    disabled={gpsRefreshing}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-amber-500/30 bg-white/90 px-2.5 text-xs font-semibold text-amber-950"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${gpsRefreshing ? 'animate-spin' : ''}`} />
                    Aktifkan / Cek GPS
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Panel geofencing titik serah terima */}
          {showGeofence && (
            <div
              role="status"
              className={`space-y-2.5 rounded-2xl border p-3.5 text-xs ${
                geofence.withinRadius
                  ? 'border-brand-500/40 bg-brand-50 text-brand-900 dark:bg-brand-950/50 dark:text-brand-100'
                  : 'border-red-500/40 bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200'
              }`}
            >
              <div className="flex items-start gap-2">
                {geofence.withinRadius ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                )}
                <div>
                  <p className="font-bold">
                    {geofence.withinRadius
                      ? `Di dalam radius ${geofence.pool.name}`
                      : !geofence.hasLocation
                        ? 'Lokasi GPS belum terkunci'
                        : `Masih di luar radius ${geofence.pool.name}`}
                  </p>
                  <p className="mt-0.5 tabular-nums opacity-90">
                    {geofence.hasLocation
                      ? `Jarak ke titik serah terima: ${geofence.formattedDistance} (batas maksimal ${geofence.pool.radiusMeters} m)`
                      : `Aktifkan GPS untuk memverifikasi lokasi serah terima (radius ${geofence.pool.radiusMeters} m).`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleRefreshLocationClick}
                  disabled={gpsRefreshing}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-current/20 bg-white/80 px-3 text-xs font-semibold text-slate-900 transition hover:bg-white dark:bg-slate-900/70 dark:text-white"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${gpsRefreshing ? 'animate-spin' : ''}`} />
                  Cek ulang GPS
                </button>
                {!geofence.withinRadius && (
                  <a
                    href={buildPoolDirectionsUrl(geofence.pool)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-current/20 bg-white/80 px-3 text-xs font-semibold text-slate-900 transition hover:bg-white dark:bg-slate-900/70 dark:text-white"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    Arahkan ke Lokasi
                  </a>
                )}
                {import.meta.env.DEV && onSimulateTarget && (
                  <button
                    type="button"
                    onClick={() => onSimulateTarget(geofence.pool)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-brand-700 dark:hover:bg-brand-600"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    {isSimulated ? 'Pakai GPS Asli' : 'Uji di titik antar (Dev)'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Area kamera live atau pratinjau hasil */}
          {captured ? (
            <div className="space-y-2.5">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-brand-500/50 bg-slate-950">
                <img src={captured.previewUrl} alt="Foto serah terima kunci ber-watermark" className="h-full w-full object-cover" />
                <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-slate-950/80 px-2.5 py-1 text-[11px] font-bold text-white">
                  <ShieldCheck className="h-3.5 w-3.5" /> Timestamp &amp; GPS tercetak
                </span>
              </div>
              <p className="text-center text-xs text-slate-500 tabular-nums dark:text-slate-400">
                Watermark otomatis tercetak · {Math.max(1, Math.round(captured.size / 1024))} KB (≤ 1 MB)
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
                  className={`h-full w-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''} ${cameraState === 'ready' ? 'opacity-100' : 'opacity-0'}`}
                />

                {/* Pratinjau strip watermark live */}
                {cameraState === 'ready' && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 border-l-4 border-brand-500 bg-slate-950/78 px-3 py-2 text-[11px] leading-snug text-slate-100">
                    <p className="truncate font-bold text-white">
                      SERAH TERIMA KUNCI · {driverName}
                      {plateNumber ? ` · ${plateNumber}` : ''}
                    </p>
                    <p className="truncate text-slate-200 tabular-nums">
                      {liveTime}
                      {orderCode ? ` · #${orderCode}` : ''}
                    </p>
                    <p className="truncate text-slate-300 tabular-nums">
                      Client: {customerName || 'Pelanggan'} ·{' '}
                      {coords ? `${Number(coords.lat).toFixed(5)}, ${Number(coords.lng).toFixed(5)}` : 'GPS belum terkunci'}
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

              <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <LocateFixed className="h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-400" />
                  <span className="truncate tabular-nums">
                    {coords
                      ? `${Number(coords.lat).toFixed(5)}, ${Number(coords.lng).toFixed(5)}`
                      : 'GPS wajib aktif saat serah terima'}
                  </span>
                </span>
                {onRefreshGps && (
                  <button
                    type="button"
                    onClick={handleRefreshLocationClick}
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
        {submitError && (
          <div role="alert" className="mx-4 mb-0 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-700 dark:bg-red-950/50 dark:text-red-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}
        <div className="flex items-center gap-2 border-t border-slate-200/80 p-4 dark:border-slate-800">
          {captured ? (
            <>
              <Button variant="secondary" className="min-h-11 flex-1" onClick={handleRetake} disabled={submitting}>
                <RotateCcw className="h-4 w-4" /> Ulangi
              </Button>
              <Button
                className="min-h-11 flex-1"
                disabled={isGeofenceBlocked || missingCoords}
                loading={submitting}
                onClick={handleConfirmSubmit}
              >
                {!submitting && <CheckCircle2 className="h-4 w-4" />}
                {submitting ? 'Mengirim ke server…' : 'Kirim & Selesaikan Antar'}
              </Button>
            </>
          ) : (
            <Button
              size="lg"
              className="min-h-12 w-full"
              loading={capturing}
              disabled={cameraState !== 'ready' || isGeofenceBlocked || missingCoords}
              onClick={handleCapture}
            >
              {!capturing && <Camera className="h-4 w-4" />}
              {missingCoords
                ? 'Aktifkan GPS terlebih dahulu'
                : isGeofenceBlocked
                  ? 'Harus berada di lokasi serah terima'
                  : capturing
                    ? 'Mencetak watermark…'
                    : 'Ambil Foto Serah Terima Kunci'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export default HandoverCameraModal;
