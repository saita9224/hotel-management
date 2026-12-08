// database/models/StockMovementReason.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class StockMovementReasonModel extends Model {
  static table = 'stock_movement_reasons';

  @field('code') code;
  @field('name') name;
  @field('applies_to_in') appliesToIn;
  @field('applies_to_out') appliesToOut;
  @field('requires_expense') requiresExpense;
  @field('is_sale_related') isSaleRelated;
  @field('requires_verification') requiresVerification;
  @field('verification_permission') verificationPermission;
  @field('category') category;
  @field('consumption_type') consumptionType;
  @field('sort_order') sortOrder;
  @field('is_system') isSystem;
  @field('is_active') isActive;
  @field('reason_products') reasonProducts;
  @field('client_id') clientId;
  @date('created_at') createdAt;
  @date('updated_at') updatedAt;
  @field('synced') synced;
}
