CREATE SCHEMA "job_list";
--> statement-breakpoint
CREATE SCHEMA "pipeline";
--> statement-breakpoint
CREATE SCHEMA "postings";
--> statement-breakpoint
CREATE SCHEMA "profile";
--> statement-breakpoint
CREATE SCHEMA "resume_export";
--> statement-breakpoint
CREATE TABLE "job_list"."artifacts" (
	"profile_id" uuid,
	"id" uuid,
	"job_id" text NOT NULL,
	"kind" text NOT NULL,
	"direction" text,
	"title" text,
	"body" text NOT NULL,
	"date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artifacts_pkey" PRIMARY KEY("profile_id","id")
);
--> statement-breakpoint
CREATE TABLE "job_list"."entries" (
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
	"interviewing_at" timestamp with time zone,
	"offer_at" timestamp with time zone,
	"accepted_at" timestamp with time zone,
	"rejected_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	"applied_resume_version_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entries_pkey" PRIMARY KEY("profile_id","job_id")
);
--> statement-breakpoint
CREATE TABLE "job_list"."entry_labels" (
	"profile_id" uuid,
	"job_id" text,
	"label_id" uuid,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entry_labels_pkey" PRIMARY KEY("profile_id","job_id","label_id")
);
--> statement-breakpoint
CREATE TABLE "job_list"."jobs" (
	"job_id" text PRIMARY KEY,
	"posting_revision" bigint,
	"title" text,
	"company" text,
	"url" text,
	"date_posted" timestamp with time zone,
	"last_fetched_at" timestamp with time zone,
	"offline" boolean,
	"salary" jsonb,
	"employment_type" text,
	"location_types" text[],
	"candidate_countries" text[],
	"analysis_revision" bigint,
	"job_classifiers" jsonb DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_list"."labels" (
	"id" uuid PRIMARY KEY,
	"profile_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_list"."match_list_items" (
	"resume_version_id" text,
	"job_id" text,
	"profile_id" uuid NOT NULL,
	"revision" bigint NOT NULL,
	"assessment_status" text,
	"required_met" integer,
	"required_not_met" integer,
	"required_unknown" integer,
	"preferred_met" integer,
	"preferred_not_met" integer,
	"preferred_unknown" integer,
	"assessed_as_of" text,
	"classifier_results" jsonb DEFAULT '{}' NOT NULL,
	CONSTRAINT "match_list_items_pkey" PRIMARY KEY("resume_version_id","job_id")
);
--> statement-breakpoint
CREATE TABLE "note_tags" (
	"user_id" text,
	"note_id" uuid,
	"tag" text,
	"note_seq" bigint NOT NULL,
	CONSTRAINT "note_tags_pkey" PRIMARY KEY("user_id","note_id","tag")
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"id" uuid,
	"user_id" text,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"snippet" text NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "notes_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "notes_pkey" PRIMARY KEY("user_id","id")
);
--> statement-breakpoint
CREATE TABLE "pipeline"."import_log" (
	"profile_id" uuid,
	"job_id" text,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_log_pkey" PRIMARY KEY("profile_id","job_id")
);
--> statement-breakpoint
CREATE TABLE "pipeline"."import_pages" (
	"import_id" uuid,
	"page_key" text,
	"url" text NOT NULL,
	"kind" text NOT NULL,
	"seed_key" text NOT NULL,
	"parent_key" text,
	"seq" bigserial,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempt" integer DEFAULT 0 NOT NULL,
	"is_new" boolean,
	"links_found" integer,
	"error" text,
	CONSTRAINT "import_pages_pkey" PRIMARY KEY("import_id","page_key")
);
--> statement-breakpoint
CREATE TABLE "pipeline"."imports" (
	"id" uuid PRIMARY KEY,
	"profile_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pipeline"."job_analyses" (
	"job_id" text PRIMARY KEY,
	"structured" jsonb,
	"classifier_results" jsonb DEFAULT '{}' NOT NULL,
	"revision" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pipeline"."matches" (
	"resume_version_id" text,
	"job_id" text,
	"profile_id" uuid NOT NULL,
	"assessment_status" text,
	"criterion_assessments" jsonb,
	"assessed_as_of" text,
	"classifier_results" jsonb,
	"required_met" integer,
	"required_not_met" integer,
	"required_unknown" integer,
	"preferred_met" integer,
	"preferred_not_met" integer,
	"preferred_unknown" integer,
	"revision" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matches_pkey" PRIMARY KEY("resume_version_id","job_id")
);
--> statement-breakpoint
CREATE TABLE "pipeline"."resume_analyses" (
	"resume_version_id" text PRIMARY KEY,
	"profile_id" uuid NOT NULL,
	"status" text NOT NULL,
	"structured" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postings"."jobs" (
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
	"revision" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile"."profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL UNIQUE,
	"country" text,
	"employment_types" text[] DEFAULT '{}'::text[] NOT NULL,
	"location_types" text[] DEFAULT '{}'::text[] NOT NULL,
	"languages" jsonb DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile"."resume_versions" (
	"id" text PRIMARY KEY,
	"resume_id" text NOT NULL,
	"parent_id" text,
	"target_job_id" text,
	"title" text NOT NULL,
	"text_status" text NOT NULL,
	"markdown" text,
	"non_matchable" boolean DEFAULT false NOT NULL,
	"matching_stopped_at" timestamp with time zone,
	"creation_invocation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "resume_versions_resume_id_id_unique" UNIQUE("resume_id","id"),
	CONSTRAINT "resume_versions_original_global" CHECK ("parent_id" IS NOT NULL OR "target_job_id" IS NULL)
);
--> statement-breakpoint
CREATE TABLE "profile"."resumes" (
	"id" text PRIMARY KEY,
	"profile_id" uuid NOT NULL,
	"title" text NOT NULL,
	"creation_invocation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "resume_export"."filled_templates" (
	"resume_version_id" text PRIMARY KEY,
	"markdown_sha256" text NOT NULL,
	"template" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "artifacts_entry_idx" ON "job_list"."artifacts" ("profile_id","job_id");--> statement-breakpoint
CREATE INDEX "entries_listed_idx" ON "job_list"."entries" ("profile_id") WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX "entry_labels_label_idx" ON "job_list"."entry_labels" ("profile_id","label_id","job_id");--> statement-breakpoint
CREATE INDEX "jobs_date_posted_job_id_idx" ON "job_list"."jobs" ("date_posted" DESC,"job_id") WHERE "posting_revision" is not null;--> statement-breakpoint
CREATE INDEX "match_list_items_job_id_idx" ON "job_list"."match_list_items" ("job_id","resume_version_id");--> statement-breakpoint
CREATE INDEX "match_list_items_profile_id_job_id_idx" ON "job_list"."match_list_items" ("profile_id","job_id");--> statement-breakpoint
CREATE INDEX "note_tags_user_tag_seq_idx" ON "note_tags" ("user_id","tag","note_seq");--> statement-breakpoint
CREATE INDEX "notes_live_user_seq_idx" ON "notes" ("user_id","seq") WHERE ("deleted_at" is null);--> statement-breakpoint
CREATE INDEX "import_log_job_id_profile_id_idx" ON "pipeline"."import_log" ("job_id","profile_id");--> statement-breakpoint
CREATE INDEX "import_pages_seed_idx" ON "pipeline"."import_pages" ("import_id","seed_key","seq");--> statement-breakpoint
CREATE INDEX "import_pages_parent_idx" ON "pipeline"."import_pages" ("import_id","parent_key");--> statement-breakpoint
CREATE INDEX "imports_profile_id_created_at_idx" ON "pipeline"."imports" ("profile_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "matches_job_id_idx" ON "pipeline"."matches" ("job_id","resume_version_id");--> statement-breakpoint
CREATE INDEX "resume_analyses_profile_id_idx" ON "pipeline"."resume_analyses" ("profile_id","resume_version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "resume_versions_one_original_per_resume" ON "profile"."resume_versions" ("resume_id") WHERE ("parent_id" is null);--> statement-breakpoint
ALTER TABLE "job_list"."artifacts" ADD CONSTRAINT "artifacts_entry_fk" FOREIGN KEY ("profile_id","job_id") REFERENCES "job_list"."entries"("profile_id","job_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "job_list"."entry_labels" ADD CONSTRAINT "entry_labels_label_id_labels_id_fkey" FOREIGN KEY ("label_id") REFERENCES "job_list"."labels"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "job_list"."entry_labels" ADD CONSTRAINT "entry_labels_entry_fk" FOREIGN KEY ("profile_id","job_id") REFERENCES "job_list"."entries"("profile_id","job_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "note_tags" ADD CONSTRAINT "note_tags_note_fk" FOREIGN KEY ("user_id","note_id") REFERENCES "notes"("user_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "pipeline"."import_pages" ADD CONSTRAINT "import_pages_import_id_imports_id_fkey" FOREIGN KEY ("import_id") REFERENCES "pipeline"."imports"("id");--> statement-breakpoint
ALTER TABLE "profile"."resume_versions" ADD CONSTRAINT "resume_versions_resume_id_resumes_id_fkey" FOREIGN KEY ("resume_id") REFERENCES "profile"."resumes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "profile"."resume_versions" ADD CONSTRAINT "resume_versions_parent_fk" FOREIGN KEY ("resume_id","parent_id") REFERENCES "profile"."resume_versions"("resume_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "profile"."resumes" ADD CONSTRAINT "resumes_profile_id_profiles_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profile"."profiles"("id") ON DELETE CASCADE;
