# Job-advertisement quality: evidence and scoring dimensions

## 1. Summary

- Treat “professionalism” as **decision-useful, coherent, inclusive disclosure**, not formality, prestigious branding, or an attractive job. Score the advertisement, not the employer.
- Specific recruitment information can improve perceived organizational attributes and fit, which can influence application intentions; this does not establish improved applicant performance [R1, R2].
- Separate responsibilities, assessable requirements, requirement priority, compensation disclosure, working arrangements, organizational context, realistic expectations, inclusion, readability, consistency, and application-process disclosure. The twelve dimensions below are proposed operationalizations, not a validated psychological scale.
- Distinguish **applications, application intention, applicant quality, organizational attractiveness, and retention**. Findings about one are not evidence about all five.
- Removing optional/superfluous qualifications increased applications by 7% in a large Uber experiment, but did not simply improve gender diversity or applicant quality. “Fewer requirements is always better” is unsupported [R4].
- Inclusive wording has experimental and field support, but effects vary by organizational context, applicant identity, language, and exposure to competing advertisements [R5–R8]. Do not use an English keyword blacklist for Ukrainian IT ads.
- Disclose salary, but do not promise more or better applicants: a 2025 field-experiment working paper found no average application-volume or applicant-quality improvement from disclosure [R10]. Higher advertised pay and disclosure of pay are different interventions [R9].
- Realistic previews support informed expectations and can reduce turnover through perceived organizational honesty; they can also reduce attraction. An unpleasant but clearly disclosed constraint should not lower ad quality [R3].
- Most proposed dimensions concern text-observable disclosure. Actual truthfulness, essentiality of qualifications, complete realism, legal compliance, and market-competitive pay require outside evidence.
- For Djinni, evaluate the **candidate-visible posting as a whole**, including supplied title and structured fields. Its guide specifies monthly after-tax USD salary ranges, distinguishes required private from optional public ranges, and recommends project, team, requirements, and benefits information [P1]. Missing public salary does not prove the employer supplied no salary.

### Scope and evidence interpretation

Sources prioritize peer-reviewed recruitment/I-O/HRM research, recent field experiments, and official employer guidance. Seminal older research is included where it directly defines the construct. Recent working papers are labeled. Author/institution-hosted abstracts and publisher abstracts support only the findings explicitly reported there; they are not substitutes for inspecting unavailable experimental details.

**Evidence strength in the table refers to support for the proposed text-quality dimension and its applicant consequences**, not to legal authority. “Strong” means convergent experimental/field evidence; “moderate” means direct but bounded research or convergent guidance with indirect outcome evidence; “weak” means mostly guidance/design rationale without isolated causal evidence. No strength rating validates the proposed rubric thresholds.

Citation keys link to full sources in §5. Every rubric is an original scoring proposal.

## 2. Proposed dimensions

| id                               | One-sentence definition                                                                                            | Observable from text | Evidence strength | Key sources                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------- | ----------------- | --------------------------------- |
| `roleSpecificity`                | The ad identifies the work the person will actually own and perform.                                               | Yes                  | Moderate          | [R1], [P2], [P4]                  |
| `requirementAssessability`       | Requirements describe capabilities or evidence candidates can use to assess their eligibility.                     | Yes                  | Moderate          | [P3], [R1]                        |
| `requirementPriority`            | The ad distinguishes entry requirements from preferences and learnable capabilities.                               | Yes                  | Moderate          | [R4], [P3]                        |
| `requirementRelevance`           | Advertised prerequisites have an understandable connection to the work described.                                  | Partly               | Moderate          | [R4], [P3], [P4], [P5]            |
| `compensationDisclosure`         | The ad lets candidates identify the cash compensation being offered without guessing its basis.                    | Yes                  | Moderate          | [R9], [R10], [P1], [P3]           |
| `workArrangementDisclosure`      | The ad states the location and scheduling conditions governing where and when the work occurs.                     | Yes                  | Moderate          | [P1], [P2], [P3]                  |
| `organizationalContext`          | The ad explains the product/project and team setting in which the role operates.                                   | Yes                  | Moderate          | [R1], [R2], [P1], [P2]            |
| `realisticExpectationDisclosure` | The ad communicates concrete demands and trade-offs instead of only promotional claims.                            | Partly               | Moderate          | [R3], [P4]                        |
| `inclusiveLanguage`              | The ad addresses qualified applicants without identity-based exclusion or stereotyped belonging cues.              | Partly               | Strong            | [R5–R8], [R11], [P3], [P5]        |
| `readability`                    | Candidates can locate and understand the ad’s substantive statements without decoding avoidable textual obstacles. | Yes                  | Weak              | [P2], [P4]                        |
| `internalConsistency`            | The ad’s statements about the same role can be reconciled without guessing which statement overrides another.      | Yes                  | Weak              | [P4]; operational inference       |
| `applicationProcessDisclosure`   | The ad explains what applicants must do and what selection steps they should expect.                               | Yes                  | Weak              | [P4], [P3]; operational inference |

