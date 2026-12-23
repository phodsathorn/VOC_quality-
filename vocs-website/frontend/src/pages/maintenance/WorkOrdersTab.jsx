import React from 'react';
import { CheckCircle2, Play } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export default function WorkOrdersTab({
  workOrders,
  canManage = false,
  onUpdateStatus = null,
}) {
  const { t, isThai } = useLanguage();

  return (
    <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-xs border border-[#eaedff]">
      <div className="w-full overflow-x-auto">
        <table className="w-full text-left text-[14px]">
          <thead>
            <tr className="bg-[#f2f3ff] text-[#434655] text-[12px] uppercase tracking-wider font-medium">
              <th className="py-3 px-4 rounded-l-2xl">{t('title', 'Title')}</th>
              <th className="py-3 px-4">{t('assignee', 'Assignee')}</th>
              <th className="py-3 px-4">{t('dueDate', 'Due Date')}</th>
              <th className="py-3 px-4">{t('status', 'Status')}</th>
              <th className="py-3 px-4">{t('signedOffBy', 'Signed off by')}</th>
              <th className="py-3 px-4 text-right rounded-r-2xl">
                {isThai ? 'การจัดการ' : 'Actions'}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y-0 text-[#131b2e]">
            {workOrders.length === 0 ? (
              <tr>
                <td colSpan="6" className="py-8 text-center text-[#505f76]">
                  {t('noData', 'No work orders')}
                </td>
              </tr>
            ) : (
              workOrders.map((wo) => (
                <tr key={wo.id} className="hover:bg-[#f2f3ff]/40 transition-colors">
                  <td className="py-4 px-4 font-medium text-[#131b2e] rounded-l-2xl whitespace-nowrap">
                    <div className="flex flex-col">
                      <span className="font-semibold">{wo.title}</span>
                      <span className="text-[11px] font-mono text-[#505f76]">
                        {wo.id}{wo.priority ? ` • ${wo.priority}` : ''}
                      </span>
                    </div>
                  </td>
                  <td className="py-4 px-4 text-[#505f76] whitespace-nowrap">{wo.assignee}</td>
                  <td className="py-4 px-4 text-[#505f76] whitespace-nowrap">{wo.dueDate}</td>
                  <td className="py-4 px-4 whitespace-nowrap">
                    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${wo.statusColor}`}>
                      <span className="w-1.5 h-1.5 rounded-full bg-current" />
                      {wo.status}
                    </span>
                  </td>
                  <td className="py-4 px-4 text-[#505f76] font-medium whitespace-nowrap">
                    {wo.signedOffBy}
                  </td>
                  <td className="py-4 px-4 text-right rounded-r-2xl whitespace-nowrap">
                    {canManage && onUpdateStatus && wo.rawId && wo.rawStatus !== 'COMPLETED' ? (
                      <div className="inline-flex items-center gap-1.5">
                        {wo.rawStatus === 'OPEN' && (
                          <button
                            type="button"
                            onClick={() => onUpdateStatus(wo, 'IN_PROGRESS')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <Play size={12} />
                            <span>{isThai ? 'เริ่มทำ' : 'Start'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onUpdateStatus(wo, 'COMPLETED')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <CheckCircle2 size={12} />
                          <span>{isThai ? 'ปิดงาน' : 'Complete'}</span>
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-[#94a3b8]">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
