CREATE TABLE "budget_categories" (
	"user_id" uuid NOT NULL,
	"budget_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"category_kind" text DEFAULT 'expense' NOT NULL,
	CONSTRAINT "budget_categories_pkey" PRIMARY KEY("user_id","category_id"),
	CONSTRAINT "budget_categories_category_kind_check" CHECK ("budget_categories"."category_kind" = 'expense')
);
--> statement-breakpoint
CREATE TABLE "budgets" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"limit_minor" bigint NOT NULL,
	"currency" text NOT NULL,
	"type" text DEFAULT 'day_to_day' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budgets_user_id_key" UNIQUE("user_id","id"),
	CONSTRAINT "budgets_limit_check" CHECK ("budgets"."limit_minor" between 1 and 9999999999999),
	CONSTRAINT "budgets_currency_check" CHECK ("budgets"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "budgets_type_check" CHECK ("budgets"."type" in ('day_to_day', 'fixed'))
);
--> statement-breakpoint
ALTER TABLE "budget_categories" ADD CONSTRAINT "budget_categories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD CONSTRAINT "budget_categories_budget_fk" FOREIGN KEY ("user_id","budget_id") REFERENCES "public"."budgets"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_categories" ADD CONSTRAINT "budget_categories_category_fk" FOREIGN KEY ("user_id","category_kind","category_id") REFERENCES "public"."categories"("user_id","kind","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "budget_categories_budget_idx" ON "budget_categories" USING btree ("budget_id");--> statement-breakpoint
CREATE UNIQUE INDEX "budgets_user_name_key" ON "budgets" USING btree ("user_id",lower("name"));