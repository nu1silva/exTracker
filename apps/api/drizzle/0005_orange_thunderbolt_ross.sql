ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_key" UNIQUE("user_id","id");
--> statement-breakpoint
CREATE TABLE "records" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"date" date NOT NULL,
	"description" text,
	"account_id" uuid NOT NULL,
	"amount_minor" bigint NOT NULL,
	"category_id" uuid,
	"category_kind" text,
	"to_account_id" uuid,
	"to_amount_minor" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "records_kind_check" CHECK ("records"."kind" in ('expense', 'income', 'transfer', 'refund')),
	CONSTRAINT "records_amount_check" CHECK ("records"."amount_minor" between 1 and 9999999999999 and ("records"."to_amount_minor" is null or "records"."to_amount_minor" between 1 and 9999999999999)),
	CONSTRAINT "records_shape_check" CHECK (case when "records"."kind" = 'transfer'
        then "records"."category_id" is null and "records"."category_kind" is null
          and "records"."to_account_id" is not null and "records"."to_account_id" <> "records"."account_id"
          and "records"."to_amount_minor" is not null
        else "records"."category_id" is not null
          and "records"."category_kind" is not null
          and "records"."category_kind" = case when "records"."kind" = 'income' then 'income' else 'expense' end
          and "records"."to_account_id" is null and "records"."to_amount_minor" is null
      end)
);
--> statement-breakpoint
ALTER TABLE "records" ADD CONSTRAINT "records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "records" ADD CONSTRAINT "records_account_fk" FOREIGN KEY ("user_id","account_id") REFERENCES "public"."accounts"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "records" ADD CONSTRAINT "records_to_account_fk" FOREIGN KEY ("user_id","to_account_id") REFERENCES "public"."accounts"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "records" ADD CONSTRAINT "records_category_fk" FOREIGN KEY ("user_id","category_kind","category_id") REFERENCES "public"."categories"("user_id","kind","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "records_user_date_idx" ON "records" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "records_account_date_idx" ON "records" USING btree ("account_id","date");--> statement-breakpoint
CREATE INDEX "records_to_account_date_idx" ON "records" USING btree ("to_account_id","date") WHERE "records"."to_account_id" is not null;--> statement-breakpoint
CREATE INDEX "records_category_idx" ON "records" USING btree ("category_id") WHERE "records"."category_id" is not null;