“Yes” means the **presence and clarity of disclosure** are observable, not that the statements are true. “Partly” means a useful textual proxy exists but the complete construct requires external facts or population/context evidence. No entirely non-text-observable construct is proposed for automatic scoring; such candidates are listed in §4.

### Using these as Jev Score questions

Ask each quoted question independently. Give each question only its own dimension definition, scope exclusions, and rubric. Levels 1–4 run worst to best; each describes a situation rather than “poor/good/excellent.” Use the highest fully supported level, applying any stated adverse-condition rule first. Evidence should be a quotation or a specific missing disclosure.

Provide the same candidate-visible material to every question: title, description, visible pay/location/seniority fields, and any visible application instructions. Do not penalize an ad because a field exists outside the description body. If only a description fragment is available, mark inaccessible-field dimensions **not evaluable** rather than asserting the employer omitted them.

Combine scores in code, not in a second holistic model judgment. For example, normalize levels to `(level - 1) / 3` and compute a weighted mean over evaluable dimensions. Weights are a product-policy decision, **not research-estimated effect sizes**. Keep component scores visible; correlated disclosure dimensions can otherwise double-count completeness. Treat explicit discriminatory restrictions as review flags, not defects that polished writing can compensate for. Validate levels and weights against bilingual human judgments before production use.

## 3. Dimension evidence and situation-based rubrics

### `roleSpecificity`

**Score question:** “What work does this advertisement say the successful candidate will actually do?”

**Evidence.** In an experiment with 171 college-level job seekers, detailed recruitment messages improved perceived organizational attributes and person–organization fit; fit mediated the specificity–intention-to-apply relationship [R1]. This supports informative descriptions, not mandatory KPIs or a particular number of bullets. SHRM defines job descriptions through tasks, duties, responsibilities, and essential functions [P4]. Indeed recommends primary duties and day-to-day activities [P2]; its claim about attracting higher-quality candidates is practitioner guidance, not independent causal proof.

**Boundary.** Score duties and ownership, not whether the stack is fashionable, the salary is high, or the requirements are realistic.

1. The ad names an occupation but gives no duties beyond generic phrases such as “work on exciting projects.”
2. The ad names activities such as “develop and maintain software,” but does not identify the systems, deliverables, or ownership involved.
3. The ad names recurring tasks and the systems or deliverables involved, but leaves the candidate’s ownership boundary unstated.
4. The ad states recurring tasks and identifiable outputs, and distinguishes the candidate’s ownership from work shared with or owned by others.

**IT application.** “Maintain payment APIs, investigate production failures, and own the reconciliation service” supplies role information; a list of twenty technologies alone does not. Junior and senior roles need different ownership descriptions, not different writing styles.

### `requirementAssessability`

**Score question:** “Can candidates determine what evidence would demonstrate the capabilities this ad requires?”

**Evidence.** CIPD recommends clear, specific, behavior-based requirements rather than broad character traits—for example, replacing “natural leader” with having held people-management responsibilities [P3]. General message-specificity research provides indirect support [R1]. These sources do not establish that every trait word reduces applications.

**Boundary.** Judge the formulation of requirements, not their number, necessity, or required/preferred labeling. Technical shorthand familiar to the target audience is acceptable.

1. The ad states no candidate capabilities, or describes eligibility only through unassessable labels such as “rockstar,” “brilliant,” or “perfect fit.”
2. The ad names skill areas, but expresses the central capabilities as undefined labels such as “excellent technical skills.”
3. The central requirements name identifiable capabilities or experience, but expected scope or evidence remains unspecified.
4. The central requirements describe demonstrable work, knowledge, or experience at an identifiable scope, allowing candidates to map their evidence to eligibility.

