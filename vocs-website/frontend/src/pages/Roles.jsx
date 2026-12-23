import { useLanguage } from '../context/LanguageContext';

export default function Roles() {
  const { t, lang } = useLanguage();
  const isThai = lang === 'TH';

  // Aligned 1:1 with the 4 system roles (admin, engineer, operator, viewer) and App.jsx RBAC guards
  const rolesData = [
    {
      code: 'AD',
      roleKey: 'admin',
      name: isThai ? 'ผู้ดูแลระบบ (Admin)' : 'Administrator (admin)',
      desc: isThai
        ? 'สิทธิ์ควบคุมเต็มรูปแบบทุกโมดูล รวมถึงการตั้งค่าระบบและจัดการบัญชีผู้ใช้'
        : 'Full access to all routes including System Settings and user management.',
      bg: 'bg-[#dbe1ff] text-[#004ac6]',
      perms: {
        dashboard: 'Full',
        kiosk: 'Full',
        alerts: 'Full',
        history: 'Full',
        devices: 'Full',
        settings: 'Full',
      },
    },
    {
      code: 'EN',
      roleKey: 'engineer',
      name: isThai ? 'วิศวกรกระบวนการ (Engineer)' : 'Process Engineer (engineer)',
      desc: isThai
        ? 'จัดการอุปกรณ์ OTA สอบเทียบเซนเซอร์ เก็บข้อมูลเทรน AI และดูแลการแจ้งเตือน'
        : 'Manages devices, OTA, sensor calibration, data collection, and live alerts.',
      bg: 'bg-[#d0e1fb] text-[#505f76]',
      perms: {
        dashboard: 'Full',
        kiosk: 'Full',
        alerts: 'Full',
        history: 'Full',
        devices: 'Full',
        settings: 'None',
      },
    },
    {
      code: 'OP',
      roleKey: 'operator',
      name: isThai ? 'พนักงานปฏิบัติการ (Operator)' : 'Line Operator (operator)',
      desc: isThai
        ? 'ใช้งานหน้าจอ Kiosk เร่งพัดลมกล่องตรวจวัด รับทราบเหตุฉุกเฉิน และดูรายงานย้อนหลัง'
        : 'Operates Kiosk, triggers sensor-box fan boost, acknowledges live alerts, and views reports.',
      bg: 'bg-[#e2e7ff] text-[#434655]',
      perms: {
        dashboard: 'View',
        kiosk: 'Full',
        alerts: 'Full',
        history: 'View',
        devices: 'None',
        settings: 'None',
      },
    },
    {
      code: 'VW',
      roleKey: 'viewer',
      name: isThai ? 'ผู้ตรวจสอบ / จป. (Viewer)' : 'Compliance Viewer (viewer)',
      desc: isThai
        ? 'สิทธิ์อ่านอย่างเดียวสำหรับดูแดชบอร์ด ประวัติย้อนหลัง และส่งออกรายงาน PCD'
        : 'Read-only access to Dashboard, History, Emissions Reports, and reference guides.',
      bg: 'bg-[#f2f3ff] text-[#131b2e]',
      perms: {
        dashboard: 'View',
        kiosk: 'None',
        alerts: 'None',
        history: 'View',
        devices: 'None',
        settings: 'None',
      },
    },
  ];

  const getPermBadge = (val) => {
    if (val === 'Full') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#2563eb]/10 text-[#004ac6] whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-[#004ac6] shrink-0" />
          {t('permFull')}
        </span>
      );
    }
    if (val === 'View') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#eaedff] text-[#505f76] whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-[#505f76] shrink-0" />
          {t('permView')}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#f2f3ff] text-[#737686] whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-[#c3c6d7] shrink-0" />
        {t('permNone')}
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-6 max-w-6xl mx-auto w-full">
      {/* Header matching Stitch */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-[#737686]">
            {t('accessControlTag')}
          </span>
          <span className="w-1 h-1 rounded-full bg-[#c3c6d7]" />
          <span className="text-[12px] font-medium text-[#737686]">
            {t('policyMatrixTag')}
          </span>
        </div>
        <h1 className="text-[24px] font-bold tracking-tight text-[#131b2e]">
          {t('rolesTitle')}
        </h1>
        <p className="text-[14px] text-[#434655]">
          {t('rolesSubtitle')}
        </p>
      </div>

      {/* Main Table Card matching Stitch */}
      <div
        className="bg-white rounded-3xl p-4 sm:p-6 shadow-sm border border-[#eaedff] overflow-hidden"
        style={{ boxShadow: 'rgba(15, 23, 42, 0.03) 0px 4px 20px -2px, rgba(15, 23, 42, 0.02) 0px 2px 6px -1px' }}
      >
        <div className="w-full overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px] table-auto">
            <thead>
              <tr className="bg-[#f2f3ff] text-[#737686] text-[11px] font-semibold uppercase tracking-wider">
                <th className="py-3 px-3 rounded-l-2xl">{t('roleNameCol')}</th>
                <th className="py-3 px-2.5 whitespace-nowrap">{t('dashboard')}</th>
                <th className="py-3 px-2.5 whitespace-nowrap">{t('kiosk')}</th>
                <th className="py-3 px-2.5 whitespace-nowrap">{t('alerts')}</th>
                <th className="py-3 px-2.5 whitespace-nowrap">{isThai ? 'ประวัติ/รายงาน' : 'History'}</th>
                <th className="py-3 px-2.5 whitespace-nowrap">{isThai ? 'อุปกรณ์/ซ่อม' : 'Devices'}</th>
                <th className="py-3 px-2.5 rounded-r-2xl whitespace-nowrap">{t('settings')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eaedff] text-[#131b2e]">
              {rolesData.map((r) => (
                <tr key={r.code} className="hover:bg-[#f2f3ff]/40 transition-colors">
                  <td className="py-3.5 px-3 min-w-[220px]">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-[11px] shrink-0 ${r.bg}`}>
                        {r.code}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-[#131b2e] leading-snug">{r.name}</div>
                        <div className="text-[11px] text-[#737686] leading-snug">{r.desc}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-2.5">{getPermBadge(r.perms.dashboard)}</td>
                  <td className="py-3.5 px-2.5">{getPermBadge(r.perms.kiosk)}</td>
                  <td className="py-3.5 px-2.5">{getPermBadge(r.perms.alerts)}</td>
                  <td className="py-3.5 px-2.5">{getPermBadge(r.perms.history)}</td>
                  <td className="py-3.5 px-2.5">{getPermBadge(r.perms.devices)}</td>
                  <td className="py-3.5 px-2.5">{getPermBadge(r.perms.settings)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
