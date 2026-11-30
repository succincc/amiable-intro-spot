# fx/assess — completion tracker

| Task | Acceptance | Status | Tests |
|---|---|---|---|
| Assessments list (PGRST201) | `listAssessments` names `jobs!assessments_job_id_fkey`; reads with both FKs populated; DB errors raised to the panel (ErrorLine), `ready:false` only while the table is missing; one row per assessment | tested-synthetic (local PostgREST, production structure cmp_tpl2 + migrations >= 20261129110000) | assessments-read.test.ts (8), assessments.e2e.test.ts (3, live PostgREST: old embed = PGRST201, new embed returns job/link/due; RLS; done resumes the posting; not_needed sets aside) |
| Feed dedupe | buildFeed shows one item per assessment id, each with `assessmentId` | tested-synthetic | assessments-read.test.ts (2) |
| Review headline accuracy | Review/listReview return unlockedByShown, partlyResolvedByShown, waitingOnCut, otherBlockers (partition of postings still waiting on a question); per-item `frees` = postings that answer alone fully unlocks; waitingPostings kept | tested-synthetic | review-unlock.test.ts (7, overlapping postings) |
| Feed questions item | "Answer once; N applications then go out" uses unlockedByShown | tested-synthetic | review-unlock.test.ts |
| Production verification | Home/Advanced assessments card loads without PGRST201 | needs production check after deploy | — |