**IT application.** “Can diagnose SQL query plans on a production PostgreSQL service” is assessable. “Expert in everything backend” is not. Do not require an arbitrary years-of-experience number when a capability is already explicit.

### `requirementPriority`

**Score question:** “Does the advertisement make clear which capabilities applicants must already have?”

**Evidence.** Abraham, Hallermeier, and Stein randomized approximately 60,000 viewers across versions of more than 600 corporate Uber vacancies. Removing optional and superfluous qualifications increased applications by 7%, through similar increases among men and women [R4]. Applicant skill composition shifted differently by gender: the treatment attracted less-skilled women and displaced some highly skilled women, while attracting men across the skill distribution. This is evidence that qualifications affect self-selection—not a direct test of section headings, nor proof that eliminating requirements improves hiring quality. CIPD recommends keeping requirements necessary and limited [P3].

**Boundary.** Score communication of priority, not whether the employer’s priorities are justified.

1. The ad provides no requirements, or explicitly treats every item—including its stated optional items—as a condition for applying.
2. The ad lists capabilities without indicating whether they are prerequisites or preferences.
3. The ad separates prerequisites from preferences, but leaves whether missing preferences affect eligibility unstated.
4. The ad separates prerequisites from preferences and explicitly says which gaps are acceptable or which capabilities can be learned after joining.

**IT application.** Distinguish production competence in the main language from a secondary framework that can be learned. Do not automatically penalize a long list if its status is explicit.

### `requirementRelevance`

**Score question:** “How clearly do the advertised prerequisites connect to the work described?”

**Evidence.** CIPD recommends retaining only requirements necessary for the current role [P3]. SHRM recommends job analysis to identify needed knowledge, skills, credentials, and experience [P4]. EEOC guidance addresses job-relatedness and business necessity in relevant discrimination contexts [P5]. The Uber experiment shows that apparently optional/superfluous requirements change the applicant pool, but not that a text-only evaluator can establish essentiality [R4].

**Boundary.** This is a **partly observable relevance proxy**, not a verdict that a qualification is inflated. Do not infer irrelevance merely because a degree, certification, or years threshold appears. If responsibilities are absent, return not evaluable here and score that omission under `roleSpecificity`.

1. The ad explicitly imposes a prerequisite that its own description says is not used or needed in the role.
2. The described work is identifiable, but most prerequisites have no stated or evident connection to that work.
3. The main prerequisites connect to described duties, but an additional gatekeeping credential or experience threshold has no explained connection.
4. Each advertised prerequisite has a stated or evident connection to a described duty or operating constraint; any gatekeeping credential or experience threshold has an explanation.

**IT application.** Requirements for several languages may be reasonable in a migration role. Requiring mastery of unrelated disciplines is suspicious only when the described work fails to explain it. “Ten years with a three-year-old framework” requires release-history evidence: do not call it a text-internal contradiction unless the ad itself supplies those dates.

### `compensationDisclosure`

**Score question:** “Can a candidate identify the cash compensation offered and the basis on which it is stated?”

**Evidence.** CIPD recommends publishing salary ranges and stating whether pay is negotiable [P3]. Djinni distinguishes private and public salary ranges and says candidates tend to apply more to roles with public ranges; it supplies no causal design or effect estimate on that guidance page [P1].

Belot, Kircher, and Muller experimentally varied posted wages between otherwise similar vacancies: higher wages attracted more interest, and external raters perceived higher-wage jobs as more competitive [R9]. That is evidence about **pay level**, not the isolated benefit of disclosure.

A 2025 IZA working paper randomized wage disclosure for 447 vacancies at 315 Ethiopian firms. Disclosure did not change average application volumes or average applicant quality, but strengthened sorting by offered wages: higher-wage vacancies gained applicants and lower-wage vacancies lost them [R10]. It is not peer-reviewed evidence specific to Ukrainian software work.

**Boundary.** Score transparency, not generosity or legality. Benefits and equity should not substitute for a base-pay statement.

