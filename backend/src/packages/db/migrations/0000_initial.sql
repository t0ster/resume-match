CREATE TABLE "candidate_job_labels" (
	"job_id" text NOT NULL,
	"candidate_id" text NOT NULL,
	"label_id" uuid NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "candidate_job_labels_candidate_id_job_id_label_id_pk" PRIMARY KEY("candidate_id","job_id","label_id")
);
--> statement-breakpoint
CREATE TABLE "candidate_jobs" (
	"job_id" text NOT NULL,
	"candidate_id" text NOT NULL,
	"seen_at" timestamp with time zone,
	"stage" text,
	"stage_changed_at" timestamp with time zone,
	"hidden_at" timestamp with time zone,
	"starred_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "candidate_jobs_candidate_id_job_id_pk" PRIMARY KEY("candidate_id","job_id")
);
--> statement-breakpoint
CREATE TABLE "candidates" (
	"id" text PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"title" text NOT NULL,
	"country" text,
	"employment_types" text[] DEFAULT '{}' NOT NULL,
	"location_types" text[] DEFAULT '{}' NOT NULL,
	"languages" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"company" text NOT NULL,
	"url" text NOT NULL,
	"date_posted" timestamp with time zone NOT NULL,
	"last_fetched_at" timestamp with time zone NOT NULL,
	"offline" boolean DEFAULT false NOT NULL,
	"markdown" text NOT NULL,
	"salary" jsonb,
	"employment_type" text,
	"location_types" text[] DEFAULT '{}' NOT NULL,
	"candidate_countries" text[] DEFAULT '{}' NOT NULL,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"structured" jsonb,
	"classifier_results" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "labels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"resume_id" text NOT NULL,
	"job_id" text NOT NULL,
	"candidate_id" text NOT NULL,
	"status" text NOT NULL,
	"criterion_assessments" jsonb,
	"as_of" text,
	"classifier_results" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matches_resume_id_job_id_pk" PRIMARY KEY("resume_id","job_id")
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "profiles_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "resumes" (
	"id" text PRIMARY KEY NOT NULL,
	"candidate_id" text NOT NULL,
	"parent_id" text,
	"status" text NOT NULL,
	"markdown" text,
	"structured" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "resumes_candidate_id_id_unique" UNIQUE("candidate_id","id")
);
--> statement-breakpoint
ALTER TABLE "candidate_job_labels" ADD CONSTRAINT "candidate_job_labels_label_id_labels_id_fk" FOREIGN KEY ("label_id") REFERENCES "public"."labels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate_job_labels" ADD CONSTRAINT "cjl_candidate_job_fk" FOREIGN KEY ("candidate_id","job_id") REFERENCES "public"."candidate_jobs"("candidate_id","job_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate_jobs" ADD CONSTRAINT "candidate_jobs_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate_jobs" ADD CONSTRAINT "candidate_jobs_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labels" ADD CONSTRAINT "labels_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_resume_fk" FOREIGN KEY ("candidate_id","resume_id") REFERENCES "public"."resumes"("candidate_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_candidate_job_fk" FOREIGN KEY ("candidate_id","job_id") REFERENCES "public"."candidate_jobs"("candidate_id","job_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resumes" ADD CONSTRAINT "resumes_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resumes" ADD CONSTRAINT "resumes_parent_fk" FOREIGN KEY ("candidate_id","parent_id") REFERENCES "public"."resumes"("candidate_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "resumes_one_root_per_candidate" ON "resumes" USING btree ("candidate_id") WHERE "resumes"."parent_id" is null;