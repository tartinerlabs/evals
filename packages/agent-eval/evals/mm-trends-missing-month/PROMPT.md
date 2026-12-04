Blog post trend charts draw a missing month as zero.

`getPostTrends()` in `apps/web/src/queries/posts/trends.ts` builds the small trend chart shown with each blog post. For a PQP post the chart has two series, Category A and Category B. When a month has a Category A figure but no Category B figure, that month is still charted, and Category B is drawn as 0 for it.

Expected behaviour:

- A month is charted only when every series on the chart has a figure for it.
- A month missing one series is left out of all series, rather than drawn as zero.
- Charts whose series all have figures for every month are unchanged.
