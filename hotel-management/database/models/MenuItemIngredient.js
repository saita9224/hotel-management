// database/models/MenuItemIngredient.js
import { Model } from '@nozbe/watermelondb';
import { field } from '@nozbe/watermelondb/decorators';

export class MenuItemIngredientModel extends Model {
  static table = 'menu_item_ingredients';
  static associations = {
    menu_items: { type: 'belongs_to', key: 'item_id' },
  };

  @field('item_id') itemId;
  @field('product_id') productId;
  @field('client_id') clientId;
  @field('product_name') productName;
  @field('unit') unit;
  @field('quantity') quantity;
}
