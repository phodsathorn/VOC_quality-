import { useLanguage } from '../../context/LanguageContext';
import { getAqiCategory } from '../../utils/aqiHelper';

/** Badge with the Thai AQI level name. Draws nothing when there is no AQI value. */
export default function AqiBadge({ aqi, showRange = false, style = {} }) {
  const { isThai } = useLanguage();
  const category = getAqiCategory(aqi);
  if (!category) return null;

  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-semibold tracking-wide"
      style={{
        backgroundColor: category.bg,
        color: category.text,
        border: `1px solid ${category.border}`,
        ...style,
      }}
    >
      <span
        className="w-2 h-2 rounded-full animate-pulse"
        style={{ backgroundColor: category.color }}
      />
      <span>{isThai ? category.labelTh : category.labelEn}</span>
      {showRange && (
        <span className="opacity-75 text-[10px]">({category.rangeStr})</span>
      )}
    </span>
  );
}
