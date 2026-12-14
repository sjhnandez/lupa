CREATE TYPE "public"."account_kind" AS ENUM('checking', 'credit', 'savings');--> statement-breakpoint
CREATE TYPE "public"."category_flow" AS ENUM('expense', 'income', 'transfer');--> statement-breakpoint
CREATE TYPE "public"."request_source" AS ENUM('recorded', 'cache', 'live');--> statement-breakpoint
CREATE TYPE "public"."transaction_kind" AS ENUM('purchase', 'refund', 'income', 'transfer', 'fee', 'interest');--> statement-breakpoint
CREATE TYPE "public"."week_start" AS ENUM('sun', 'mon');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"dataset_id" text NOT NULL,
	"kind" "account_kind" NOT NULL,
	"name_en" text NOT NULL,
	"name_es" text NOT NULL,
	"last4" char(4) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_budget" (
	"period" text PRIMARY KEY NOT NULL,
	"cap_usd" numeric(12, 6) NOT NULL,
	"reserved_usd" numeric(12, 6) DEFAULT '0' NOT NULL,
	"spent_usd" numeric(12, 6) DEFAULT '0' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"route" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_requests" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ai_requests_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"route" text NOT NULL,
	"source" "request_source" NOT NULL,
	"dataset_id" text,
	"locale" text NOT NULL,
	"question" text,
	"spec_hash" text,
	"result_kind" text,
	"error_code" text,
	"model" text,
	"ai_version" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cache_read_tokens" integer DEFAULT 0 NOT NULL,
	"cache_write_tokens" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(12, 6) DEFAULT '0' NOT NULL,
	"latency_ms" integer,
	"tool_calls" integer DEFAULT 0 NOT NULL,
	"ip_hash" text
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" text PRIMARY KEY NOT NULL,
	"parent_id" text,
	"name_en" text NOT NULL,
	"name_es" text NOT NULL,
	"flow" "category_flow" NOT NULL,
	"sort" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "datasets" (
	"id" text PRIMARY KEY NOT NULL,
	"label_en" text NOT NULL,
	"label_es" text NOT NULL,
	"currency" char(3) NOT NULL,
	"region" char(2) NOT NULL,
	"time_zone" text NOT NULL,
	"week_start" "week_start" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deploy_target" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"production_host" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deploy_target_one_row" CHECK ("deploy_target"."id")
);
--> statement-breakpoint
CREATE TABLE "materialized_days" (
	"dataset_id" text NOT NULL,
	"day" date NOT NULL,
	CONSTRAINT "materialized_days_dataset_id_day_pk" PRIMARY KEY("dataset_id","day")
);
--> statement-breakpoint
CREATE TABLE "merchants" (
	"id" text PRIMARY KEY NOT NULL,
	"dataset_id" text NOT NULL,
	"name" text NOT NULL,
	"aliases" text[] DEFAULT '{}'::text[] NOT NULL,
	"descriptor" text NOT NULL,
	"category_id" text NOT NULL,
	"long_tail" boolean DEFAULT false NOT NULL,
	"search_text" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text NOT NULL,
	"bucket" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rate_limits_key_bucket_pk" PRIMARY KEY("key","bucket")
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" text PRIMARY KEY NOT NULL,
	"dataset_id" text NOT NULL,
	"account_id" text NOT NULL,
	"posted_on" date NOT NULL,
	"merchant_id" text NOT NULL,
	"descriptor" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"category_id" text NOT NULL,
	"kind" "transaction_kind" NOT NULL,
	"ref_txn_id" text
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_dataset_id_datasets_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."datasets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_dataset_id_datasets_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."datasets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_categories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "materialized_days" ADD CONSTRAINT "materialized_days_dataset_id_datasets_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."datasets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchants" ADD CONSTRAINT "merchants_dataset_id_datasets_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."datasets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchants" ADD CONSTRAINT "merchants_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_dataset_id_datasets_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."datasets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_merchant_id_merchants_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."merchants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_cache_expires_at_idx" ON "ai_cache" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "ai_requests_created_at_idx" ON "ai_requests" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "merchants_dataset_idx" ON "merchants" USING btree ("dataset_id");--> statement-breakpoint
CREATE INDEX "merchants_search_text_trgm_idx" ON "merchants" USING gin ("search_text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "transactions_dataset_day_idx" ON "transactions" USING btree ("dataset_id","posted_on");--> statement-breakpoint
CREATE INDEX "transactions_dataset_category_day_idx" ON "transactions" USING btree ("dataset_id","category_id","posted_on");--> statement-breakpoint
CREATE INDEX "transactions_dataset_merchant_day_idx" ON "transactions" USING btree ("dataset_id","merchant_id","posted_on");