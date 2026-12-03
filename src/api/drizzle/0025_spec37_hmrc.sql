CREATE TABLE "hmrc" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"staff_id" varchar(30) NOT NULL,
	"staff_name" varchar(150) NOT NULL,
	"phone" varchar(20),
	"email" varchar(255),
	"date_of_joining" date,
	"designation" varchar(150),
	"gender" varchar(20),
	"blood_group" varchar(10),
	"date_of_birth" date,
	"marital_status" varchar(20),
	"uan_number" varchar(30),
	"aadhar_number" varchar(20),
	"pan_number" varchar(15),
	"esi_number" varchar(30),
	"pf_number" varchar(40),
	"bank_name" varchar(100),
	"bank_account_number" varchar(40),
	"bank_account_name" varchar(150),
	"bank_ifsc" varchar(20),
	"branch" varchar(100),
	"department" varchar(100),
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hmrc_staff_id_unique" UNIQUE("staff_id")
);
--> statement-breakpoint
ALTER TABLE "role_permission" DROP CONSTRAINT "role_permission_permission_chk";--> statement-breakpoint
ALTER TABLE "hmrc" ADD CONSTRAINT "hmrc_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hmrc_department_idx" ON "hmrc" USING btree ("department");--> statement-breakpoint
CREATE INDEX "hmrc_branch_idx" ON "hmrc" USING btree ("branch");--> statement-breakpoint
ALTER TABLE "role_permission" ADD CONSTRAINT "role_permission_permission_chk" CHECK (permission IN ('company.create', 'company.view', 'company.edit', 'contacts.view', 'contacts.edit', 'commercial.view', 'commercial.edit', 'payroll.view', 'payroll.edit', 'documents.view', 'documents.upload', 'agreement.edit', 'alerts.ack', 'export.data', 'contacts.export', 'hmrc.view', 'hmrc.upload', 'hmrc.sensitive'));--> statement-breakpoint
-- SPEC-37: HR keeps the staff register by default (view + upload); full sensitive numbers stay Admin only.
INSERT INTO "role_permission" ("role", "permission") VALUES
  ('HR', 'hmrc.view'),
  ('HR', 'hmrc.upload')
ON CONFLICT DO NOTHING;