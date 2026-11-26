-- Copy the complete dependent graph before replacing its parents. D1 applies this migration atomically.
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`service_key` text,
	`sort_order` integer NOT NULL,
	`show_in_portfolio` integer NOT NULL,
	`offer_for_inquiries` integer NOT NULL,
	CONSTRAINT "category_name" CHECK(length(trim("categories"."name")) BETWEEN 1 AND 40 AND "categories"."name"=trim("categories"."name") AND "categories"."normalized_name"<>'general'),
	CONSTRAINT "category_position" CHECK("categories"."sort_order">=0),
	CONSTRAINT "category_flags" CHECK("categories"."show_in_portfolio" IN (0,1) AND "categories"."offer_for_inquiries" IN (0,1)),
	CONSTRAINT "category_service" CHECK("categories"."service_key" IS (CASE "categories"."id" WHEN '01K00000000000000000000001' THEN 'maternity' WHEN '01K00000000000000000000002' THEN 'newborn' WHEN '01K00000000000000000000003' THEN 'family' END) AND ("categories"."service_key" IS NULL OR ("categories"."show_in_portfolio"=1 AND "categories"."offer_for_inquiries"=1)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_normalized_name_unique` ON `categories` (`normalized_name`);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_service_key_unique` ON `categories` (`service_key`);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_sort_order_unique` ON `categories` (`sort_order`);
--> statement-breakpoint
INSERT INTO categories (id,name,normalized_name,service_key,sort_order,show_in_portfolio,offer_for_inquiries)
VALUES ('01K00000000000000000000001','Maternity','maternity','maternity',0,1,1),
       ('01K00000000000000000000002','Newborn','newborn','newborn',1,1,1),
       ('01K00000000000000000000003','Family','family','family',2,1,1);
--> statement-breakpoint
CREATE TABLE `v1_gallery_images` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text,
	`alt_text` text NOT NULL,
	`sort_order` integer NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`original_mime` text NOT NULL,
	`original_bytes` integer NOT NULL,
	`original_width` integer NOT NULL,
	`original_height` integer NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "gallery_alt" CHECK(length(trim("v1_gallery_images"."alt_text")) BETWEEN 1 AND 200),
	CONSTRAINT "gallery_pixels" CHECK("v1_gallery_images"."width" BETWEEN 1 AND 2000 AND "v1_gallery_images"."height" BETWEEN 1 AND 2000 AND "v1_gallery_images"."original_width" BETWEEN 1 AND 16384 AND "v1_gallery_images"."original_height" BETWEEN 1 AND 16384 AND "v1_gallery_images"."original_width" * "v1_gallery_images"."original_height" <= 40000000),
	CONSTRAINT "gallery_bytes" CHECK("v1_gallery_images"."original_bytes" BETWEEN 1 AND 10485760),
	CONSTRAINT "gallery_mime" CHECK("v1_gallery_images"."original_mime" IN ('image/jpeg','image/png','image/webp'))
);
--> statement-breakpoint
CREATE TABLE `v1_clients` (
	`id` text PRIMARY KEY NOT NULL,
	`first_name` text NOT NULL,
	`last_name` text NOT NULL,
	`email` text NOT NULL,
	`phone` text,
	`session_type_id` text NOT NULL,
	`sharing_revision` text DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`session_date` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`session_type_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "client_revision" CHECK(length("v1_clients"."sharing_revision")=32 AND "v1_clients"."sharing_revision" NOT GLOB '*[^a-f0-9]*'),
	CONSTRAINT "client_lengths" CHECK(length(trim("v1_clients"."first_name")) BETWEEN 1 AND 80 AND length(trim("v1_clients"."last_name")) BETWEEN 1 AND 80 AND length("v1_clients"."notes")<=4000)
);
--> statement-breakpoint
CREATE TABLE `v1_client_checklist_state` (
	`client_id` text NOT NULL,
	`item_id` text NOT NULL,
	`completed_at` text,
	PRIMARY KEY(`client_id`, `item_id`),
	FOREIGN KEY (`client_id`) REFERENCES `v1_clients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `checklist_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `v1_questionnaire_invites` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`questions_snapshot` text NOT NULL,
	`sent_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`submitted_at` text,
	FOREIGN KEY (`client_id`) REFERENCES `v1_clients`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "invite_hash" CHECK(length("v1_questionnaire_invites"."token_hash")=64),
	CONSTRAINT "invite_snapshot" CHECK(json_valid("v1_questionnaire_invites"."questions_snapshot"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX v1_invite_client ON v1_questionnaire_invites (id,client_id);
--> statement-breakpoint
CREATE TABLE `v1_questionnaire_responses` (
	`invite_id` text PRIMARY KEY NOT NULL,
	`answers` text NOT NULL,
	`submitted_at` text NOT NULL,
	FOREIGN KEY (`invite_id`) REFERENCES `v1_questionnaire_invites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "response_json" CHECK(json_valid("v1_questionnaire_responses"."answers"))
);
--> statement-breakpoint
CREATE TABLE `v1_client_emails` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`template_id` text,
	`questionnaire_invite_id` text,
	`subject` text NOT NULL,
	`body` text NOT NULL,
	`gmail_message_id` text NOT NULL,
	`sent_at` text NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `v1_clients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`template_id`) REFERENCES `email_templates`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`questionnaire_invite_id`,`client_id`) REFERENCES `v1_questionnaire_invites`(`id`,`client_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO v1_gallery_images
    (id,category_id,alt_text,sort_order,width,height,original_mime,original_bytes,original_width,original_height,created_at,updated_at)
SELECT g.id, CASE WHEN g.tag='general' THEN NULL ELSE coalesce(c.id,'unmapped-category') END,
       g.alt_text,g.sort_order,g.width,g.height,g.original_mime,g.original_bytes,g.original_width,g.original_height,g.created_at,g.updated_at
FROM gallery_images g LEFT JOIN categories c ON c.service_key=g.tag;
--> statement-breakpoint
INSERT INTO v1_clients
    (id,first_name,last_name,email,phone,session_type_id,session_date,notes,created_at,updated_at)
SELECT p.id,p.first_name,p.last_name,p.email,p.phone,c.id,p.session_date,p.notes,p.created_at,p.updated_at
FROM clients p LEFT JOIN categories c ON c.service_key=p.shoot_type;
--> statement-breakpoint
INSERT INTO v1_client_checklist_state (client_id,item_id,completed_at)
SELECT client_id,item_id,completed_at FROM client_checklist_state;
--> statement-breakpoint
INSERT INTO v1_questionnaire_invites (id,client_id,token_hash,questions_snapshot,sent_at,expires_at,submitted_at)
SELECT id,client_id,token_hash,questions_snapshot,sent_at,expires_at,submitted_at FROM questionnaire_invites;
--> statement-breakpoint
INSERT INTO v1_questionnaire_responses (invite_id,answers,submitted_at)
SELECT invite_id,answers,submitted_at FROM questionnaire_responses;
--> statement-breakpoint
INSERT INTO v1_client_emails (id,client_id,template_id,questionnaire_invite_id,subject,body,gmail_message_id,sent_at)
SELECT id,client_id,template_id,questionnaire_invite_id,subject,body,gmail_message_id,sent_at FROM client_emails;
--> statement-breakpoint
DROP TABLE client_emails;
--> statement-breakpoint
DROP TABLE questionnaire_responses;
--> statement-breakpoint
DROP TABLE questionnaire_invites;
--> statement-breakpoint
DROP TABLE client_checklist_state;
--> statement-breakpoint
DROP TABLE clients;
--> statement-breakpoint
DROP TABLE gallery_images;
--> statement-breakpoint
ALTER TABLE v1_gallery_images RENAME TO gallery_images;
--> statement-breakpoint
ALTER TABLE v1_clients RENAME TO clients;
--> statement-breakpoint
ALTER TABLE v1_client_checklist_state RENAME TO client_checklist_state;
--> statement-breakpoint
ALTER TABLE v1_questionnaire_invites RENAME TO questionnaire_invites;
--> statement-breakpoint
ALTER TABLE v1_questionnaire_responses RENAME TO questionnaire_responses;
--> statement-breakpoint
ALTER TABLE v1_client_emails RENAME TO client_emails;
--> statement-breakpoint
CREATE UNIQUE INDEX `gallery_images_sort_order_unique` ON `gallery_images` (`sort_order`);
--> statement-breakpoint
CREATE INDEX `gallery_category` ON `gallery_images` (`category_id`);
--> statement-breakpoint
CREATE TRIGGER gallery_capacity BEFORE INSERT ON gallery_images
WHEN (SELECT COUNT(*) FROM gallery_images) >= 60
BEGIN SELECT RAISE(ABORT, 'gallery_full'); END;
--> statement-breakpoint
CREATE INDEX `clients_session_type` ON `clients` (`session_type_id`);
--> statement-breakpoint
CREATE INDEX `clients_name` ON `clients` (`last_name`,`first_name`);
--> statement-breakpoint
CREATE UNIQUE INDEX `questionnaire_invites_token_hash_unique` ON `questionnaire_invites` (`token_hash`);
--> statement-breakpoint
CREATE UNIQUE INDEX `invite_client` ON `questionnaire_invites` (`id`,`client_id`);
--> statement-breakpoint
CREATE INDEX `invites_by_client` ON `questionnaire_invites` (`client_id`);
--> statement-breakpoint
CREATE INDEX `emails_by_client` ON `client_emails` (`client_id`,`sent_at`);
--> statement-breakpoint
DROP INDEX v1_invite_client;
--> statement-breakpoint
CREATE TABLE `site_content` (
	`id` integer PRIMARY KEY NOT NULL,
	`hero_image_id` text,
	`home_intro_md` text NOT NULL,
	`service_area` text NOT NULL,
	`social_links` text DEFAULT '[]' NOT NULL,
	`description_overrides` text DEFAULT '{}' NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`categories_revision` text DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`testimonials_revision` text DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`home_revision` text DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`descriptions_revision` text DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`social_revision` text DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`pricing_revision` text DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`faq_revision` text DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`about_revision` text DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`maternity_revision` text DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`newborn_revision` text DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`family_revision` text DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	FOREIGN KEY (`hero_image_id`) REFERENCES `gallery_images`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "content_singleton" CHECK("site_content"."id"=1),
	CONSTRAINT "home_text" CHECK(length(trim("site_content"."home_intro_md"))>=1 AND length("site_content"."home_intro_md")<=1200 AND length(trim("site_content"."service_area"))>=1 AND length("site_content"."service_area")<=200),
	CONSTRAINT "content_json" CHECK(json_type("site_content"."social_links")='array' AND json_array_length("site_content"."social_links")<=8 AND json_type("site_content"."description_overrides")='object')
);
--> statement-breakpoint
CREATE TABLE `testimonials` (
	`id` text PRIMARY KEY NOT NULL,
	`quote` text NOT NULL,
	`attribution` text NOT NULL,
	`sort_order` integer NOT NULL,
	`permission_confirmed_at` text NOT NULL,
	CONSTRAINT "testimonial_text" CHECK(length(trim("testimonials"."quote"))>=1 AND length("testimonials"."quote")<=600 AND length(trim("testimonials"."attribution"))>=1 AND length("testimonials"."attribution")<=80),
	CONSTRAINT "testimonial_order" CHECK("testimonials"."sort_order">=0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `testimonials_sort_order_unique` ON `testimonials` (`sort_order`);
--> statement-breakpoint
CREATE TABLE `client_session_details` (
	`client_id` text PRIMARY KEY NOT NULL,
	`client_message` text DEFAULT '' NOT NULL,
	`recipient_email` text,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "detail_lengths" CHECK(length("client_session_details"."client_message")<=2000 AND ("client_session_details"."recipient_email" IS NULL OR length("client_session_details"."recipient_email") BETWEEN 1 AND 254))
);
--> statement-breakpoint
CREATE TABLE `client_session_links` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`generation_id` text NOT NULL,
	`token_hash` text,
	`recipient_hash` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`retired_at` text,
	`send_times` text DEFAULT '[]' NOT NULL,
	`wrong_times` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "session_link_state" CHECK(("client_session_links"."retired_at" IS NULL AND "client_session_links"."token_hash" IS NOT NULL AND length("client_session_links"."token_hash")=64 AND "client_session_links"."recipient_hash" IS NOT NULL AND length("client_session_links"."recipient_hash")=64) OR ("client_session_links"."retired_at" IS NOT NULL AND "client_session_links"."token_hash" IS NULL AND "client_session_links"."recipient_hash" IS NULL)),
	CONSTRAINT "session_link_times" CHECK(json_type("client_session_links"."send_times")='array' AND json_array_length("client_session_links"."send_times")<=5 AND json_type("client_session_links"."wrong_times")='array' AND json_array_length("client_session_links"."wrong_times")<=10)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `client_session_links_client_id_unique` ON `client_session_links` (`client_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `client_session_links_token_hash_unique` ON `client_session_links` (`token_hash`);
--> statement-breakpoint
CREATE TABLE `client_session_codes` (
	`link_id` text PRIMARY KEY NOT NULL,
	`issuance_id` text NOT NULL,
	`code_hash` text NOT NULL,
	`requested_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`used_at` text,
	FOREIGN KEY (`link_id`) REFERENCES `client_session_links`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "session_code_hash" CHECK(length("client_session_codes"."code_hash")=64)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `client_session_codes_issuance_id_unique` ON `client_session_codes` (`issuance_id`);
--> statement-breakpoint
CREATE INDEX `session_code_expiry` ON `client_session_codes` (`expires_at`);
--> statement-breakpoint
CREATE TABLE `client_session_grants` (
	`grant_hash` text PRIMARY KEY NOT NULL,
	`link_id` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`expires_at` text NOT NULL,
	FOREIGN KEY (`link_id`) REFERENCES `client_session_links`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "session_grant_hash" CHECK(length("client_session_grants"."grant_hash")=64)
);
--> statement-breakpoint
CREATE INDEX `session_grants_by_link` ON `client_session_grants` (`link_id`);
--> statement-breakpoint
CREATE INDEX `session_grant_expiry` ON `client_session_grants` (`expires_at`);
--> statement-breakpoint
CREATE TABLE `verification_history_receipts` (
	`issuance_id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`reserved_at` text NOT NULL,
	`gmail_message_id` text,
	`accepted_at` text,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "verification_accepted" CHECK(("verification_history_receipts"."gmail_message_id" IS NULL)=("verification_history_receipts"."accepted_at" IS NULL))
);
--> statement-breakpoint
CREATE INDEX `verification_receipts_client` ON `verification_history_receipts` (`client_id`);
--> statement-breakpoint
CREATE INDEX `verification_receipts_reserved` ON `verification_history_receipts` (`reserved_at`);
--> statement-breakpoint
INSERT INTO site_content (id,home_intro_md,service_area) VALUES
    (1,'Photography by Rebekah, celebrating the people and moments you hold close.','Connecticut');
