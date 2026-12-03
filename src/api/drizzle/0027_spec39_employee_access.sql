-- SPEC-39: per-employee access on top of the role (employee_permission + audit), and a login-to-employee link (user.staff_id).
CREATE TABLE "employee_permission" (
	"staff_id" varchar(30) NOT NULL,
	"permission" varchar(40) NOT NULL,
	"effect" varchar(10) NOT NULL,
	CONSTRAINT "employee_permission_staff_id_permission_pk" PRIMARY KEY("staff_id","permission"),
	CONSTRAINT "employee_permission_effect_chk" CHECK (effect IN ('GRANT', 'REVOKE')),
	CONSTRAINT "employee_permission_permission_chk" CHECK (permission IN ('company.create', 'company.view', 'company.edit', 'contacts.view', 'contacts.edit', 'commercial.view', 'commercial.edit', 'payroll.view', 'payroll.edit', 'documents.view', 'documents.upload', 'agreement.edit', 'alerts.ack', 'export.data', 'contacts.export', 'hmrc.view', 'hmrc.upload', 'hmrc.sensitive'))
);
--> statement-breakpoint
CREATE TABLE "employee_permission_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"staff_id" varchar(30) NOT NULL,
	"grants" jsonb NOT NULL,
	"revokes" jsonb NOT NULL,
	"changed_by" uuid NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "staff_id" varchar(30);--> statement-breakpoint
ALTER TABLE "employee_permission" ADD CONSTRAINT "employee_permission_staff_id_hmrc_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."hmrc"("staff_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_permission_audit" ADD CONSTRAINT "employee_permission_audit_changed_by_user_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "employee_permission_audit_staff_idx" ON "employee_permission_audit" USING btree ("staff_id");--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_staff_id_hmrc_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."hmrc"("staff_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_staff_id_unique" UNIQUE("staff_id");