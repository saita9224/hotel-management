// database/models/Category.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class CategoryModel extends Model {
  static table = 'categories';

  @field('name') name;
  @date('updated_at') updatedAt;
  @field('synced') synced;
}
