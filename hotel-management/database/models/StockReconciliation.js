// database/models/StockReconciliation.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class StockReconciliationModel extends Model {
  static table = 'stock_reconciliations';

  @field('product_id') productId;
  @field('system_quantity') systemQuantity;
  @field('counted_quantity') countedQuantity;
  @field('difference') difference;
  @field('status') status;
  @date('counted_at') countedAt;
  @field('counted_by_id') countedById;
  @field('approved_by_id') approvedById;
  @date('approved_at') approvedAt;
  @field('notes') notes;
  @field('client_id') clientId;
  @date('occurred_at') occurredAt;
  @field('is_backdated') isBackdated;
  @date('created_at') createdAt;
  @date('updated_at') updatedAt;
  @field('synced') synced;
}
