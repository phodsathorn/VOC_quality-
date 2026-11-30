import React from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export default function GeneralTab({
  generalConfig,
  setGeneralConfig,
  setHasChanges,
}) {
  const { t, lang, setLang } = useLanguage();

  return (
    <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-xs border border-[#eaedff] flex flex-col gap-6">
      <div className="pb-4 border-b border-[#eaedff]">
        <h3 className="text-[18px] text-[#131b2e] font-semibold">
          {lang === 'TH' ? 'การตั้งค่าระบบทั่วไป' : t('generalConfigTitle', 'General System Configuration')}
        </h3>
        <p className="text-[13px] text-[#505f76] mt-0.5">
          {lang === 'TH'
            ? 'ตั้งค่าภูมิภาค ระยะเวลาเก็บข้อมูลโทรมาตร และเสียงแจ้งเตือนของระบบ'
            : t('generalConfigDesc', 'Regional settings, telemetry archive retention, and hardware alarm acoustics.')}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Language Selector (reactive to global LanguageContext) */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[13px] text-[#505f76] font-medium">
            {lang === 'TH' ? 'ภาษา (Language)' : t('language', 'Language')}
          </label>
          <select
            value={lang}
            onChange={(e) => {
              setLang(e.target.value);
              setHasChanges(true);
            }}
            className="w-full h-10 px-3 rounded-2xl bg-[#f2f3ff] text-[#131b2e] text-[13px] border border-[#eaedff] focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 cursor-pointer"
          >
            <option value="EN">English (US)</option>
            <option value="TH">ภาษาไทย (Thai)</option>
          </select>
        </div>

        {/* Timezone */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[13px] text-[#505f76] font-medium">
            {lang === 'TH' ? 'เขตเวลา (Timezone)' : t('timezone', 'Timezone')}
          </label>
          <select
            value={generalConfig.timezone}
            onChange={(e) => {
              setGeneralConfig({ ...generalConfig, timezone: e.target.value });
              setHasChanges(true);
            }}
            className="w-full h-10 px-3 rounded-2xl bg-[#f2f3ff] text-[#131b2e] text-[13px] border border-[#eaedff] focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 cursor-pointer"
          >
            <option value="Asia/Bangkok (UTC+07:00)">{lang === 'TH' ? 'เอเชีย/กรุงเทพฯ (UTC+07:00)' : 'Asia/Bangkok (UTC+07:00)'}</option>
            <option value="Asia/Singapore (UTC+08:00)">{lang === 'TH' ? 'เอเชีย/สิงคโปร์ (UTC+08:00)' : 'Asia/Singapore (UTC+08:00)'}</option>
            <option value="Europe/London (UTC+00:00)">{lang === 'TH' ? 'ยุโรป/ลอนดอน (UTC+00:00)' : 'Europe/London (UTC+00:00)'}</option>
          </select>
        </div>

        {/* Data Retention */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[13px] text-[#505f76] font-medium">
            {lang === 'TH' ? 'ระยะเวลาจัดเก็บข้อมูล' : t('dataRetention', 'Data retention')}
          </label>
          <select
            value={generalConfig.retention}
            onChange={(e) => {
              setGeneralConfig({ ...generalConfig, retention: e.target.value });
              setHasChanges(true);
            }}
            className="w-full h-10 px-3 rounded-2xl bg-[#f2f3ff] text-[#131b2e] text-[13px] border border-[#eaedff] focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 cursor-pointer"
          >
            <option value="30 days">{lang === 'TH' ? '30 วัน' : '30 days'}</option>
            <option value="90 days">{lang === 'TH' ? '90 วัน' : '90 days'}</option>
            <option value="180 days">{lang === 'TH' ? '180 วัน' : '180 days'}</option>
            <option value="365 days (1 Year)">{lang === 'TH' ? '365 วัน (1 ปี)' : '365 days (1 Year)'}</option>
            <option value="5 years (1,825 days)">{lang === 'TH' ? '5 ปี (1,825 วัน)' : '5 years (1,825 days)'}</option>
          </select>
        </div>

        {/* Alarm Tone */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[13px] text-[#505f76] font-medium">
            {lang === 'TH' ? 'รูปแบบเสียงแจ้งเตือน' : t('alarmTone', 'Alarm tone')}
          </label>
          <select
            value={generalConfig.alarmTone}
            onChange={(e) => {
              setGeneralConfig({ ...generalConfig, alarmTone: e.target.value });
              setHasChanges(true);
            }}
            className="w-full h-10 px-3 rounded-2xl bg-[#f2f3ff] text-[#131b2e] text-[13px] border border-[#eaedff] focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 cursor-pointer"
          >
            <option value="Industrial Siren Pulse">{lang === 'TH' ? 'ไซเรนอุตสาหกรรมเป็นจังหวะ' : 'Industrial Siren Pulse'}</option>
            <option value="Beep Standard">{lang === 'TH' ? 'เสียงบี๊ปมาตรฐาน' : 'Beep Standard'}</option>
            <option value="Chime">{lang === 'TH' ? 'เสียงระฆังแจ้งเตือน' : 'Chime'}</option>
          </select>
        </div>

        {/* Volume */}
        <div className="flex flex-col gap-1.5 md:col-span-2">
          <div className="flex items-center justify-between">
            <label className="text-[13px] text-[#505f76] font-medium">
              {lang === 'TH' ? 'ระดับเสียงแจ้งเตือน' : t('volume', 'Volume')}
            </label>
            <span className="text-[12px] font-semibold text-[#004ac6]">
              {generalConfig.volume}%
            </span>
          </div>
          <div className="flex items-center gap-3">
            <VolumeX size={18} className="text-[#737686]" />
            <input
              type="range"
              min="0"
              max="100"
              value={generalConfig.volume}
              onChange={(e) => {
                setGeneralConfig({ ...generalConfig, volume: Number(e.target.value) });
                setHasChanges(true);
              }}
              className="w-full h-2 bg-[#eaedff] rounded-lg appearance-none cursor-pointer accent-[#004ac6]"
            />
            <Volume2 size={18} className="text-[#004ac6]" />
          </div>
        </div>
      </div>
    </div>
  );
}