1. The ad offers no numeric cash-pay information, including cases described only as “competitive” or “discussed at interview.”
2. The ad gives a number or range, but leaves currency or payment period ambiguous.
3. The ad gives a fixed amount or bounded range with currency and payment period, but leaves gross/net basis or fixed-versus-variable cash composition unclear.
4. The ad gives a fixed amount or bounded range with currency, payment period, gross/net basis, and an explicit distinction between guaranteed and any variable cash compensation.

**IT application.** Djinni’s documented convention is monthly after-tax USD [P1]. Use that convention only if supplied as platform context; do not silently impose it on unrelated boards. An “up to” ceiling does not reveal the lower bound. Range width should not be judged against an invented universal percentage.

### `workArrangementDisclosure`

**Score question:** “Can a candidate determine the location and scheduling conditions of this role?”

**Evidence.** Djinni asks employers to specify remote/office mode, candidate geography, on-site requirements, and relocation support [P1]. Indeed recommends precise location [P2]. CIPD recommends advertising specific flexible-working options rather than assuming full-time working [P3]. These recommendations support disclosure, but do not isolate the causal contribution of each field to applicant quality.

**Boundary.** Score clarity, not a preference for remote work. On-site, fixed-shift work can receive the highest score.

1. The ad supplies neither a usable work location/remote policy nor a working-time arrangement.
2. The ad names a location or says “remote/flexible,” but leaves geographic eligibility or expected working time unresolved.
3. The ad states geographic eligibility, work mode, and full-time/part-time or weekly-hours expectations, but leaves required attendance or schedule constraints unresolved.
4. The ad states geographic eligibility, work mode, working-time expectations, and required attendance/schedule constraints, explicitly indicating when there are no fixed overlap or attendance requirements.

**IT application.** “Remote” does not imply worldwide eligibility. State hybrid attendance, required time-zone overlap, and travel where applicable. Operational burden from on-call belongs under realistic expectations; hours/location disclosure belongs here.

### `organizationalContext`

**Score question:** “Does the advertisement explain the project and team setting in which this person would work?”

**Evidence.** Specific messages influenced perceptions of organizational attributes and fit in R1. A meta-analysis of 71 studies and 667 coefficients found recruitment outcomes related to job/organization characteristics, perceived fit, recruiter behavior, process perceptions, and hiring expectancies [R2]. That supports their relevance but is not evidence that adding a company-history paragraph causes applications. Djinni recommends project and team information [P1]; Indeed recommends a company overview [P2].

**Boundary.** Score informational context, not employer prestige, personal culture fit, or unsupported adjectives such as “innovative.”

1. The ad provides no project, product, service, or team context beyond generic company promotion.
2. The ad identifies an industry or business domain, but not the product/project or team setting.
3. The ad explains the product/project and its users or purpose, but does not explain the role’s team setting.
4. The ad explains the product/project and its users or purpose, and identifies the team setting and relevant collaborators or reporting relationship.

**IT application.** A confidential client need not be named: a concrete domain, product purpose, and team arrangement can still satisfy the rubric. Outsourcing, outstaffing, and product-company arrangements should be described rather than ranked morally.

### `realisticExpectationDisclosure`

**Score question:** “What concrete information does the advertisement provide about demands and trade-offs in the work?”

**Evidence.** Earnest, Allen, and Landis’s meta-analytic path analysis covered 52 studies and roughly 17,000 participants. Perceived organizational honesty was the primary mechanism linking realistic job previews to voluntary turnover; the reported associations included greater role clarity and a small negative relationship with attraction [R3]. Realistic previews therefore need not maximize applications. The research covers recruitment/onboarding interventions beyond public job ads: its support for this particular text rubric is indirect.

**Boundary.** Score visible expectation-setting, not verified truthfulness or mandatory negativity. Some jobs have few unusual downsides. Absence of a negative statement does not establish deception.

1. The ad describes the work exclusively through promotional promises and provides no concrete information about operating demands.
2. The ad mentions demands only through stock phrases such as “fast-paced” or “work under pressure.”
3. The ad describes a concrete operating demand, limitation, or trade-off, but leaves its practical extent unstated.
4. The ad states concrete operating demands and their practical extent, or explicitly explains the ordinary operating pattern and whether common role-specific burdens apply.

**IT application.** Useful disclosures include maintenance versus greenfield work, on-call frequency, migration constraints, and direct customer support. “Rotating on-call one week in six with compensated incidents” is more informative than “ownership mindset.” Do not invent a need to disclose every conceivable burden.

