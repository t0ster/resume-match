CREATE TABLE "jobs" (
	"id" text PRIMARY KEY,
	"title" text NOT NULL,
	"company" text NOT NULL,
	"url" text NOT NULL,
	"date_posted" timestamp with time zone NOT NULL,
	"last_fetched_at" timestamp with time zone NOT NULL,
	"offline" boolean DEFAULT false NOT NULL,
	"markdown" text NOT NULL,
	"salary" jsonb,
	"employment_type" text,
	"location_types" text[] DEFAULT '{}'::text[] NOT NULL,
	"candidate_countries" text[] DEFAULT '{}'::text[] NOT NULL,
	"meta" jsonb DEFAULT '{}' NOT NULL,
	"structured" jsonb,
	"classifier_results" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "labels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"profile_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile_job_labels" (
	"profile_id" uuid,
	"job_id" text,
	"label_id" uuid,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profile_job_labels_pkey" PRIMARY KEY("profile_id","job_id","label_id")
);
--> statement-breakpoint
CREATE TABLE "profile_jobs" (
	"profile_id" uuid,
	"job_id" text,
	"seen_at" timestamp with time zone,
	"stage" text,
	"stage_changed_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"trashed_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"starred_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profile_jobs_pkey" PRIMARY KEY("profile_id","job_id")
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL UNIQUE,
	"country" text,
	"employment_types" text[] DEFAULT '{}'::text[] NOT NULL,
	"location_types" text[] DEFAULT '{}'::text[] NOT NULL,
	"languages" jsonb DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "resume_version_jobs" (
	"resume_version_id" text,
	"job_id" text,
	"assessment_status" text NOT NULL,
	"criterion_assessments" jsonb,
	"assessed_as_of" text,
	"classifier_results" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resume_version_jobs_pkey" PRIMARY KEY("resume_version_id","job_id")
);
--> statement-breakpoint
CREATE TABLE "resume_versions" (
	"id" text PRIMARY KEY,
	"resume_id" text NOT NULL,
	"parent_id" text,
	"status" text NOT NULL,
	"markdown" text,
	"structured" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resume_versions_resume_id_id_unique" UNIQUE("resume_id","id")
);
--> statement-breakpoint
CREATE TABLE "resumes" (
	"id" text PRIMARY KEY,
	"profile_id" uuid NOT NULL,
	"title" text NOT NULL,
	"creation_invocation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "todos" (
	"id" uuid,
	"user_id" text,
	"title" text NOT NULL,
	"completed" boolean DEFAULT false NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "todos_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "todos_pkey" PRIMARY KEY("user_id","id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "resume_versions_one_original_per_resume" ON "resume_versions" ("resume_id") WHERE ("parent_id" is null);--> statement-breakpoint
CREATE INDEX "todos_live_user_seq_idx" ON "todos" ("user_id","seq") WHERE ("deleted_at" is null);--> statement-breakpoint
CREATE INDEX "todos_live_user_completed_seq_idx" ON "todos" ("user_id","completed","seq") WHERE ("deleted_at" is null);--> statement-breakpoint
ALTER TABLE "labels" ADD CONSTRAINT "labels_profile_id_profiles_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "profile_job_labels" ADD CONSTRAINT "profile_job_labels_label_id_labels_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "profile_job_labels" ADD CONSTRAINT "profile_job_labels_profile_job_fk" FOREIGN KEY ("profile_id","job_id") REFERENCES "profile_jobs"("profile_id","job_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "profile_jobs" ADD CONSTRAINT "profile_jobs_profile_id_profiles_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "profile_jobs" ADD CONSTRAINT "profile_jobs_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "resume_version_jobs" ADD CONSTRAINT "resume_version_jobs_resume_version_id_resume_versions_id_fkey" FOREIGN KEY ("resume_version_id") REFERENCES "resume_versions"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "resume_version_jobs" ADD CONSTRAINT "resume_version_jobs_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "resume_versions" ADD CONSTRAINT "resume_versions_resume_id_resumes_id_fkey" FOREIGN KEY ("resume_id") REFERENCES "resumes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "resume_versions" ADD CONSTRAINT "resume_versions_parent_fk" FOREIGN KEY ("resume_id","parent_id") REFERENCES "resume_versions"("resume_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "resumes" ADD CONSTRAINT "resumes_profile_id_profiles_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE;