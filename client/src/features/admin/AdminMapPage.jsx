// Peta lokasi driver: komponen peta dari Dev 3, dipusatkan ke Palu.
import { useTranslation } from 'react-i18next';
import { AdminDriverLiveMap } from '../driver';
import { PageHeader } from './ui';
import { PALU_CENTER } from '../customer/palu';

export function AdminMapPage() {
  const { t } = useTranslation();
  return (
    <div>
      <PageHeader title={t('admin.nav.map')} subtitle={t('admin.mapHint')} />
      <AdminDriverLiveMap defaultCenter={PALU_CENTER} defaultZoom={13} />
    </div>
  );
}
