import React, { useEffect, useRef, useState, useCallback } from 'react';
import { getActiveDriversLocationsApi } from '../api/driverApi';
import { connectSocket } from '../../../lib/socket';
import L, { OSM_ATTRIBUTION, OSM_TILE_URL, escapeHtml } from '../utils/leaflet';
import { PALU_CENTER } from '../../customer/palu';

/**
 * Komponen Peta Leaflet + OpenStreetMap untuk Admin (Dev 3). Leaflet dari npm (utils/leaflet), bukan unpkg.
 * Menampilkan semua driver aktif & memperbarui posisi marker secara realtime via Socket.IO
 */
export function AdminDriverLiveMap({ defaultCenter = PALU_CENTER, defaultZoom = 12 }) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markersRef = useRef({});
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);

  const updateMapMarkers = useCallback((driverList) => {
    const map = mapInstanceRef.current;
    if (!map) return;

    driverList.forEach((driver) => {
      if (typeof driver.lat !== 'number' || typeof driver.lng !== 'number') return;

      const popupHtml = `
        <div style="font-family: sans-serif; font-size: 12px; min-width: 180px;">
          <div style="font-weight: bold; font-size: 13px; margin-bottom: 4px;">🚗 ${escapeHtml(driver.name)}</div>
          <div>No. HP: ${escapeHtml(driver.phone || '-')}</div>
          <div>Status: <strong>${driver.activeOrder ? 'Sedang Bertugas' : driver.isReady ? 'Siap Jalan' : 'Standby'}</strong></div>
          ${
            driver.activeOrder
              ? `<div style="margin-top: 6px; padding-top: 6px; border-top: 1px solid #ece2c6;">
                   <div>Order: <strong>#${escapeHtml(driver.activeOrder.orderCode)}</strong></div>
                   <div>Mobil: ${escapeHtml(driver.activeOrder.carName || '-')} (${escapeHtml(driver.activeOrder.plateNumber || '-')})</div>
                   <div>Pelanggan: ${escapeHtml(driver.activeOrder.customerName || '-')}</div>
                 </div>`
              : ''
          }
          <div style="margin-top: 4px; color: #6f6e5b; font-size: 11px;">
            Update: ${driver.lastLocationAt ? new Date(driver.lastLocationAt).toLocaleTimeString('id-ID') : 'Baru saja'}
          </div>
        </div>
      `;

      if (markersRef.current[driver.driverId]) {
        markersRef.current[driver.driverId]
          .setLatLng([driver.lat, driver.lng])
          .setPopupContent(popupHtml);
      } else {
        const marker = L.marker([driver.lat, driver.lng])
          .addTo(map)
          .bindPopup(popupHtml);
        markersRef.current[driver.driverId] = marker;
      }
    });
  }, []);

  const fetchInitialDrivers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getActiveDriversLocationsApi();
      const list = res.data || [];
      setDrivers(list);
      updateMapMarkers(list);
    } catch {
      // Abaikan jika belum login sebagai ADMIN
    } finally {
      setLoading(false);
    }
  }, [updateMapMarkers]);

  useEffect(() => {
    if (mapContainerRef.current && !mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current).setView(defaultCenter, defaultZoom);
      L.tileLayer(OSM_TILE_URL, { attribution: OSM_ATTRIBUTION, maxZoom: 19 }).addTo(map);
      mapInstanceRef.current = map;
    }
    fetchInitialDrivers();

    // Lepas peta saat halaman ditinggalkan supaya tidak bocor memori / bentrok saat dibuka lagi.
    const removeMap = () => {
      mapInstanceRef.current?.remove();
      mapInstanceRef.current = null;
      markersRef.current = {};
    };

    const socket = connectSocket();
    if (socket) {
      const handleLocationUpdate = (payload) => {
        setDrivers((prev) => {
          const exists = prev.some((d) => d.driverId === payload.driverId);
          const next = exists
            ? prev.map((d) =>
                d.driverId === payload.driverId
                  ? { ...d, lat: payload.lat, lng: payload.lng, lastLocationAt: payload.timestamp }
                  : d
              )
            : [
                ...prev,
                {
                  driverId: payload.driverId,
                  name: `Driver #${payload.driverId}`,
                  isReady: true,
                  lat: payload.lat,
                  lng: payload.lng,
                  lastLocationAt: payload.timestamp,
                },
              ];
          updateMapMarkers(next);
          return next;
        });
      };

      socket.on('driver:location:update', handleLocationUpdate);
      return () => {
        socket.off('driver:location:update', handleLocationUpdate);
        removeMap();
      };
    }

    return () => {
      removeMap();
    };
  }, [defaultCenter, defaultZoom, fetchInitialDrivers, updateMapMarkers]);

  return (
    <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
      <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            🗺️ Peta Lokasi Live Driver (Realtime)
          </h3>
          <p className="text-xs text-slate-500">
            Menampilkan {drivers.filter((d) => d.lat !== null).length} driver dengan titik GPS aktif
          </p>
        </div>
        <button
          type="button"
          onClick={fetchInitialDrivers}
          className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 text-xs font-semibold"
        >
          {loading ? 'Memuat...' : 'Segarkan'}
        </button>
      </div>

      <div
        ref={mapContainerRef}
        style={{ height: '420px', width: '100%' }}
        className="z-0 bg-slate-100"
      />
    </div>
  );
}

export default AdminDriverLiveMap;
