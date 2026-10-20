CREATE TABLE "candidates" (
	"id" text PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"title" text NOT NULL,
	"status" text NOT NULL,
	"markdown" text,
	"country" text,
	"employment_types" text[] DEFAULT '{}' NOT NULL,
	"location_types" text[] DEFAULT '{}' NOT NULL,
	"languages" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"structured" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "job_candidate_fit_labels" (
	"job_id" text NOT NULL,
	"candidate_id" text NOT NULL,
	"label_id" uuid NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_candidate_fit_labels_candidate_id_job_id_label_id_pk" PRIMARY KEY("candidate_id","job_id","label_id")
);
--> statement-breakpoint
CREATE TABLE "job_candidate_fits" (
	"job_id" text NOT NULL,
	"candidate_id" text NOT NULL,
	"match_status" text NOT NULL,
	"criterion_matches" jsonb,
	"classifier_results" jsonb,
	"seen_at" timestamp with time zone,
	"stage" text,
	"stage_changed_at" timestamp with time zone,
	"hidden_at" timestamp with time zone,
	"starred_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_candidate_fits_candidate_id_job_id_pk" PRIMARY KEY("candidate_id","job_id")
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
CREATE TABLE "profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "profiles_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_candidate_fit_labels" ADD CONSTRAINT "job_candidate_fit_labels_label_id_labels_id_fk" FOREIGN KEY ("label_id") REFERENCES "public"."labels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_candidate_fit_labels" ADD CONSTRAINT "jcfl_fit_fk" FOREIGN KEY ("candidate_id","job_id") REFERENCES "public"."job_candidate_fits"("candidate_id","job_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_candidate_fits" ADD CONSTRAINT "job_candidate_fits_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_candidate_fits" ADD CONSTRAINT "job_candidate_fits_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labels" ADD CONSTRAINT "labels_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;