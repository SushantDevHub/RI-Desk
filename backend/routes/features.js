import { createCatalogRouter } from './createCatalogRouter.js';
import { featuresStore } from '../utils/masterCatalogStore.js';

export default createCatalogRouter({
  store: featuresStore,
  entityLabel: 'Feature',
  listKey: 'features',
  itemKey: 'feature',
});
