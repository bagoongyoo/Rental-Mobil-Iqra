import React, { useEffect, useRef, useState } from 'react';
import { getOrderTrackingApi } from '../api/driverApi';
import { connectSocket, joinOrderRoom, leaveOrderRoom } from '../../../lib/socket';
import L, { OSM_ATTRIBUTION, OSM_TILE_URL, escapeHtml } from '../utils/leaflet';

/**
 * Komponen Peta Leaflet untuk Pelanggan memantau posisi live driver pada ordernya (Dev 3).
 * Leaflet dari npm (utils/leaflet), bukan unpkg / window.L, jadi peta tampil walau halaman dibuka langsung.
 */
export function CustomerDriverMap({ orderId }) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);
  const driverNameRef = useRef('');
  const [tracking, setTracking] = useState(null);

  useEffect(() => {
    if (!orderId) return undefined;

    let isMounted = true;

    /** Buat peta + marker saat koordinat pertama ada (dari server atau socket), lalu cukup geser marker. */
    const showDriverAt = (lat, lng, { pan = false } = {}) => {
      if (!mapContainerRef.current || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
      if (!mapInstanceRef.current) {
        const map = L.map(mapContainerRef.current).setView([lat, lng], 14);
        L.tileLayer(OSM_TILE_URL, { attribution: OSM_ATTRIBUTION }).addTo(map);
        mapInstanceRef.current = map;
      }
      if (!markerRef.current) {
        markerRef.current = L.marker([lat, lng])
          .addTo(mapInstanceRef.current)
          .bindPopup(`Driver: ${escapeHtml(driverNameRef.current || '-')}`);
      } else {
        markerRef.current.setLatLng([lat, lng]);
        if (pan) mapInstanceRef.current.panTo([lat, lng]);
      }
    };

    async function init() {
      try {
        const res = await getOrderTrackingApi(orderId);
        if (!isMounted) return;
        setTracking(res.data);
        driverNameRef.current = res.data?.driver?.name || '';
        if (res.data?.driver?.lat != null && res.data?.driver?.lng != null) {
          showDriverAt(res.data.driver.lat, res.data.driver.lng);
        }
      } catch {
        // Abaikan jika order belum memiliki lokasi driver
      }
    }

    init();

    const removeMap = () => {
      mapInstanceRef.current?.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
    };

    const socket = connectSocket();
    if (socket) {
      joinOrderRoom(orderId);
      const handleUpdate = (payload) => {
        if (Number(payload.orderId) !== Number(orderId)) return;
        setTracking((prev) =>
          prev
            ? {
                ...prev,
                driver: {
                  ...prev.driver,
                  lat: payload.lat,
                  lng: payload.lng,
                  lastLocationAt: payload.timestamp,
                },
              }
            : { driver: { lat: payload.lat, lng: payload.lng, lastLocationAt: payload.timestamp } }
        );
        showDriverAt(Number(payload.lat), Number(payload.lng), { pan: true });
      };

      socket.on('driver:location:update', handleUpdate);
      return () => {
        isMounted = false;
        leaveOrderRoom(orderId);
        socket.off('driver:location:update', handleUpdate);
        removeMap();
      };
    }

    return () => {
      isMounted = false;
      removeMap();
    };
  }, [orderId]);

  return (
    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs">
        <div>
          <p className="font-bold text-slate-900 dark:text-white">
            📍 Posisi Live Driver: {tracking?.driver?.name || 'Menunggu Penugasan'}
          </p>
          <p className="text-slate-500">
            Plat Nomor: {tracking?.plateNumber || '-'} | Status: {tracking?.status || '-'}
          </p>
        </div>
      </div>
      <div className="relative">
        <div ref={mapContainerRef} style={{ height: '300px', width: '100%' }} className="bg-slate-100 dark:bg-slate-900" />
        {!tracking?.driver?.lat && (
          <p className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-xs text-slate-500">
            Menunggu lokasi driver…
          </p>
        )}
      </div>
    </div>
  );
}

export default CustomerDriverMap;
