// database/models/StockMovement.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class StockMovementModel extends Model {
  static table = 'stock_movements';

  @field('product_id') productId;
  @field('quantity') quantity;
  @field('movement_type') movementType;
  @field('reason') reason;
  @field('notes') notes;
  @date('occurred_at') occurredAt;
  @field('is_backdated') isBackdated;
  @date('created_at') createdAt;
  @field('synced') synced;
}