### `inclusiveLanguage`

**Score question:** “Does the advertisement address qualified applicants without identity-based exclusion or stereotyped belonging cues?”

**Evidence.** Gaucher, Friesen, and Kay combined archival analyses with experiments. Masculine wording reduced women’s job appeal, mediated by anticipated belonging rather than perceived skill [R5]. He and Kang’s four field/lab studies, total N = 37,920, found that replacing masculine language with synonymous neutral language increased application rates among women and men less aligned with masculine identities [R6].

**Qualifications and disagreement.** Seong and Parker replicated the earlier appeal effect in start-ups but not established firms [R7]. A Spanish-language technology-platform experiment found more female applicants under gender-neutral language only where relatively few competing ads were also treated; the February 2026 NBER working-paper revision emphasizes spillovers and limited short-run scalability [R8]. Grammatical gender is not the same intervention as English stereotype-coded adjectives.

CIPD recommends behavior-based, unbiased wording and cautions against vague cultural-fit selection [P3]. EEOC identifies explicit identity preferences and discouragement as potential violations under US law [P5]; that is not a legal opinion about Ukrainian employers. Kanij et al.’s software-specific pilot cautions that word-based detectors can incorrectly flag occupational terms such as “analyst” [R11].

**Boundary.** Explicit exclusions are observable; latent bias and actual inclusion are not fully recoverable from text. Retain protected-characteristic restrictions for human review of jurisdiction and possible lawful exceptions. Do not penalize legitimate language proficiency, work authorization, or technical terminology automatically.

1. The ad explicitly welcomes or excludes applicants based on a personal identity unrelated to a stated occupational constraint, or uses insulting identity-based language.
2. The ad contains no explicit identity restriction but describes the desired person through stereotyped belonging cues, such as a “young native-born team” seeking someone “just like us.”
3. The ad contains no explicit identity restriction or stereotyped belonging cue, but relies on undefined personal-fit or innate-brilliance language to describe suitability.
4. The ad addresses applicants through job-related capabilities and behaviors, without explicit identity restrictions, stereotyped belonging cues, or undefined personal-fit/innate-brilliance criteria.

**IT application.** Do not count “analyst,” “architecture,” or “lead engineer” as automatic bias. Evaluate Ukrainian/English grammatical and semantic context separately. An equal-opportunity footer does not cancel an exclusion elsewhere.

### `readability`

**Score question:** “Can the intended candidate locate and understand the substantive information without avoidable decoding?”

**Evidence.** Indeed recommends clear external-facing titles and standard experience labels rather than internal grades such as “VI” [P2]. Its posting rules discourage clickbait titles [P4]. SHRM recommends standardized structure for job descriptions [P4a]. These are authoritative practices, but the reviewed sources do not establish a universal optimal word count, school-grade readability threshold, or isolated causal effect of headings.

**Boundary.** Score communication mechanics only. Missing salary is not a readability defect. Domain terms familiar to qualified candidates are not avoidable jargon; emojis, warmth, and a conversational voice are not inherently unprofessional.

1. Broken markup, corrupted text, fragments, or unexplained internal labels prevent recovery of the ad’s central meaning.
2. The central meaning can be recovered, but unrelated topics are interleaved in dense text or unexplained internal jargon repeatedly obstructs interpretation.
3. The main topics are separated and sentences are intelligible, but repeated passages or unexplained internal shorthand make candidates reread to recover substantive information.
4. The main topics are readily locatable, substantive statements are intelligible, and there is no repeated boilerplate or unexplained internal shorthand obstructing comprehension.

**IT application.** Preserve readable source formatting during ingestion. Do not penalize an employer for line breaks lost by a scraper or for English influenced by another language when meaning remains clear.

### `internalConsistency`

**Score question:** “Can the advertisement’s statements about the same role all be true under its stated conditions?”

**Evidence.** Indeed requires truthful job details, including location, duties, and recruiter-versus-employer status [P4]. Internal coherence is a necessary but insufficient text-only check on truthful communication. No isolated causal study of contradictory IT advertisements was verified for this review; the dimension and levels are operational inferences, not a published scale.

**Boundary.** Judge contradictions within supplied material, not factual accuracy outside it. Missing information is not contradiction.

