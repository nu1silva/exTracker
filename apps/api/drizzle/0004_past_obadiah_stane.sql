CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"parent_id" uuid,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"color" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_user_kind_id_key" UNIQUE("user_id","kind","id"),
	CONSTRAINT "categories_kind_check" CHECK ("categories"."kind" in ('expense', 'income')),
	CONSTRAINT "categories_color_check" CHECK ("categories"."color" in ('purple', 'orange', 'green', 'amber', 'pink', 'olive', 'slate')),
	CONSTRAINT "categories_color_rule_check" CHECK (("categories"."color" is not null) = ("categories"."parent_id" is null and "categories"."kind" = 'expense'))
);
--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_fk" FOREIGN KEY ("user_id","kind","parent_id") REFERENCES "public"."categories"("user_id","kind","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_top_name_key" ON "categories" USING btree ("user_id",lower("name")) WHERE "categories"."parent_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_sub_name_key" ON "categories" USING btree ("parent_id",lower("name")) WHERE "categories"."parent_id" is not null;