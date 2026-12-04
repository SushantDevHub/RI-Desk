export const EXTRAS_SUBMENUS = [
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    summary: 'Configure your Personal WhatsApp GET/POST API URL and notification settings.',
  },
  {
    key: 'email',
    label: 'Email',
    summary: 'Configure SMTP / Email provider credentials and notification settings.',
  },
];

export function getExtrasSubTabFromPath(pathname = '') {
  const p = String(pathname || '').toLowerCase();
  if (p.includes('/extras/email')) return 'email';
  return 'whatsapp';
}
