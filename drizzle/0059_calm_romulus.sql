DROP INDEX "pos_payment_allocations_order_unique";--> statement-breakpoint
DROP INDEX "pos_payment_allocations_receipt_unique";--> statement-breakpoint
DROP INDEX "pos_payments_order_unique";--> statement-breakpoint
DROP INDEX "pos_payments_receipt_unique";--> statement-breakpoint
CREATE INDEX "pos_payment_allocations_order_idx" ON "pos_payment_allocations" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "pos_payment_allocations_receipt_idx" ON "pos_payment_allocations" USING btree ("receipt_id");--> statement-breakpoint
CREATE INDEX "pos_payments_order_idx" ON "pos_payments" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "pos_payments_receipt_idx" ON "pos_payments" USING btree ("receipt_id");