1. The ad states mutually exclusive core terms with no qualifier—for example, “fully remote, no office attendance” and “office attendance required daily.”
2. The ad assigns incompatible statuses to another substantive term, such as labeling the same capability both mandatory and unnecessary, without resolving which applies.
3. The ad presents apparently conflicting terms whose reconciliation depends on an unstated distinction between teams, locations, dates, or alternatives.
4. The ad’s substantive statements can coexist as written; any conditional, alternative, or changing arrangements are explicitly distinguished.

Apply the lowest matching adverse level before level 4. These levels order the practical consequence of unresolved conflicts, not the number of inconsistencies.

**IT application.** “Junior” plus independent architecture ownership is a review prompt, not a logical contradiction by itself: seniority labels vary. Java and JavaScript together can be legitimate. Distinguish current stack from migration target.

### `applicationProcessDisclosure`

**Score question:** “Can an applicant tell how to apply and what selection activities to expect?”

**Evidence.** Indeed says applications should be accessible and transparent, and should not require complicated steps to begin [P4]. CIPD recommends accessible scheduling and reasonable adjustments during recruitment [P3]. Recruitment-process perceptions predict attraction in broader meta-analytic evidence [R2], but that does not isolate the effect of listing interview stages in the advertisement.

**Boundary.** Score disclosure, not the actual fairness, speed, or accessibility of an external application system. A supplied platform application control counts as an application route.

1. The supplied posting gives neither an identifiable application route nor actionable submission instructions.
2. The posting identifies how to apply, but says nothing about subsequent selection activities.
3. The posting identifies how to apply and names selection activities, but leaves their sequence or any stated assessment’s expected effort unspecified.
4. The posting identifies how to apply and the sequence of selection activities, and states the expected effort for assessments or explicitly says that no assessment is required.

**IT application.** A take-home task’s expected hours matter more than “short test.” Do not infer a hidden take-home task when none is mentioned. Do not require external application links on Djinni: its own guide prohibits external job links in brief/full descriptions [P1].

## 4. Dimensions considered but rejected

| Candidate dimension                                              | Observable from ad text           | Why not a separate automatic score                                                                                                                                                          |
| ---------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overall professionalism, polish, or attractiveness               | Partly                            | A broad impression mixes disclosure, job desirability, identity cues, and employer prestige; it defeats one-dimension scoring.                                                              |
| Organizational attractiveness or intention to apply              | No, as population outcomes        | These are applicant responses, not intrinsic text properties. R1/R2 show them as outcomes or mediators; do not ask the model to impersonate a universal applicant.                          |
| Applicant quality or expected job performance                    | No                                | Requires applicant/hiring data and a defined quality criterion. R4 and R10 show why more applications cannot be substituted for better applicants.                                          |
| Actual truthfulness, scam status, or vacancy genuineness         | No, except textual warning signs  | Indeed requires genuine, truthful vacancies [P4], but coherent copy is not verification of the employer, vacancy, pay, or employment conditions.                                            |
| Fully realistic job preview                                      | No                                | Text reveals disclosed expectations, not all actual demands. Retain only the limited `realisticExpectationDisclosure` proxy.                                                                |
| Absolute requirement inflation                                   | Partly                            | Necessity needs job analysis; feasibility may need technology-release history or labor-market evidence. Retain relevance/priority proxies, not “too many tools” heuristics.                 |
| Salary competitiveness, fairness, or legal compliance            | No                                | Requires occupation, seniority, location, contract, tax, and jurisdiction data. Score disclosure instead.                                                                                   |
| English gender-word count or a universal bias-decoder score      | Yes as a count, not as valid bias | R7/R8 show context dependence; R11 demonstrates domain-term false positives. No automatic transfer of an English lexicon to Ukrainian ads.                                                  |
| Universal shortness or reading-grade target                      | Yes as a statistic                | No validated optimum identified here. Formula scores can punish necessary technical terms and multilingual writing. Score actual comprehension obstacles.                                   |
| “Culture fit” or enthusiasm                                      | Partly                            | Perceived fit helps explain attraction [R1/R2], but selecting people for similarity can undermine inclusion [P3]. Neither enthusiasm nor cultural sameness defines quality.                 |
| Benefits generosity or perks count                               | Partly                            | Rewards affect desirability but vary by applicant and employment context. Concrete benefits may support context/expectation disclosure; count neither pizza nor equity as proof of quality. |
| Stack modernity, fashionable practices, remote-first status      | Partly                            | These describe the opportunity, not the quality of its advertisement. A clear legacy-maintenance or on-site role can be an excellent ad.                                                    |
| Employer prestige, external reputation, or claimed DEI sincerity | No                                | Requires outside evidence; attractive branding and an equal-opportunity statement are not verified working conditions.                                                                      |
| Broad “completeness”                                             | Yes relative to a checklist       | Would duplicate the specific disclosure dimensions. Do not add it to the aggregate.                                                                                                         |

