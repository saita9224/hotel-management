// database/models/MenuItem.js
import { Model } from '@nozbe/watermelondb';
import { field, date, children } from '@nozbe/watermelondb/decorators';

export class MenuItemModel extends Model {
  static table = 'menu_items';
  static associations = {
    menu_item_ingredients: { type: 'has_many', foreignKey: 'item_id' },
  };

  @field('name') name;
  @field('emoji') emoji;
  @field('price') price;
  @field('is_available') isAvailable;
  @field('is_pinned') isPinned;
  @field('category') category;
  @field('has_inventory') hasInventory;
  @field('product_id') productId;
  @field('client_id') clientId;
  @field('stock_reason_id') stockReasonId;
  @field('is_recipe') isRecipe;
  @field('recipe_cost') recipeCost;
  @field('order_count') orderCount;
  @date('created_at') createdAt;
  @date('updated_at') updatedAt;
  @field('synced') synced;

  @children('menu_item_ingredients') ingredients;
}
