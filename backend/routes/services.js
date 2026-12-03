import { createCatalogRouter } from './createCatalogRouter.js';
import { servicesStore } from '../utils/masterCatalogStore.js';

export default createCatalogRouter({
  store: servicesStore,
  entityLabel: 'Service',
  listKey: 'services',
  itemKey: 'service',
});