### Remaining evidence gaps

No Ukrainian/Djinni-specific causal validation of these rubric levels was verified. The Djinni guide is direct platform guidance, not an independent experiment. Software-specific research included here is exploratory: Kanij et al. surveyed 44 practitioners and piloted review on four advertisements [R11], rather than establishing hiring effects. Strong claims about salary disclosure, keyword removal, requirement counts, and ideal length should therefore not be generalized to this population without validation.

The dimensions intentionally separate informed self-selection from maximum attraction. An honest ad can deter unsuitable applicants; a persuasive but vague ad can attract many. A useful evaluation dataset should collect both human disclosure judgments and downstream applicant-fit outcomes rather than calibrating solely to clicks or application counts.

## 5. Sources

### Research

- **[R1]** Roberson, Q. M., Collins, C. J., & Oreg, S. (2005). “The Effects of Recruitment Message Specificity on Applicant Attraction to Organizations.” _Journal of Business and Psychology, 19_, 319–339. https://doi.org/10.1007/s10869-004-2231-1. Publisher abstract reports the 171-job-seeker experiment and fit mediation.
- **[R2]** Chapman, D. S., Uggerslev, K. L., Carroll, S. A., Piasentin, K. A., & Jones, D. A. (2005). “Applicant attraction to organizations and job choice: A meta-analytic review of the correlates of recruiting outcomes.” _Journal of Applied Psychology, 90_(5), 928–944. https://doi.org/10.1037/0021-9010.90.5.928. Indexed abstract: https://pubmed.ncbi.nlm.nih.gov/16162065/. Meta-analysis, 71 studies and 667 coefficients; broader recruitment evidence, not ad-copy-only effects.
- **[R3]** Earnest, D. R., Allen, D. G., & Landis, R. S. (2011). “Mechanisms Linking Realistic Job Previews with Turnover: A Meta-Analytic Path Analysis.” _Personnel Psychology, 64_(4), 865–897. https://doi.org/10.1111/j.1744-6570.2011.01230.x. Publisher text reports 52 studies, roughly 17,000 participants, and honesty as the primary turnover mechanism.
- **[R4]** Abraham, L., Hallermeier, J., & Stein, A. (2024). “Words Matter: Experimental Evidence from Job Applications.” _Journal of Economic Behavior & Organization, 225_, 348–391. https://doi.org/10.1016/j.jebo.2024.06.013. Author-institution research summary: https://www.rand.org/pubs/external_publications/EP70613.html. Primary study abstract reports the Uber randomization, 7% application increase, and gender-specific skill-composition results.
- **[R5]** Gaucher, D., Friesen, J., & Kay, A. C. (2011). “Evidence That Gendered Wording in Job Advertisements Exists and Sustains Gender Inequality.” _Journal of Personality and Social Psychology, 101_(1), 109–128. https://doi.org/10.1037/a0022530. Paper: https://ideas.wharton.upenn.edu/wp-content/uploads/2018/07/Gaucher-Friesen-Kay-2011.pdf. Distinguishes belonging and job appeal from perceived skill.
- **[R6]** He, J. C., & Kang, S. K. (2025). “Debiasing job ads by replacing masculine language increases gender diversity of applicant pools.” _Proceedings of the National Academy of Sciences, 122_(7), e2409854122. https://doi.org/10.1073/pnas.2409854122. https://pubmed.ncbi.nlm.nih.gov/39928868/. Four multimethod studies, total N = 37,920.
- **[R7]** Seong, M., & Parker, S. C. (2024; first published online November 27, 2023). “Does gendered wording in job advertisements deter women from joining start-ups? A replication and extension of Gaucher, Friesen, and Kay (2011).” _Strategic Entrepreneurship Journal, 18_(2), 286–305. https://doi.org/10.1002/sej.1489. Publisher abstract reports replication in start-ups but not established firms.
- **[R8]** Del Carpio, L., & Fujiwara, T. (2023; revised February 2026). “Spillovers and Scalability in Job Ad Experiments: Evidence from Gender-Neutral Language.” _NBER Working Paper 31314_. https://doi.org/10.3386/w31314; https://www.nber.org/papers/w31314. February 6, 2026 manuscript: https://www.princeton.edu/~fujiwara/papers/gn_language.pdf. Working paper, not peer-reviewed publication; technology-platform field experiment and complementary experiment.
- **[R9]** Belot, M., Kircher, P., & Muller, P. (2022). “How Wage Announcements Affect Job Search—A Field Experiment.” _American Economic Journal: Macroeconomics, 14_(4), 1–67. https://doi.org/10.1257/mac.20200116. Official article/abstract: https://www.aeaweb.org/articles?id=10.1257/mac.20200116. Randomizes advertised wage levels, not merely disclosure.
- **[R10]** Balgova, M., Tekleselassie, T., Hensel, L., & Witte, M. J. (2025). “Wage Information and Applicant Selection.” _IZA Discussion Paper 18220_. https://docs.iza.org/dp18220.pdf. October 2025 working paper; authors note randomized author order. Within-vacancy wage-information experiment in Addis Ababa; findings should not be treated as Ukrainian IT estimates.
- **[R11]** Kanij, T., Grundy, J., McIntosh, J., Sarma, A., & Aniruddha, G. (2022). “A New Approach Towards Ensuring Gender Inclusive SE Job Advertisements.” _2022 IEEE/ACM 44th International Conference on Software Engineering: Software Engineering in Society (ICSE-SEIS)_, 1–11. https://doi.org/10.1109/ICSE-SEIS55304.2022.9793874. Official abstract: https://www.computer.org/csdl/proceedings-article/icse-seis/2022/959400a001/1EmrgmV2yGc. Author-hosted manuscript: https://nzjohng.github.io/publications/papers/icse2022_3.pdf. Exploratory survey/pilot; the manuscript’s reference-format template contains a conflicting year, so the official proceedings year is used.

