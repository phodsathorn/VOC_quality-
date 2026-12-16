import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * Reusable Free-Type + Preset Suggestions ComboBox.
 * Users can either type any custom value directly or pick from suggested presets.
 */
export default function ComboBox({
  id,
  value,
  onChange,
  options = [],
  placeholder = '',
  disabled = false,
  isThai = false,
  className = '',
}) {
  const [open, setOpen] = useState(false);
  const [isFiltering, setIsFiltering] = useState(false);

  const normalizedOptions = options.map((opt) =>
    typeof opt === 'string' ? { value: opt, label: opt } : opt
  );
  const currentStr = String(value ?? '');
  const q = currentStr.trim().toLowerCase();
  const filtered =
    isFiltering && q
      ? normalizedOptions.filter(
          (opt) =>
            opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q)
        )
      : normalizedOptions;
  const exactMatch = normalizedOptions.some(
    (opt) => opt.value.toLowerCase() === q || opt.label.toLowerCase() === q
  );

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        autoComplete="off"
        disabled={disabled}
        value={currentStr}
        placeholder={placeholder}
        onFocus={() => {
          if (!disabled) {
            setIsFiltering(false);
            setOpen(true);
          }
        }}
        onBlur={() => setTimeout(() => { setOpen(false); setIsFiltering(false); }, 150)}
        onChange={(e) => {
          onChange(e.target.value);
          setIsFiltering(true);
          setOpen(true);
        }}
        className={`w-full bg-[#f2f3ff] text-[#131b2e] rounded-2xl py-3 px-4 pr-10 text-[14px] font-medium focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 disabled:opacity-60 ${className}`}
      />
      <button
        type="button"
        disabled={disabled}
        aria-label={isThai ? 'เปิดรายการแนะนำ' : 'Toggle suggestions'}
        onMouseDown={(e) => {
          e.preventDefault();
          if (!disabled) {
            setIsFiltering(false);
            setOpen((prev) => !prev);
          }
        }}
        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#505f76] hover:text-[#131b2e] cursor-pointer disabled:opacity-50"
      >
        <ChevronDown
          size={18}
          className={`transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && !disabled && (
        <div className="absolute left-0 right-0 mt-1.5 max-h-60 overflow-y-auto bg-white rounded-2xl border border-[#eaedff] shadow-lg py-1.5 z-40">
          {q && !exactMatch && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(currentStr.trim());
                setOpen(false);
                setIsFiltering(false);
              }}
              className="w-full px-3.5 py-2 text-left text-[13px] leading-snug text-[#004ac6] font-semibold bg-[#f2f3ff]/60 hover:bg-[#eaedff] cursor-pointer flex items-start justify-between gap-2"
            >
              <span className="whitespace-normal break-words">
                {isThai ? `ใช้ค่าที่พิมพ์: "${currentStr.trim()}"` : `Use custom: "${currentStr.trim()}"`}
              </span>
              <span className="text-[10px] uppercase tracking-wider shrink-0 mt-0.5">Custom</span>
            </button>
          )}
          {filtered.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(opt.value);
                setOpen(false);
                setIsFiltering(false);
              }}
              className={`w-full px-3.5 py-2 text-left text-[13px] leading-snug whitespace-normal break-words transition-colors cursor-pointer ${
                currentStr === opt.value
                  ? 'bg-[#eaedff] text-[#004ac6] font-semibold'
                  : 'text-[#131b2e] hover:bg-[#f2f3ff]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
