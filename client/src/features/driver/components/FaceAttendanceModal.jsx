// Pop-up Kamera Absen Wajah (Dev 3):
// - Kamera depan live (tanpa pilih galeri) dengan bingkai panduan oval.
// - Deteksi wajah manusia real-time (MediaPipe BlazeFace -> fallback native FaceDetector -> fallback analisis oval offline).
// - Validasi geofencing titik pool dari .env (khusus mode absen pulang / selesai trip).
// - Otomatis mencetak watermark (nama driver, jam, lokasi, status absen) pada hasil foto.
import { useEffect, useRef, useState, useCallback } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  LocateFixed,
  MapPin,
  Navigation,
  RefreshCw,
  RotateCcw,
  ScanFace,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Button } from '../../../components/ui';
import { buildPoolDirectionsUrl, evaluatePoolGeofence } from '../utils/geofence';
import { applyWatermarkToImage } from '../utils/watermarkImage';

let cachedMediaPipeDetectorPromise = null;

async function getMediaPipeFaceDetector() {
  if (!cachedMediaPipeDetectorPromise) {
    cachedMediaPipeDetectorPromise = (async () => {
      const cdnBase = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
      const vision = await import(/* @vite-ignore */ `${cdnBase}/vision_bundle.mjs`);
      const fileset = await vision.FilesetResolver.forVisionTasks(`${cdnBase}/wasm`);
      return vision.FaceDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        minDetectionConfidence: 0.6,
      });
    })().catch((err) => {
      cachedMediaPipeDetectorPromise = null;
      throw err;
    });
  }
  return cachedMediaPipeDetectorPromise;
}

/**
 * Fallback deteksi wajah di area oval saat perangkat offline / CDN model tidak terjangkau.
 * Menolak lensa tertutup/gelap, latar polos, dan area tanpa kontras fitur wajah.
 */
function analyzeOvalFallback(video, probeCanvas) {
  const w = 160;
  const h = 120;
  probeCanvas.width = w;
  probeCanvas.height = h;
  const ctx = probeCanvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const cx = w / 2;
  const cy = h * 0.48;
  const rx = w * 0.24;
  const ry = h * 0.34;

  let insideCount = 0;
  let lumaSum = 0;
  let lumaSqSum = 0;
  let skinPixels = 0;

  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy > 1) continue;

      const idx = (y * w + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      insideCount += 1;
      lumaSum += luma;
      lumaSqSum += luma * luma;

      // Rentang chroma YCbCr untuk warna kulit manusia pada berbagai pencahayaan
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      if (cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 && luma > 42) {
        skinPixels += 1;
      }
    }
  }

  if (insideCount === 0) return { ok: false, message: 'Menunggu kamera aktif…' };
  const avgLuma = lumaSum / insideCount;
  const stdLuma = Math.sqrt(Math.max(0, lumaSqSum / insideCount - avgLuma * avgLuma));
  const skinRatio = skinPixels / insideCount;

  if (avgLuma < 38) return { ok: false, message: 'Pencahayaan terlalu gelap, cari tempat lebih terang.' };
  if (stdLuma < 14) return { ok: false, message: 'Wajah belum terdeteksi di dalam bingkai oval.' };
  if (skinRatio < 0.22) return { ok: false, message: 'Arahkan wajah Anda tepat ke tengah bingkai oval.' };

  return { ok: true, message: 'Wajah terdeteksi di dalam oval ✓' };
}