### Official practitioner and government guidance

- **[P1]** Djinni. (n.d.). “Job posting,” _Guide_, §4.1. https://guide.djinni.co/job-posting. Recommendations cover project, team, requirements, benefits, geography, relocation, experience, English, and salary fields. Public salary is optional according to this guide; its application-volume statement is an unquantified platform claim.
- **[P2]** Indeed for Employers. (n.d.). “How To Write a Job Description.” Reviewed by Joe Scotto, HR leader. https://www.indeed.com/hire/how-to-write-a-job-description. Official advice on recognizable titles, company summary, location, responsibilities, and day-to-day work; not a peer-reviewed causal study.
- **[P3]** CIPD. (2024, November 8, displayed guide date). “People manager guide: Inclusive recruitment.” https://www.cipd.org/en/knowledge/guides/inclusive-recruitment-guidance-for-managers/. Official guidance on specific behavior-based requirements, reducing unnecessary requirements, biased wording, cultural-fit cautions, flexible working, salary disclosure/negotiability, and accessible recruitment.
- **[P4]** Indeed for Employers. (n.d.). “Job Posting Guidelines.” https://uk.indeed.com/hire/job-posting-guidelines. Official rules/guidance on genuine vacancies, nondiscrimination, truthful details, non-clickbait titles, and accessible/transparent applications.
- **[P4a]** SHRM. (n.d.). “Job Description Guide.” https://www.shrm.org/topics-tools/tools/job-descriptions. Official overview of role analysis, essential functions, standardized components, and internal approval. Its signature/disclaimer recommendations concern internal job descriptions and are **not** imported as requirements for public ads. References to SHRM under `roleSpecificity` and `requirementRelevance` refer to this source.
- **[P5]** U.S. Equal Employment Opportunity Commission. (n.d.). “Prohibited Employment Policies/Practices.” https://www.eeoc.gov/prohibited-employment-policiespractices. Official US guidance on discriminatory advertisements, recruitment, job-related tests, and reasonable accommodation. Used for the principle of avoiding irrelevant identity exclusions, not as a statement of Ukrainian law.
