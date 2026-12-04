The CPF contribution API returns no contribution amounts for most dates.

`POST /api/cpf/calculate` with `{ "income": 10000, "date": "2025-06-15" }` returns `null` contribution amounts instead of capping the income at the ordinary wage ceiling. The same happens for each scenario in `POST /api/cpf/calculate/batch`.

Expected behaviour:

- The income is capped at the ordinary wage ceiling in force on the requested date: the latest ceiling whose effective date is on or before that date.
- For an income of $10,000, a date of 2025-06-15 uses the $7,400 ceiling (employee contribution $1,480), and a date of 2026-11-30 uses the $8,000 ceiling (employee contribution $1,600).
- When `date` is omitted, the ceiling in force today applies.
- This applies to both `/api/cpf/calculate` and every scenario of `/api/cpf/calculate/batch`.

Fix the bug without changing the ceiling values, and keep the existing tests passing.
