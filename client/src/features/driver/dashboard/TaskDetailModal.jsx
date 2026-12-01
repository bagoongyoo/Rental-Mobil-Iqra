// Modal rincian tugas driver.
// Data & handler berasal dari DriverDashboardPage (prop `vm`).
import { useTranslation } from 'react-i18next';
import { Check, Clock, MapPin, Navigation, Phone, Play, UserRound } from 'lucide-react';
import { Badge, Button, Modal } from '../../../components/ui';
import { formatDateTime } from '../../../lib/format';
import { STATUS_TONE, extractPickupMeta, buildPickupMapsUrl } from './helpers';

export function TaskDetailModal({ vm }) {
  const { t } = useTranslation();
  const { actionLoading, handleCompleteTask, handleStartTask, isOnline, permissionStatus, selectedTask, setSelectedTask } = vm;
  return (
    <>
      <Modal
        open={Boolean(selectedTask)}
        onClose={() => setSelectedTask(null)}
        title={selectedTask ? t('driver.modal.title', { code: selectedTask.orderCode }) : ''}
        footer={
          selectedTask && (
            <>
              {selectedTask.status === 'CONFIRMED' && (
                <Button
                  className="flex-1"
                  disabled={actionLoading || !isOnline || permissionStatus === 'denied'}
                  onClick={() => handleStartTask(selectedTask)}
                >
                  <Play className="h-4 w-4 fill-current" /> {t('driver.tasks.start')}
                </Button>
              )}
              {selectedTask.status === 'ONGOING' && (
                <Button
                  className="flex-1"
                  disabled={actionLoading || !isOnline}
                  onClick={() => handleCompleteTask(selectedTask)}
                >
                  <Check className="h-4 w-4" /> {t('driver.modal.markDone')}
                </Button>
              )}
              <Button
                variant="secondary"
                className={selectedTask.status === 'CONFIRMED' || selectedTask.status === 'ONGOING' ? '' : 'flex-1'}
                onClick={() => setSelectedTask(null)}
              >
                {t('common.close')}
              </Button>
            </>
          )
        }
      >
        {selectedTask && (
          <div className="space-y-3 text-sm">
            <Badge tone={STATUS_TONE[selectedTask.status] || 'slate'}>
              {t(`status.${selectedTask.status}`, selectedTask.status)}
            </Badge>
            <dl className="space-y-1.5 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              {[
                [t('driver.modal.car'), selectedTask.carType?.name || '-'],
                [t('driver.modal.plate'), selectedTask.carUnit?.plateNumber || '-'],
                [t('driver.modal.colorYear'), `${selectedTask.carUnit?.color || '-'} / ${selectedTask.carUnit?.year || '-'}`],
                [
                  t('driver.modal.package'),
                  `${t(`package.${selectedTask.packageType}`, selectedTask.packageType)} · ${t(`service.${selectedTask.serviceType}`, selectedTask.serviceType)}`,
                ],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="text-right font-semibold text-slate-900 dark:text-white">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <p className="flex items-center gap-2">
                <UserRound className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="font-semibold text-slate-900 dark:text-white">{selectedTask.customer?.name || '-'}</span>
              </p>
              <p className="flex items-center gap-2 tabular-nums">
                <Phone className="h-4 w-4 shrink-0 text-slate-400" />
                {selectedTask.customer?.phone ? (
                  <a
                    href={`tel:${selectedTask.customer.phone}`}
                    className="font-semibold text-brand-700 dark:text-brand-400"
                  >
                    {selectedTask.customer.phone}
                  </a>
                ) : (
                  '-'
                )}
              </p>
              <p className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <span>
                  <span className="font-semibold text-slate-900 dark:text-white">{selectedTask.pickupCity}:</span>{' '}
                  {selectedTask.pickupAddress}
                </span>
              </p>
              <p className="flex items-center gap-2 tabular-nums">
                <Clock className="h-4 w-4 shrink-0 text-slate-400" />
                {formatDateTime(selectedTask.startTime)} {t('driver.tasks.until')} {formatDateTime(selectedTask.endTime)}
              </p>
              {extractPickupMeta(selectedTask).cleanNotes && (
                <p className="border-t border-slate-200 pt-2 dark:border-slate-700">
                  <span className="text-slate-500">{t('driver.modal.notes')}:</span>{' '}
                  {extractPickupMeta(selectedTask).cleanNotes}
                </p>
              )}
            </div>
            <Button
              as="a"
              href={buildPickupMapsUrl(selectedTask)}
              target="_blank"
              rel="noreferrer"
              variant="secondary"
              size="sm"
              className="w-full"
            >
              <Navigation className="h-4 w-4" /> {t('driver.tasks.openMaps')}
            </Button>
          </div>
        )}
      </Modal>
    </>
  );
}
