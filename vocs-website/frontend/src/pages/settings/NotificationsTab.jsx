import React, { useState } from 'react';
import { Eye, EyeOff, Send, Bell, Check, AlertCircle, ChevronDown } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import apiClient from '../../services/apiClient';

export default function NotificationsTab({
  lineConfig,
  setLineConfig,
  telegramConfig,
  setTelegramConfig,
  emailConfig,
  setEmailConfig,
  smtpConfigured = false,
  setHasChanges,
}) {
  const { t, lang } = useLanguage();
  const [showToken, setShowToken] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [testStatus, setTestStatus] = useState(null); // { type: 'ok' | 'error', msg: string }
  const [testing, setTesting] = useState(false);
  const [emailTestStatus, setEmailTestStatus] = useState(null);
  const [testingEmail, setTestingEmail] = useState(false);
  const [intervalOpen, setIntervalOpen] = useState(false);

  const intervalOptions = [
    { value: 'Immediate (Real-time)', label: t('immediateRealtime', 'Immediate (Real-time)') },
    { value: 'Hourly Summary', label: t('hourlySummary', 'Hourly Summary') },
    { value: 'Shift Handover (8 hrs)', label: t('shiftHandover', 'Shift Handover (8 hrs)') },
  ];
  const currentIntervalLabel =
    intervalOptions.find((opt) => opt.value === emailConfig.interval)?.label || emailConfig.interval;

  const isLineConfigured = Boolean(lineConfig.token?.trim() && lineConfig.groupId?.trim());

  const handleTestEmail = async () => {
    setEmailTestStatus(null);
    const trimmedRecipients = (emailConfig.recipients || '').trim();
    if (!trimmedRecipients) {
      setEmailTestStatus({
        type: 'error',
        msg: lang === 'TH'
          ? 'กรุณาระบุอีเมลผู้รับก่อนส่งทดสอบ'
          : 'Please enter at least one recipient email before sending a test.',
      });
      return;
    }
    setTestingEmail(true);
    try {
      const res = await apiClient.post(
        '/api/email/test',
        { recipients: trimmedRecipients },
        { timeout: 20000 }
      );
      setEmailTestStatus({
        type: 'ok',
        msg: res?.message || (lang === 'TH' ? 'ส่งอีเมลทดสอบสำเร็จ ✓' : 'Test email sent successfully ✓'),
      });
    } catch (err) {
      setEmailTestStatus({
        type: 'error',
        msg: err.message || (lang === 'TH' ? 'ไม่สามารถส่งอีเมลทดสอบได้' : 'Could not send test email.'),
      });
    } finally {
      setTestingEmail(false);
    }
  };

  const handleTestNotification = async () => {
    setTestStatus(null);
    const trimmedToken = (lineConfig.token || '').trim();
    const trimmedGroup = (lineConfig.groupId || '').trim();
    const isMaskedToken = trimmedToken === '********' || trimmedToken.startsWith('***');
    if (!trimmedToken || (!isMaskedToken && trimmedToken.length < 10)) {
      setTestStatus({
        type: 'error',
        msg: lang === 'TH'
          ? 'กรุณาระบุ LINE Channel Access Token ที่ถูกต้องก่อนทดสอบการส่ง'
          : 'Please configure a valid LINE Channel Access Token before sending a test.',
      });
      return;
    }
    if (!trimmedGroup) {
      setTestStatus({
        type: 'error',
        msg: lang === 'TH'
          ? 'กรุณาระบุ Target Group / User ID ก่อนทดสอบการส่ง'
          : 'Please specify a Target Group / User ID before sending a test.',
      });
      return;
    }

    setTesting(true);
    try {
      const res = await apiClient.post('/api/line/test', {
        token: trimmedToken,
        groupId: trimmedGroup,
      });
      setTestStatus({
        type: 'ok',
        msg: res?.message || (lang === 'TH'
          ? 'ส่งข้อความทดสอบไปยัง LINE เรียบร้อยแล้ว ✓'
          : 'Test LINE message sent successfully ✓'),
      });
    } catch (err) {
      setTestStatus({
        type: 'error',
        msg: err.message || (lang === 'TH' ? 'ไม่สามารถส่งข้อความทดสอบ LINE ได้' : 'Could not send test LINE message.'),
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-xs border border-[#eaedff] flex flex-col gap-8">
      {/* Section 1: LINE Messaging API */}
      <div className="flex flex-col gap-4 pb-6 border-b border-[#eaedff]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-full bg-[#06C755]/15 text-[#06C755] flex items-center justify-center font-bold">
              LINE
            </div>
            <div className="min-w-0">
              <h3 className="text-[16px] text-[#131b2e] font-semibold">
                {t('lineMessagingApi', 'LINE Messaging API')}
              </h3>
              <p className="text-[13px] text-[#505f76]">
                {t('lineApiDesc', 'Configure webhook and bot alerts to your LINE incident group channel')}
              </p>
            </div>
          </div>
          <span
            className={`inline-flex items-center shrink-0 whitespace-nowrap px-3 py-1 rounded-full text-[11px] font-semibold uppercase tracking-wider ${
              isLineConfigured
                ? 'bg-[#06C755]/10 text-[#06C755]'
                : 'bg-amber-50 text-amber-700'
            }`}
          >
            {isLineConfigured
              ? t('connected', 'Configured')
              : (lang === 'TH' ? 'ยังไม่ตั้งค่า' : 'Not configured')}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-[#505f76] font-medium">
              {t('channelAccessToken', 'Channel access token')}
            </label>
            <div className="relative flex items-center">
              <input
                type={showToken ? 'text' : 'password'}
                value={lineConfig.token}
                onChange={(e) => {
                  setLineConfig({ ...lineConfig, token: e.target.value });
                  setHasChanges(true);
                }}
                className="w-full h-10 px-3 pr-10 rounded-xl bg-[#f2f3ff] text-[#131b2e] text-[13px] border border-[#eaedff] focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 font-mono"
              />
              <button
                type="button"
                onClick={() => setShowToken(!showToken)}
                className="absolute right-3 text-[#505f76] hover:text-[#131b2e] cursor-pointer"
              >
                {showToken ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-[#505f76] font-medium">
              {t('channelSecret', 'Channel secret')}
            </label>
            <div className="relative flex items-center">
              <input
                type={showSecret ? 'text' : 'password'}
                value={lineConfig.secret}
                onChange={(e) => {
                  setLineConfig({ ...lineConfig, secret: e.target.value });
                  setHasChanges(true);
                }}
                className="w-full h-10 px-3 pr-10 rounded-xl bg-[#f2f3ff] text-[#131b2e] text-[13px] border border-[#eaedff] focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 font-mono"
              />
              <button
                type="button"
                onClick={() => setShowSecret(!showSecret)}
                className="absolute right-3 text-[#505f76] hover:text-[#131b2e] cursor-pointer"
              >
                {showSecret ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1 md:col-span-2">
            <label className="text-[12px] text-[#505f76] font-medium">
              {t('defaultTargetGroupId', 'Default target group / user ID')}
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={lineConfig.groupId}
                onChange={(e) => {
                  setLineConfig({ ...lineConfig, groupId: e.target.value });
                  setHasChanges(true);
                }}
                className="flex-1 h-10 px-3 rounded-xl bg-[#f2f3ff] text-[#131b2e] text-[13px] border border-[#eaedff] focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 font-mono"
              />
              <button
                type="button"
                disabled={testing}
                onClick={handleTestNotification}
                className="px-4 h-10 rounded-xl border border-[#c3c6d7] hover:bg-[#eaedff] text-[#131b2e] text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                {testStatus?.type === 'ok' ? <Check size={16} className="text-emerald-600" /> : <Send size={16} />}
                <span>{testing ? (lang === 'TH' ? 'กำลังตรวจ...' : 'Testing...') : t('sendTest', 'Send Test')}</span>
              </button>
            </div>
            {testStatus && (
              <div
                className={`mt-2 p-2.5 rounded-xl text-[12px] font-medium flex items-center gap-2 ${
                  testStatus.type === 'error'
                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                }`}
              >
                {testStatus.type === 'error' ? <AlertCircle size={15} className="shrink-0" /> : <Check size={15} className="shrink-0" />}
                <span>{testStatus.msg}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Section 2: Telegram Bot */}
      <div className="flex flex-col gap-4 pb-6 border-b border-[#eaedff]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-full bg-[#229ED9]/15 text-[#229ED9] flex items-center justify-center">
              <Send size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-[16px] text-[#131b2e] font-semibold">
                {t('telegramBot', 'Telegram Bot')}
              </h3>
              <p className="text-[13px] text-[#505f76]">
                {t('telegramDesc', 'Send automated incident broadcasts to security telegram channel')}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center shrink-0 whitespace-nowrap px-3 py-1 rounded-full bg-amber-50 text-amber-700 text-[11px] font-semibold uppercase tracking-wider">
            {telegramConfig.botToken?.trim() && telegramConfig.chatId?.trim()
              ? (lang === 'TH' ? 'บันทึกไว้ (ยังไม่เชื่อม Sender)' : 'Stored (No active sender)')
              : (lang === 'TH' ? 'ยังไม่ตั้งค่า' : 'Not configured')}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-[#505f76] font-medium">
              {t('botToken', 'Bot Token')}
            </label>
            <input
              type="password"
              value={telegramConfig.botToken}
              onChange={(e) => {
                setTelegramConfig({ ...telegramConfig, botToken: e.target.value });
                setHasChanges(true);
              }}
              className="w-full h-10 px-3 rounded-xl bg-[#f2f3ff] text-[#131b2e] text-[13px] border border-[#eaedff] focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 font-mono"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-[#505f76] font-medium">
              {t('chatId', 'Chat ID')}
            </label>
            <input
              type="text"
              value={telegramConfig.chatId}
              onChange={(e) => {
                setTelegramConfig({ ...telegramConfig, chatId: e.target.value });
                setHasChanges(true);
              }}
              className="w-full h-10 px-3 rounded-xl bg-[#f2f3ff] text-[#131b2e] text-[13px] border border-[#eaedff] focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 font-mono"
            />
          </div>
        </div>
      </div>

      {/* Section 3: Email Digest */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-full bg-[#e2e7ff] text-[#004ac6] flex items-center justify-center">
              <Bell size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-[16px] text-[#131b2e] font-semibold">
                {t('emailDigest', 'Email Digest & Escalation')}
              </h3>
              <p className="text-[13px] text-[#505f76]">
                {t('emailDesc', 'Direct critical alert dispatches to safety department')}
              </p>
            </div>
          </div>
          <span
            className={`inline-flex items-center shrink-0 whitespace-nowrap px-3 py-1 rounded-full text-[11px] font-semibold uppercase tracking-wider ${
              smtpConfigured && emailConfig.recipients?.trim()
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-amber-50 text-amber-700'
            }`}
          >
            {emailConfig.recipients?.trim()
              ? (smtpConfigured
                  ? (lang === 'TH' ? 'เชื่อมต่อ SMTP แล้ว' : 'SMTP Connected')
                  : (lang === 'TH' ? 'บันทึกไว้ (ยังไม่เชื่อม SMTP)' : 'Stored (No SMTP)'))
              : (lang === 'TH' ? 'ยังไม่ตั้งค่า' : 'Not configured')}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-[#505f76] font-medium">
              {t('recipients', 'Recipients (comma separated)')}
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={emailConfig.recipients}
                onChange={(e) => {
                  setEmailConfig({ ...emailConfig, recipients: e.target.value });
                  setHasChanges(true);
                }}
                className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#f2f3ff] text-[#131b2e] text-[13px] border border-[#eaedff] focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20"
              />
              <button
                type="button"
                disabled={testingEmail}
                onClick={handleTestEmail}
                className="px-3.5 h-10 shrink-0 rounded-xl border border-[#c3c6d7] hover:bg-[#eaedff] text-[#131b2e] text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                {emailTestStatus?.type === 'ok' ? <Check size={15} className="text-emerald-600" /> : <Send size={15} />}
                <span>{testingEmail ? (lang === 'TH' ? 'กำลังส่ง...' : 'Sending...') : t('sendTest', 'Send Test')}</span>
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-[#505f76] font-medium">
              {t('digestInterval', 'Digest Interval')}
            </label>
            <div className="relative">
              <button
                type="button"
                onClick={() => setIntervalOpen((prev) => !prev)}
                className="w-full h-10 px-3 rounded-xl bg-[#f2f3ff] text-[#131b2e] text-[13px] border border-[#eaedff] focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 cursor-pointer flex items-center justify-between gap-2 text-left"
              >
                <span className="truncate">{currentIntervalLabel}</span>
                <ChevronDown
                  size={16}
                  className={`shrink-0 text-[#505f76] transition-transform ${intervalOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {intervalOpen && (
                <div className="absolute left-0 right-0 mt-1 bg-white rounded-xl border border-[#eaedff] shadow-lg py-1 z-30">
                  {intervalOptions.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setEmailConfig({ ...emailConfig, interval: opt.value });
                        setHasChanges(true);
                        setIntervalOpen(false);
                      }}
                      className={`w-full px-3 py-2 text-left text-[13px] transition-colors cursor-pointer flex items-center justify-between ${
                        emailConfig.interval === opt.value
                          ? 'bg-[#eaedff] text-[#004ac6] font-medium'
                          : 'text-[#131b2e] hover:bg-[#f2f3ff]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {emailConfig.interval === opt.value && <Check size={14} className="text-[#004ac6]" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {emailTestStatus && (
            <div
              className={`md:col-span-2 p-2.5 rounded-xl text-[12px] font-medium flex items-center gap-2 ${
                emailTestStatus.type === 'error'
                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              }`}
            >
              {emailTestStatus.type === 'error' ? <AlertCircle size={15} className="shrink-0" /> : <Check size={15} className="shrink-0" />}
              <span>{emailTestStatus.msg}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

