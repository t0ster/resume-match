/**
 * Salary extraction from Job Markdown, for jobs whose source states no salary; `JobSources.fetchJob`
 * applies it to fetched jobs, and backfills apply it to stored Job Markdown.
 *
 * @packageDocumentation
 */
export { extractSalary } from "./lib/sources/salary";
