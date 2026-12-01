// 4 foto kondisi mobil per pesanan aktif: pilih, kompres otomatis (maks 1 MB), hapus, unggah,
// dan muat foto yang sudah tersimpan di server. Dipindah apa adanya dari DriverDashboardPage.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  MAX_CONDITION_PHOTO_BYTES,
  compressImageUnderLimit,
  fetchAuthorizedAsset,
  getDriverConditionPhotosApi,
  uploadDriverConditionPhotosApi,
} from '../api/driverApi';
import { PHOTO_SLOTS, createEmptySlots, formatBytes, sanitizeUiError } from '../dashboard/helpers';

export function useConditionPhotos({ activeTasksPool, verifyConnectionBeforeAction }) {
  const { t } = useTranslation();

  // Foto kondisi mobil disimpan per orderId
  const [conditionOrderId, setConditionOrderId] = useState(null);
  const [slotsByOrder, setSlotsByOrder] = useState({});
  const [notesByOrder, setNotesByOrder] = useState({});
  const [savedMetaByOrder, setSavedMetaByOrder] = useState({});
  const [loadingConditionOrderId, setLoadingConditionOrderId] = useState(null);
  const [compressingSlot, setCompressingSlot] = useState(null);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [photoFeedback, setPhotoFeedback] = useState(null);

  const fileInputRefs = useRef({});
  const slotsByOrderRef = useRef(slotsByOrder);
  slotsByOrderRef.current = slotsByOrder;

  // Cleanup seluruh ObjectURL saat unmount
  useEffect(() => {
    return () => {
      Object.values(slotsByOrderRef.current).forEach((orderSlots) => {
        Object.values(orderSlots || {}).forEach((entry) => {
          if (entry?.previewUrl) URL.revokeObjectURL(entry.previewUrl);
        });
      });
    };
  }, []);

  // Pilih pesanan untuk foto kondisi: pertahankan pilihan, kalau tidak ada pakai yang berjalan, lalu yang dikonfirmasi.
  useEffect(() => {
    setConditionOrderId((prevId) => {
      if (prevId && activeTasksPool.some((o) => o.id === prevId)) return prevId;
      const ongoing = activeTasksPool.find((o) => o.status === 'ONGOING');
      if (ongoing) return ongoing.id;
      const confirmed = activeTasksPool.find((o) => o.status === 'CONFIRMED');
      return confirmed ? confirmed.id : null;
    });
  }, [activeTasksPool]);

  const activeConditionOrder =
    activeTasksPool.find((o) => o.id === Number(conditionOrderId)) || activeTasksPool[0] || null;

  useEffect(() => {
    const orderId = activeConditionOrder?.id;
    if (!orderId) return undefined;
    if (savedMetaByOrder[orderId] !== undefined) return undefined;

    let cancelled = false;
    setLoadingConditionOrderId(orderId);

    getDriverConditionPhotosApi(orderId)
      .then(async (res) => {
        if (cancelled) return;
        const meta = res?.data;
        setSavedMetaByOrder((prev) => ({ ...prev, [orderId]: meta || { uploaded: false } }));

        if (meta?.uploaded && meta.photos) {
          setNotesByOrder((prev) => ({
            ...prev,
            [orderId]: prev[orderId] !== undefined ? prev[orderId] : meta.notes || '',
          }));

          const loadedSlots = {};
          await Promise.all(
            PHOTO_SLOTS.map(async (slot) => {
              const info = meta.photos[slot.key];
              if (!info) return;
              const asset = await fetchAuthorizedAsset(`/drivers/me/tasks/${orderId}/condition-photos/${slot.key}`);
              if (!cancelled && asset?.blob) {
                const fileFromServer = new File([asset.blob], info.fileName || `${slot.key}.webp`, {
                  type: asset.blob.type || 'image/webp',
                });
                loadedSlots[slot.key] = {
                  file: fileFromServer,
                  previewUrl: asset.previewUrl,
                  size: info.size || asset.blob.size,
                  isOverLimit: (info.size || asset.blob.size) > MAX_CONDITION_PHOTO_BYTES,
                  isSavedOnServer: true,
                };
              } else if (asset?.previewUrl) {
                URL.revokeObjectURL(asset.previewUrl);
              }
            })
          );

          if (!cancelled && Object.keys(loadedSlots).length > 0) {
            setSlotsByOrder((prev) => {
              const existing = prev[orderId] || createEmptySlots();
              const merged = { ...existing };
              PHOTO_SLOTS.forEach((slot) => {
                if (!merged[slot.key] && loadedSlots[slot.key]) merged[slot.key] = loadedSlots[slot.key];
                else if (loadedSlots[slot.key]?.previewUrl) URL.revokeObjectURL(loadedSlots[slot.key].previewUrl);
              });
              return { ...prev, [orderId]: merged };
            });
          }
        }
      })
      .catch(() => {
        if (!cancelled) setSavedMetaByOrder((prev) => ({ ...prev, [orderId]: { uploaded: false } }));
      })
      .finally(() => {
        if (!cancelled) setLoadingConditionOrderId(null);
      });

    return () => {
      cancelled = true;
    };
  }, [activeConditionOrder?.id, savedMetaByOrder]);

  /** Muat ulang metadata foto pesanan aktif dari server (tombol segarkan). */
  const reloadSavedPhotos = () => {
    if (!activeConditionOrder?.id) return;
    setSavedMetaByOrder((prev) => {
      const next = { ...prev };
      delete next[activeConditionOrder.id];
      return next;
    });
  };

  const currentOrderSlots = (activeConditionOrder?.id && slotsByOrder[activeConditionOrder.id]) || createEmptySlots();
  const currentConditionNote = (activeConditionOrder?.id && notesByOrder[activeConditionOrder.id]) || '';

  const handleSelectPhoto = (slotKey, event) => {
    const orderId = activeConditionOrder?.id;
    const file = event.target.files?.[0];
    if (!file || !orderId) return;

    setPhotoFeedback(null);
    if (!file.type.startsWith('image/')) {
      setPhotoFeedback({ type: 'error', text: t('driver.msg.badFormat') });
      event.target.value = '';
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setSlotsByOrder((prev) => {
      const orderSlots = prev[orderId] || createEmptySlots();
      if (orderSlots[slotKey]?.previewUrl) URL.revokeObjectURL(orderSlots[slotKey].previewUrl);
      return {
        ...prev,
        [orderId]: {
          ...orderSlots,
          [slotKey]: { file, previewUrl, size: file.size, isOverLimit: file.size > MAX_CONDITION_PHOTO_BYTES, isSavedOnServer: false },
        },
      };
    });
    event.target.value = '';
  };

  const handleRemovePhoto = (slotKey) => {
    const orderId = activeConditionOrder?.id;
    if (!orderId) return;
    setPhotoFeedback(null);
    setSlotsByOrder((prev) => {
      const orderSlots = prev[orderId] || createEmptySlots();
      if (orderSlots[slotKey]?.previewUrl) URL.revokeObjectURL(orderSlots[slotKey].previewUrl);
      return { ...prev, [orderId]: { ...orderSlots, [slotKey]: null } };
    });
  };

  const handleAutoCompressSlot = async (slotKey) => {
    const orderId = activeConditionOrder?.id;
    const currentSlot = currentOrderSlots[slotKey];
    if (!orderId || !currentSlot?.file) return;

    setPhotoFeedback(null);
    setCompressingSlot(slotKey);
    try {
      const compressedFile = await compressImageUnderLimit(currentSlot.file, MAX_CONDITION_PHOTO_BYTES);
      const nextPreviewUrl = URL.createObjectURL(compressedFile);

      setSlotsByOrder((prev) => {
        const orderSlots = prev[orderId] || createEmptySlots();
        if (orderSlots[slotKey]?.previewUrl) URL.revokeObjectURL(orderSlots[slotKey].previewUrl);
        return {
          ...prev,
          [orderId]: {
            ...orderSlots,
            [slotKey]: {
              file: compressedFile,
              previewUrl: nextPreviewUrl,
              size: compressedFile.size,
              isOverLimit: compressedFile.size > MAX_CONDITION_PHOTO_BYTES,
              isSavedOnServer: false,
            },
          },
        };
      });

      setPhotoFeedback({ type: 'success', text: t('driver.msg.compressed', { size: formatBytes(compressedFile.size) }) });
    } catch (err) {
      setPhotoFeedback({ type: 'error', text: err.message || t('driver.msg.compressFail') });
    } finally {
      setCompressingSlot(null);
    }
  };

  const validPhotosCount = PHOTO_SLOTS.filter(
    (s) => currentOrderSlots[s.key]?.file && !currentOrderSlots[s.key]?.isOverLimit
  ).length;
  const hasAnyOverLimitPhoto = PHOTO_SLOTS.some((s) => currentOrderSlots[s.key]?.isOverLimit);
  const canSubmitPhotos = Boolean(activeConditionOrder) && validPhotosCount === 4 && !hasAnyOverLimitPhoto && !uploadingPhotos;

  const handleUploadConditionPhotos = async (e) => {
    e.preventDefault();
    if (!activeConditionOrder || !canSubmitPhotos) return;

    const orderId = activeConditionOrder.id;
    setPhotoFeedback(null);
    const online = await verifyConnectionBeforeAction();
    if (!online) {
      setPhotoFeedback({ type: 'error', text: t('driver.msg.offlineUpload') });
      return;
    }

    setUploadingPhotos(true);
    try {
      const formData = new FormData();
      PHOTO_SLOTS.forEach((slot) => {
        const entry = currentOrderSlots[slot.key];
        if (entry?.file) formData.append(slot.formField, entry.file);
      });
      if (currentConditionNote.trim()) formData.append('notes', currentConditionNote.trim());

      const res = await uploadDriverConditionPhotosApi(orderId, formData);
      const savedMeta = res?.data;

      setSavedMetaByOrder((prev) => ({ ...prev, [orderId]: savedMeta || { uploaded: true } }));
      setSlotsByOrder((prev) => {
        const orderSlots = prev[orderId] || createEmptySlots();
        const updatedSlots = { ...orderSlots };
        PHOTO_SLOTS.forEach((slot) => {
          if (updatedSlots[slot.key]) {
            updatedSlots[slot.key] = {
              ...updatedSlots[slot.key],
              size: savedMeta?.photos?.[slot.key]?.size || updatedSlots[slot.key].size,
              isSavedOnServer: true,
            };
          }
        });
        return { ...prev, [orderId]: updatedSlots };
      });

      setPhotoFeedback({ type: 'success', text: t('driver.msg.uploaded', { code: activeConditionOrder.orderCode }) });
    } catch (err) {
      setPhotoFeedback({ type: 'error', text: sanitizeUiError(err.message, t('driver.msg.uploadFail')) });
    } finally {
      setUploadingPhotos(false);
    }
  };

  const currentSavedMeta = activeConditionOrder?.id ? savedMetaByOrder[activeConditionOrder.id] : null;

  return {
    activeConditionOrder,
    setConditionOrderId,
    slotsByOrder,
    setNotesByOrder,
    loadingConditionOrderId,
    compressingSlot,
    uploadingPhotos,
    photoFeedback,
    fileInputRefs,
    currentOrderSlots,
    currentConditionNote,
    currentSavedMeta,
    validPhotosCount,
    canSubmitPhotos,
    reloadSavedPhotos,
    handleSelectPhoto,
    handleRemovePhoto,
    handleAutoCompressSlot,
    handleUploadConditionPhotos,
  };
}
