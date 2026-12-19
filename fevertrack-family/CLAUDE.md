# FeverTrack Family (חום ותרופות למשפחה) — הנחיות לפרויקט

PWA בעברית מלאה (RTL) למעקב משפחתי בזמן אמת אחרי מחלת חום של ילד: מדידות, תרופות להורדת חום,
טיימרים חיים למרווחי תרופות, גרף מגמה, וקליטת הודעות מווטסאפ.

## סטאק
Vite + React 18 + TypeScript + Tailwind CSS v4 + Lucide React · vite-plugin-pwa (Web Share Target) ·
גרף SVG מותאם אישית (ResizeObserver) · Supabase (Postgres + Auth + Realtime + RLS) · Vitest + Testing Library · Vercel.

## ארכיטקטורה — 3 שכבות (קשיח)
1. **`src/domain/`** — TypeScript טהור בלבד. **אסור** לייבא React / DOM / Supabase / `window` / `localStorage`.
   - `types.ts`, `feverAnalytics.ts`, `medicationEngine.ts`, `whatsappParser.ts`, `seed.ts`.
   - כל פונקציה מקבלת `now` כפרמטר (אין קריאה נסתרת ל-`Date.now()`) כדי שהבדיקות יהיו דטרמיניסטיות.
   - לכל פונקציה בדומיין יש בדיקות Vitest ב-`src/domain/__tests__/`.
2. **`src/services/`** — `EpisodeRepository` (ממשק) + `localRepository.ts` (localStorage, מצב דמו) +
   `supabaseRepository.ts` (Realtime) + `webhookService.ts`.
3. **`src/components/`, `src/pages/`** — UI עברי `dir="rtl"`, צפוף-מידע.
   - **כלל ברזל בגרף: Zero Horizontal Scroll** — הגרף מתפרש על 100% רוחב (ResizeObserver), ללא גלילה אופקית.

## מוסכמות
- זמנים בדומיין: מחרוזות ISO-8601 עם offset. חישובים במילישניות (`Date.parse`).
- שמות שדות בדומיין ב-camelCase; ממשק ה-DB/JSON ב-snake_case — המרה רק בשכבת services / `seed.ts`.
- סף חום: `<38.0` תקין (ירוק), `38.0–38.9` חום (צהוב), `≥39.0` חום גבוה (אדום).
- טמפרטורה תקפה: `35.0–42.5` בלבד.
- צבעים: נורופן `#DC2626`, נובימול `#0284C7`, קו מגמה `#0F766E`.
- הבדיקות רצות עם `TZ=Asia/Jerusalem` (מוגדר ב-`vitest.config.ts`).

## גבולות בטיחות
כלי מעקב וסדר בלבד — **לא** אבחון ולא המלצת מינון. כללי התרופות (מרווחים, תקרת 24ש׳) ניתנים לעריכה,
ותמיד מוצגת הערה עדינה לאמת מול העלון או רופא/ת הילדים. הודעות עמומות (תכנון/שאלה/"לא נתתי")
לעולם לא נרשמות אוטומטית כמנה — הן נכנסות לתור "ממתין לאישור" (`needsReview`).

## נתונים קבועים
- `data/demo_seed_orian.json` — אפיזודת הדוגמה של אוריאן (45 מדידות, 10 מנות). ערכי OLS צפויים:
  התחלה 38.68, סוף 37.93, שיפוע ‎-0.27°C/24h (על `max_temp`, ציר זמן בשעות).
- `data/whatsapp_parser_test_cases.json` — מקרי קצה לפרסר. לא לשנות ציפיות כדי "להעביר" בדיקה.

## תהליך עבודה
עבודה בשלבים (Phase 1–5, ראו README). בסוף כל שלב: `npm test` (100% ירוק) ו-`npm run build`.

## פקודות
```bash
npm install
npm run dev        # שרת פיתוח
npm test           # Vitest (פעם אחת)
npm run build      # tsc + vite build
```
