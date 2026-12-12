/** Notification text in both languages, shared by the notification emails and the web app. */
type Catalog = Record<string, string>;
const en: Catalog = {
  'camera_offline.title': 'Camera offline: {camera}',
  'camera_offline.body': 'The occupancy camera "{camera}" in {area} has been offline for more than {minutes} minutes. Counts for this area show as unavailable until it is back.',
  'minutes_ready.title': 'Minutes ready: {lecture}',
  'minutes_ready.body': 'The minutes for "{lecture}" ({course}) are ready. Review and edit them before publishing to students.',
  'minutes_failed.title': 'Processing failed: {lecture}',
  'minutes_failed.body': 'We could not produce minutes for "{lecture}" ({course}). Open the recording to see why and try again.',
  'energy_recommendation.title': 'New energy recommendation for {building}',
  'energy_recommendation.body': '{action} Current occupancy {current}%, predicted {predicted}% of capacity.',
  'energy.reduce': 'Reduce cooling and lighting.',
  'energy.prepare': 'Prepare additional cooling.',
  'occupancy_forecast_high.title': '{building} is expected to be busy',
  'occupancy_forecast_high.body': 'Predicted occupancy for the next hour is {predicted}% of capacity.',
  'timetable_change.title': 'Timetable change: {course}',
  'timetable_change.body': 'Your {course} session moved to {room}, {day} {start}–{end}.',
};
const ar: Catalog = {
  'camera_offline.title': 'كاميرا غير متصلة: {camera}',
  'camera_offline.body': 'كاميرا الإشغال "{camera}" في {area} غير متصلة منذ أكثر من {minutes} دقائق. سيظهر عدد هذه المنطقة غير متاح حتى تعود.',
  'minutes_ready.title': 'المحضر جاهز: {lecture}',
  'minutes_ready.body': 'محضر "{lecture}" ({course}) جاهز. راجعه وعدّله قبل نشره للطلاب.',
  'minutes_failed.title': 'تعذّرت المعالجة: {lecture}',
  'minutes_failed.body': 'لم نتمكن من إعداد محضر "{lecture}" ({course}). افتح التسجيل لمعرفة السبب والمحاولة مرة أخرى.',
  'energy_recommendation.title': 'توصية طاقة جديدة لمبنى {building}',
  'energy_recommendation.body': '{action} الإشغال الحالي {current}٪ والمتوقع {predicted}٪ من السعة.',
  'energy.reduce': 'خفّض التبريد والإضاءة.',
  'energy.prepare': 'جهّز تبريدًا إضافيًا.',
  'occupancy_forecast_high.title': 'يُتوقع ازدحام {building}',
  'occupancy_forecast_high.body': 'الإشغال المتوقع خلال الساعة القادمة {predicted}٪ من السعة.',
  'timetable_change.title': 'تغيير في الجدول: {course}',
  'timetable_change.body': 'نُقلت محاضرة {course} إلى {room}، {day} {start}–{end}.',
};
export const DAY_NAMES: Record<string, Record<string, string>> = {
  en: { sat: 'Saturday', sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday' },
  ar: { sat: 'السبت', sun: 'الأحد', mon: 'الاثنين', tue: 'الثلاثاء', wed: 'الأربعاء', thu: 'الخميس', fri: 'الجمعة' },
};

export function renderNotification(locale: string, key: string, params: Record<string, string | number> = {}): string {
  const cat = locale === 'ar' ? ar : en;
  const p: Record<string, string | number> = { ...params };
  if (typeof p.action === 'string' && cat[p.action]) p.action = cat[p.action]!;
  if (typeof p.day === 'string') p.day = DAY_NAMES[locale === 'ar' ? 'ar' : 'en']![p.day] ?? p.day;
  return (cat[key] ?? en[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(p[k] ?? ''));
}
