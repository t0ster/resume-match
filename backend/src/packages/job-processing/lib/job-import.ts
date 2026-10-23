/**
 * Fetches the job posting at `url`, stores the job, and prepares it for matching: its structured
 * job and job classifier results. Returns the job ID.
 */
export async function importJobFromUrl(url: string): Promise<string> {}

/**
 * Matches a ready resume against an imported job: adds the job to the resume's job list with its
 * match and resume–job classifier results.
 */
export async function matchImportedJob(resumeId: string, jobId: string): Promise<void> {}
