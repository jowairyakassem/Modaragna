/** Language-aware text helpers shared by the built-in minutes generator. */

const AR_DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;

/** Arabic normalisation: drop diacritics and tatweel, unify alef, ya and ta marbuta forms. */
export function normalizeArabic(s: string): string {
  return s
    .replace(AR_DIACRITICS, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');
}

export const hasArabic = (s: string) => /[؀-ۿ]/.test(s);

export const STOPWORDS = new Set(
  // question words that say nothing about the topic
  'lecturer explain explained explains professor doctor talk talked said mean meaning define definition discuss discussed tell describe '.split(' ').concat(
  'الدكتور دكتور شرح اشرح وضح معنى عرف تعريف قال '.split(' ')).concat(
  (
    'a an the and or but if then than so of to in on at by for with from as is are was were be been being this that these those it its ' +
    'we you they he she i me my our your their them us do does did not no yes can could will would should may might must have has had ' +
    'what which who whom when where why how all any each some such very just also into about over under again more most other only own same ' +
    'too here there now ok okay every still many much each so let lets let\'s going go get got like right well yeah one two three first second next today class lecture ' +
    'في من على الى إلى عن مع هذا هذه ذلك تلك هو هي هم انا أنا نحن انت أنت كان كانت يكون تكون التي الذي الذين ما ماذا لماذا كيف متى اين أين ' +
    'لا نعم او أو ثم لكن لان لأن اذا إذا قد كل بعض اي أي عند بين حتى كما ايضا أيضا يعني طيب خلاص كده ده دي اللي يا و ف ب ل هنا هناك جدا'
  ).split(/\s+/)),
);

export function sentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?؟。])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 12);
}

export function tokens(text: string): string[] {
  return normalizeArabic(text.toLowerCase())
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
}
