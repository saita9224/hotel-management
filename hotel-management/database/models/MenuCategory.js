// database/models/MenuCategory.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class MenuCategoryModel extends Model {
  static table = 'menu_categories';

  @field('key') key;
  @field('label') label;
  @date('created_at') createdAt;
  @date('updated_at') updatedAt;
  @field('synced') synced;
}
