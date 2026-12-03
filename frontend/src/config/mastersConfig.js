export const MASTERS_SUBMENUS = [
  {
    key: 'category',
    label: 'Category',
    summary: 'Manage ticket categories, provider links, and transaction field rules.',
    ready: true,
  },
  {
    key: 'status',
    label: 'Status',
    summary: 'Configure status options for Tickets, Clients, and Employees.',
    ready: true,
  },
  {
    key: 'designation',
    label: 'Designation',
    summary: 'Manage employee job titles, codes, and departments.',
    ready: true,
  },
  {
    key: 'services',
    label: 'Services',
    summary: 'Maintain the subscribed services catalog used on Client profiles and filters.',
    ready: false,
  },
  {
    key: 'features',
    label: 'Features',
    summary: 'Maintain add-on client features and capability tags.',
    ready: false,
  },
];

export function getMastersSubTabFromPath(pathname = '') {
  const parts = String(pathname || '')
    .toLowerCase()
    .split('/')
    .filter(Boolean);
  const idx = parts.indexOf('masters');
  const candidate = idx !== -1 ? parts[idx + 1] : '';
  return MASTERS_SUBMENUS.some((item) => item.key === candidate)
    ? candidate
    : 'category';
}