export function FaceAttendanceModal({
  open,
  // 'check_in' (ambil kunci di pool untuk SELF_DRIVE) | 'pickup' (jemput pelanggan) | 'check_out' (pulang di pool)
  mode = 'check_in',
  serviceType = 'WITH_DRIVER',
  driverName = 'Mitra Driver',
  orderCode = '',
  plateNumber = '',
  coords = null,
  // Titik pool dari server (GET .../attendance → config.pool, atau GET /api/site → attendance.pool); null = belum termuat
  poolConfig = null,
  requirePoolGeofence = false,
  // Absen jemput: driver harus berada di titik jemput pelanggan (null = pelanggan tidak memasang pin)
  requirePickupGeofence = false,
  pickupPoint = null,
  onRefreshGps,
  // Khusus development: pindahkan GPS ke titik tujuan absen saat ini
  onSimulateTarget,
  isSimulated = false,
  // async (payload) => void. Bila melempar error (mis. ditolak server), pop-up tetap terbuka & pesan ditampilkan.
  onConfirm,
  onClose,
}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const probeCanvasRef = useRef(null);
  const detectorRef = useRef(null);
  const detectorKindRef = useRef('loading'); // 'mediapipe' | 'native' | 'fallback' | 'loading'
  const lastVideoTimeRef = useRef(-1);
  const previewUrlRef = useRef(null);

  const [cameraState, setCameraState] = useState('idle'); // idle | starting | ready | error
  const [cameraError, setCameraError] = useState('');
  const [detectorReady, setDetectorReady] = useState(false);
  const [detectorModeLabel, setDetectorModeLabel] = useState('Memuat deteksi wajah…');
  const [faceStatus, setFaceStatus] = useState({ ok: false, message: 'Posisikan wajah Anda di dalam bingkai oval.' });
  const [capturing, setCapturing] = useState(false);
  const [captured, setCaptured] = useState(null);
  const [gpsRefreshing, setGpsRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const isCheckOut = mode === 'check_out';
  const isPickup = mode === 'pickup';
  const usePickup = isPickup && requirePickupGeofence;
  // Absen masuk & pulang → titik pool; absen jemput → titik jemput pelanggan.
  const geofence = evaluatePoolGeofence(coords, usePickup ? pickupPoint : poolConfig);
  const showGeofence = usePickup ? Boolean(pickupPoint) : !isPickup && requirePoolGeofence;
  const pickupWithoutPin = usePickup && !pickupPoint;
  // Titik pool belum termuat dari server: absen ditahan dulu (withinRadius false) sampai konfigurasi ada.
  const poolLoading = showGeofence && !geofence.pool;
  const isGeofenceBlocked = showGeofence && !geofence.withinRadius;
  const targetLabel = isPickup ? 'titik jemput' : 'pool';
  const isSelfDrive = serviceType === 'SELF_DRIVE';
  const TEXT = {
    check_in: isSelfDrive
      ? {
          eyebrow: 'Lokasi Pool · Lepas Kunci',
          title: 'Absen Ambil Kunci di Pool',
          badge: 'AMBIL KUNCI · POOL (LEPAS KUNCI)',
          capture: 'Ambil Foto di Pool',
          confirm: 'Kirim Absen Pool',
          prefix: 'ambil-kunci-pool',
        }
      : {
          eyebrow: 'Lokasi Pool & Foto Wajah',
          title: 'Absen Masuk',
          badge: 'ABSEN MASUK · POOL',
          capture: 'Ambil Foto Absen Masuk',
          confirm: 'Kirim Absen Masuk',
          prefix: 'absen-masuk',
        },
    pickup: {
      eyebrow: 'Lokasi Jemput & Foto Wajah',
      title: 'Absen Jemput',
      badge: 'ABSEN JEMPUT · LOKASI PELANGGAN',
      capture: 'Ambil Foto Absen Jemput',
      confirm: 'Kirim Absen Jemput',
      prefix: 'absen-jemput',
    },
    check_out: {
      eyebrow: 'Lokasi Pool & Foto Wajah',
      title: 'Absen Pulang',
      badge: 'ABSEN PULANG · POOL',
      capture: 'Ambil Foto Absen Pulang',
      confirm: 'Kirim & Selesaikan Trip',
      prefix: 'absen-pulang',
    },
  }[mode] || {};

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

  // Inisialisasi kamera depan & engine deteksi wajah saat modal dibuka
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
    setCameraState('starting');
    setCameraError('');
    setFaceStatus({ ok: false, message: 'Menyalakan kamera depan…' });

    // Muat detektor wajah secara paralel
    (async () => {
      try {
        const mpDetector = await getMediaPipeFaceDetector();
        if (!cancelled) {
          detectorRef.current = mpDetector;
          detectorKindRef.current = 'mediapipe';
          setDetectorReady(true);
          setDetectorModeLabel('Deteksi wajah AI aktif');
        }
      } catch {
        if (!cancelled) {
          if (typeof window !== 'undefined' && 'FaceDetector' in window) {
            try {
              detectorRef.current = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 2 });
              detectorKindRef.current = 'native';
              setDetectorReady(true);
              setDetectorModeLabel('Deteksi wajah browser aktif');
              return;
            } catch {
              // lanjut ke fallback offline
            }
          }
          detectorRef.current = null;
          detectorKindRef.current = 'fallback';
          setDetectorReady(true);
          setDetectorModeLabel('Mode deteksi oval offline');
        }
      }
    })();

    // Nyalakan kamera depan live
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setCameraState('error');
          setCameraError('Browser atau perangkat ini tidak mendukung akses kamera langsung.');
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'user' }, width: { ideal: 720 }, height: { ideal: 960 } },
          audio: false,
        });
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
              ? 'Izin kamera ditolak. Izinkan akses kamera depan di browser untuk absen wajah.'
              : 'Kamera depan tidak ditemukan atau sedang dipakai aplikasi lain.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, stopCamera, clearCaptured]);

  // Loop deteksi wajah real-time pada frame video
  useEffect(() => {
    if (!open || cameraState !== 'ready' || captured || !detectorReady) return undefined;

    if (!probeCanvasRef.current) {
      probeCanvasRef.current = document.createElement('canvas');
    }

    let running = false;
    const interval = setInterval(async () => {
      const video = videoRef.current;
      if (running || !video || video.readyState < 2 || !video.videoWidth) return;
      running = true;

      try {
        const kind = detectorKindRef.current;
        if (kind === 'mediapipe' && detectorRef.current) {
          if (video.currentTime !== lastVideoTimeRef.current) {
            lastVideoTimeRef.current = video.currentTime;
            const result = detectorRef.current.detectForVideo(video, performance.now());
            const detections = result?.detections || [];

            if (detections.length === 0) {
              setFaceStatus({ ok: false, message: 'Wajah belum terdeteksi — hadap lurus ke kamera.' });
            } else if (detections.length > 1) {
              setFaceStatus({ ok: false, message: 'Terdeteksi lebih dari 1 wajah. Pastikan hanya Anda di frame.' });
            } else {
              const box = detections[0].boundingBox;
              const cx = (box.originX + box.width / 2) / video.videoWidth;
              const cy = (box.originY + box.height / 2) / video.videoHeight;
              const sizeRatio = box.width / video.videoWidth;
              const inOval = cx >= 0.27 && cx <= 0.73 && cy >= 0.22 && cy <= 0.78;

              if (sizeRatio < 0.17) {
                setFaceStatus({ ok: false, message: 'Dekatkan wajah sedikit agar memenuhi bingkai oval.' });
              } else if (sizeRatio > 0.86) {
                setFaceStatus({ ok: false, message: 'Wajah terlalu dekat, mundurkan sedikit.' });
              } else if (!inOval) {
                setFaceStatus({ ok: false, message: 'Geser posisi wajah ke tengah bingkai oval.' });
              } else {
                setFaceStatus({ ok: true, message: 'Wajah terdeteksi di dalam oval ✓' });
              }
            }
          }
        } else if (kind === 'native' && detectorRef.current) {
          const faces = await detectorRef.current.detect(video);
          if (!faces.length) {
            setFaceStatus({ ok: false, message: 'Wajah belum terdeteksi — posisikan di bingkai oval.' });
          } else if (faces.length > 1) {
            setFaceStatus({ ok: false, message: 'Terdeteksi lebih dari 1 wajah di kamera.' });
          } else {
            const box = faces[0].boundingBox;
            const cx = (box.x + box.width / 2) / video.videoWidth;
            const cy = (box.y + box.height / 2) / video.videoHeight;
            const inOval = cx >= 0.25 && cx <= 0.75 && cy >= 0.2 && cy <= 0.8;
            setFaceStatus(
              inOval
                ? { ok: true, message: 'Wajah terdeteksi di dalam oval ✓' }
                : { ok: false, message: 'Posisikan wajah tepat di tengah bingkai oval.' }
            );
          }
        } else {
          const fallbackResult = analyzeOvalFallback(video, probeCanvasRef.current);
          setFaceStatus(fallbackResult);
        }
      } catch {
        const fallbackResult = analyzeOvalFallback(video, probeCanvasRef.current);
        setFaceStatus(fallbackResult);
      } finally {
        running = false;
      }
    }, 240);

    return () => clearInterval(interval);
  }, [open, cameraState, captured, detectorReady]);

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

  const handleCaptureFace = async () => {
    if (!videoRef.current || !faceStatus.ok || isGeofenceBlocked || capturing) return;
    setCapturing(true);
    try {
      const result = await applyWatermarkToImage(videoRef.current, {
        badge: TEXT.badge,
        driverName,
        orderCode,
        plateNumber,
        coords,
        locationLabel: showGeofence ? geofence.pool.name : 'Lokasi Tugas',
        extraLine: showGeofence
          ? `Jarak ke ${targetLabel}: ${geofence.formattedDistance} (batas ${geofence.pool.radiusMeters} m) · Menunggu verifikasi admin`
          : 'Wajah terdeteksi · Menunggu verifikasi admin',
        mirrorHorizontal: true,
        fileNamePrefix: TEXT.prefix,
      });
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = result.previewUrl;
      setCaptured(result);
    } catch (err) {
      setCameraError(err.message || 'Gagal mengambil foto absen.');
    } finally {
      setCapturing(false);
    }
  };

  const handleRetake = () => {
    clearCaptured();
    setSubmitError('');
    setFaceStatus({ ok: false, message: 'Posisikan kembali wajah Anda di dalam bingkai oval.' });
  };

  const handleConfirmSubmit = async () => {
    if (!captured || isGeofenceBlocked || submitting) return;
    const payload = {
      ...captured,
      mode,
      coords: coords ? { lat: coords.lat, lng: coords.lng, accuracy: coords.accuracy } : null,
      // Hanya "ada satu wajah di bingkai", BUKAN bukti wajah ini milik driver.
      // Pencocokan dengan foto profil dilakukan admin (status awal PENDING_ADMIN).
      faceDetected: true,
      verificationStatus: 'PENDING_ADMIN',
      syncedToServer: false,
      detectorMode: detectorKindRef.current,
      pickupWithoutPin,
      geofence: showGeofence
        ? {
            target: isPickup ? 'PICKUP' : 'POOL',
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
    // Serahkan previewUrl ke parent SEBELUM menunggu: parent bisa menutup pop-up (yang membersihkan
    // previewUrlRef) sebelum baris setelah await sempat berjalan.
    const ownedUrl = previewUrlRef.current;
    previewUrlRef.current = null;
    try {
      // Parent mengirim ke server. Ditolak (mis. di luar radius menurut server) → pop-up tetap terbuka.
      await onConfirm?.(payload);
      stopCamera();
      setCaptured(null);
    } catch (err) {
      previewUrlRef.current = ownedUrl; // gagal: foto tetap milik pop-up supaya bisa dikirim ulang
      setSubmitError(err?.message || 'Gagal mengirim absen. Coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={TEXT.title}
    >
      <div className="flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-[26px] border border-slate-200/80 bg-white text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
        {/* Header pop-up */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-3.5 dark:border-slate-800">
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wide text-brand-700 uppercase dark:text-brand-400">
              {TEXT.eyebrow}
            </p>
            <h2 className="truncate text-base font-extrabold text-slate-900 dark:text-white">
              {TEXT.title}
              {orderCode ? ` · #${orderCode}` : ''}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Konten scrollable */}
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
          {/* Pelanggan tidak memasang pin: lokasi absen mulai tidak bisa dicek otomatis */}
          {pickupWithoutPin && (
            <div role="status" className="flex items-start gap-2 rounded-2xl border border-amber-400/50 bg-amber-50 p-3.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                <span className="font-bold">Pelanggan tidak memasang pin lokasi.</span> Jarak ke titik jemput tidak bisa
                dicek otomatis; koordinat Anda tetap dicatat dan dicek admin.
              </p>
            </div>
          )}

          {poolLoading && (
            <div role="status" className="rounded-2xl border border-amber-500/40 bg-amber-50 p-3.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
              Memuat titik pool dari server…
            </div>
          )}

          {/* Panel geofencing: titik jemput (absen mulai) atau pool (absen pulang) */}
          {showGeofence && !poolLoading && (
            <div
              role="status"
              className={`space-y-2.5 rounded-2xl border p-3.5 text-xs ${
                geofence.withinRadius
                  ? 'border-brand-500/40 bg-brand-50 text-brand-900 dark:bg-brand-950/50 dark:text-brand-100'
                  : 'border-red-500/40 bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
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
                        ? `Jarak ke ${targetLabel}: ${geofence.formattedDistance} (batas maksimal ${geofence.pool.radiusMeters} m)`
                        : `Aktifkan GPS untuk mengecek radius ${geofence.pool.radiusMeters} m dari ${targetLabel}.`}
                    </p>
                  </div>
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
                    {isPickup ? 'Arahkan ke Titik Jemput' : 'Arahkan ke Pool'}
                  </a>
                )}
                {import.meta.env.DEV && onSimulateTarget && (
                  <button
                    type="button"
                    onClick={() => onSimulateTarget(geofence.pool)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-brand-700 dark:hover:bg-brand-600"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    {isSimulated ? 'Pakai GPS Asli' : `Uji di ${targetLabel} (Dev)`}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Area Kamera Live atau Hasil Pratinjau Foto */}
          {captured ? (
            <div className="space-y-2.5">
              {/* Driver hanya melihat foto absennya sendiri. Pembandingan dengan foto profil hanya di panel admin. */}
              <div className="relative aspect-[3/4] w-full overflow-hidden rounded-2xl border border-brand-500/50 bg-slate-950">
                <img src={captured.previewUrl} alt="Hasil foto absen wajah" className="h-full w-full object-cover" />
                <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-slate-950/80 px-2.5 py-1 text-[11px] font-bold text-white">
                  <ShieldCheck className="h-3.5 w-3.5" /> Foto absen siap dikirim
                </span>
              </div>
              <p className="text-center text-xs text-slate-500 tabular-nums dark:text-slate-400">
                Watermark tercetak · {Math.max(1, Math.round(captured.size / 1024))} KB
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="relative aspect-[3/4] w-full overflow-hidden rounded-2xl bg-slate-950">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`h-full w-full -scale-x-100 object-cover ${cameraState === 'ready' ? 'opacity-100' : 'opacity-0'}`}
                />

                {/* Overlay bingkai panduan oval */}
                {cameraState === 'ready' && (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <div
                      className={`h-[64%] w-[62%] rounded-[50%] border-[3px] transition-colors duration-200 ${
                        faceStatus.ok
                          ? 'border-brand-400 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]'
                          : 'border-white/75 border-dashed shadow-[0_0_0_9999px_rgba(2,6,23,0.58)]'
                      }`}
                    />
                    <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-slate-950/75 px-2.5 py-1 text-[11px] font-semibold text-slate-200">
                      <ScanFace className="h-3.5 w-3.5 text-brand-400" />
                      {detectorModeLabel}
                    </div>
                    <div
                      className={`absolute right-3 bottom-3 left-3 rounded-xl px-3 py-2 text-center text-xs font-bold backdrop-blur-xs ${
                        faceStatus.ok
                          ? 'bg-brand-700/90 text-white'
                          : 'bg-slate-950/80 text-slate-100'
                      }`}
                    >
                      {faceStatus.message}
                    </div>
                  </div>
                )}

                {cameraState === 'starting' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300">
                    <Loader2 className="h-7 w-7 animate-spin text-brand-400" />
                    <p className="text-xs font-semibold">Menyalakan kamera depan…</p>
                  </div>
                )}

                {cameraState === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 p-5 text-center text-slate-200">
                    <AlertTriangle className="h-8 w-8 text-amber-400" />
                    <p className="text-sm font-bold">Kamera tidak dapat diakses</p>
                    <p className="text-xs text-slate-400">{cameraError}</p>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <LocateFixed className="h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-400" />
                  <span className="truncate tabular-nums">
                    {coords
                      ? `${Number(coords.lat).toFixed(5)}, ${Number(coords.lng).toFixed(5)}`
                      : 'Koordinat GPS belum terkunci'}
                  </span>
                </span>
                <span className="shrink-0 font-semibold text-slate-800 dark:text-white">{driverName}</span>
              </div>
            </div>
          )}
        </div>

        {/* Footer tombol aksi */}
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
                disabled={isGeofenceBlocked}
                loading={submitting}
                onClick={handleConfirmSubmit}
              >
                {!submitting && <CheckCircle2 className="h-4 w-4" />}
                {submitting ? 'Mengirim ke server…' : TEXT.confirm}
              </Button>
            </>
          ) : (
            <Button
              size="lg"
              className="min-h-12 w-full"
              loading={capturing}
              disabled={cameraState !== 'ready' || !faceStatus.ok || isGeofenceBlocked}
              onClick={handleCaptureFace}
            >
              {!capturing && <Camera className="h-4 w-4" />}
              {isGeofenceBlocked
                ? isPickup
                  ? 'Harus berada di titik jemput'
                  : 'Harus berada di area Pool'
                : !faceStatus.ok
                  ? 'Posisikan wajah di dalam oval'
                  : TEXT.capture}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export default FaceAttendanceModal;
