# Family Meals API (what the dashboard uses)

Source of truth: `aziznkh/Smart-Family-Meal-Planner` → `docs/FAMILY_API.md` and `workers/api/src/familyApi.ts`.

- **Base URL:** `https://meal-planner-api.aziz-web-managment-account.workers.dev/v1`
- **Auth:** `Authorization: Bearer smfp.live.<family>.<secret>` (made by a family admin in the app's API keys screen). Read-only.
- **Limit:** 120 requests a minute per key. Every answer carries `generatedAt`. Text is mostly Arabic.

| Endpoint | Parameters | Dashboard widget |
|---|---|---|
| `/summary` | – | Family at a glance |
| `/today` | `day` (`السبت` … `الجمعة`, default today in Saudi time) | Today's meals |
| `/week` | – | This week's plan |
| `/shopping` | – | Shopping list |
| `/inventory` | – | Pantry |
| `/voting` | – | Meal vote |
| `/scores` | `month` (`YYYY-MM`) | Scoreboard |
| `/announcements` | `limit` (1–100) | Announcements |
| `/members` | – | Family members |
