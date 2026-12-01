// Tab "Foto kondisi": 4 foto wajib kondisi mobil saat serah terima.
// Data & handler berasal dari DriverDashboardPage (prop `vm`).
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Camera, ImagePlus, Sparkles, Trash2, Upload } from 'lucide-react';
import { Badge, Button, EmptyState, Select } from '../../../components/ui';
import { PHOTO_SLOTS, formatBytes } from './helpers';
import { Notice } from './Notice';

export function ConditionPhotosPanel({ vm }) {
  const { t } = useTranslation();
  const { activeConditionOrder, activeTasksPool, compressingSlot, currentConditionNote, currentOrderSlots, currentSavedMeta, fileInputRefs, handleAutoCompressSlot, handleManualRefresh, handleRemovePhoto, handleSelectPhoto, handleUploadConditionPhotos, loading, loadingConditionOrderId, photoFeedback, setConditionOrderId, setMainTab, setNotesByOrder, slotName, uploadingPhotos, validPhotosCount } = vm;
  return (
    <>
            /* Tampilan Penuh Unggah 4 Foto Kondisi Mobil (maks 1 MB per foto) */
            <section aria-label={t('driver.photos.title')} className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <Button variant="secondary" size="sm" onClick={() => setMainTab('gps')}>
                  <ArrowLeft className="h-4 w-4" /> {t('driver.tabs.gps')}
                </Button>
                <Badge tone={validPhotosCount === 4 ? 'brand' : 'slate'} className="tabular-nums">
                  {t('driver.photos.count', { n: validPhotosCount })}
                </Badge>
              </div>

              {!activeConditionOrder ? (
                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40">
                  <EmptyState
                    icon={Camera}
                    title={t('driver.photos.noOrderTitle')}
                    action={
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => setMainTab('gps')}>
                          {t('driver.photos.seeTasks')}
                        </Button>
                        <Button size="sm" variant="secondary" onClick={handleManualRefresh}>
                          {t('driver.photos.reload')}
                        </Button>
                      </div>
                    }
                  >
                    {t('driver.photos.noOrderText')}
                  </EmptyState>
                </div>
              ) : (
                <form onSubmit={handleUploadConditionPhotos} className="space-y-4">
                  <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-3.5 dark:border-slate-800 dark:bg-slate-800/60">
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                        {t('driver.photos.title')}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{t('driver.photos.subtitle')}</p>
                    </div>

                    <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-900">
                      <div
                        className="h-full bg-brand-600 transition-all duration-300"
                        style={{ width: `${(validPhotosCount / 4) * 100}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {t('driver.photos.activeOrder')}
                          {currentSavedMeta?.uploaded && (
                            <span className="font-semibold text-brand-700 dark:text-brand-400">
                              {' · '}
                              {t('driver.photos.savedOnServer')}
                            </span>
                          )}
                        </p>
                        <p className="truncate font-semibold text-slate-900 dark:text-white">
                          #{activeConditionOrder.orderCode} ·{' '}
                          {activeConditionOrder.carType?.name || t('driver.tasks.unitFallback')} (
                          {activeConditionOrder.carUnit?.plateNumber || '-'})
                        </p>
                      </div>
                      {activeTasksPool.length > 1 && (
                        <Select
                          size="sm"
                          align="right"
                          className="w-40"
                          aria-label={t('driver.photos.chooseOrder')}
                          value={activeConditionOrder.id}
                          onChange={(v) => setConditionOrderId(Number(v))}
                          options={activeTasksPool.map((ord) => ({ value: ord.id, label: `#${ord.orderCode}` }))}
                        />
                      )}
                    </div>
                  </div>

                  {loadingConditionOrderId === activeConditionOrder.id && (
                    <p className="text-center text-sm text-slate-500">{t('driver.photos.checking')}</p>
                  )}
                  {photoFeedback && <Notice type={photoFeedback.type}>{photoFeedback.text}</Notice>}

                  {/* 4 slot foto wajib */}
                  <div className="grid grid-cols-2 gap-3">
                    {PHOTO_SLOTS.map((slot) => {
                      const entry = currentOrderSlots[slot.key];
                      const isCompressing = compressingSlot === slot.key;
                      return (
                        <div
                          key={slot.key}
                          data-guard-anchor
                          className={`relative flex flex-col gap-2.5 rounded-2xl border p-3 ${
                            entry?.isOverLimit
                              ? 'border-red-500 bg-red-50/30 dark:bg-red-950/20'
                              : entry
                                ? 'border-brand-500 bg-brand-50/20 dark:bg-brand-950/20'
                                : 'border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/50'
                          }`}
                        >
                          <input
                            ref={(el) => {
                              fileInputRefs.current[slot.key] = el;
                            }}
                            type="file"
                            accept="image/*"
                            capture="environment"
                            onChange={(e) => handleSelectPhoto(slot.key, e)}
                            className="sr-only"
                            id={`driver-photo-${slot.key}`}
                          />
                          <input
                            data-guard-proxy
                            data-guard-message={
                              entry?.isOverLimit
                                ? t('driver.photos.tooBig', { name: slotName(slot.key) })
                                : t('driver.photos.required', { name: slotName(slot.key) })
                            }
                            required
                            tabIndex={-1}
                            aria-hidden="true"
                            value={entry?.file && !entry.isOverLimit ? '1' : ''}
                            onChange={() => {}}
                            className="pointer-events-none absolute bottom-0 left-4 h-px w-px opacity-0"
                          />

                          {!entry ? (
                            <button
                              type="button"
                              onClick={() => fileInputRefs.current[slot.key]?.click()}
                              className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white text-center text-slate-500 transition hover:border-brand-400 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-900/70 dark:hover:text-brand-300"
                            >
                              <ImagePlus className="h-5 w-5" />
                              <span className="text-xs font-semibold">{t('driver.photos.take')}</span>
                              <span className="text-[11px]">{t('driver.photos.max')}</span>
                            </button>
                          ) : (
                            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-slate-900">
                              <img
                                src={entry.previewUrl}
                                alt={slotName(slot.key)}
                                className="h-full w-full object-cover"
                              />
                              <span
                                className={`absolute top-1.5 left-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                                  entry.isOverLimit ? 'bg-red-600 text-white' : 'bg-white/90 text-slate-900'
                                }`}
                              >
                                {formatBytes(entry.size)}
                              </span>
                              {entry.isSavedOnServer && !entry.isOverLimit && (
                                <span className="absolute bottom-1.5 left-1.5 rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                  {t('driver.photos.saved')}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRemovePhoto(slot.key)}
                                aria-label={t('driver.photos.remove', { name: slotName(slot.key) })}
                                className="absolute top-1 right-1 grid h-11 w-11 place-items-center rounded-full bg-slate-950/75 text-white hover:bg-slate-950"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          )}

                          <div>
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                              {slotName(slot.key)}
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {t(`driver.photos.slot.${slot.key}.hint`)}
                            </p>
                          </div>

                          {entry?.isOverLimit ? (
                            <div className="space-y-1.5">
                              <p className="text-xs font-semibold text-red-600 tabular-nums">
                                {t('driver.photos.overLimit', { size: formatBytes(entry.size) })}
                              </p>
                              <Button
                                type="button"
                                size="sm"
                                variant="soft"
                                className="min-h-11 w-full"
                                loading={isCompressing}
                                onClick={() => handleAutoCompressSlot(slot.key)}
                              >
                                {!isCompressing && <Sparkles className="h-4 w-4" />}
                                {isCompressing ? t('driver.photos.compressing') : t('driver.photos.compress')}
                              </Button>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              className="min-h-11 w-full"
                              onClick={() => fileInputRefs.current[slot.key]?.click()}
                            >
                              {entry ? t('driver.photos.replace') : t('driver.photos.upload')}
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-3.5 dark:border-slate-800 dark:bg-slate-800/60">
                    <label className="block">
                      <span className="field-label">{t('driver.photos.notesLabel')}</span>
                      <input
                        className="input"
                        value={currentConditionNote}
                        onChange={(e) =>
                          setNotesByOrder((prev) => ({ ...prev, [activeConditionOrder.id]: e.target.value }))
                        }
                        placeholder={t('driver.photos.notesPlaceholder')}
                        maxLength={500}
                      />
                    </label>
                    <Button type="submit" size="lg" className="w-full" loading={uploadingPhotos}>
                      {!uploadingPhotos && <Upload className="h-4 w-4" />}
                      {uploadingPhotos
                        ? t('driver.photos.uploading')
                        : currentSavedMeta?.uploaded
                          ? t('driver.photos.update')
                          : t('driver.photos.submit')}
                    </Button>
                  </div>
                </form>
              )}
            </section>
    </>
  );
}
