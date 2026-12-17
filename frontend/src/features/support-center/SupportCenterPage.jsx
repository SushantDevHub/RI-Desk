import { useNavigate, useSearchParams } from 'react-router-dom';
import SupportCenter from './SupportCenter.jsx';

export default function SupportCenterPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const tabParam = searchParams.get('tab');
  const ticketParam = searchParams.get('ticket') || '';
  const initialTab = tabParam === 'track' ? 'track' : 'raise';
  const showModeSwitcher = tabParam !== 'track' && tabParam !== 'raise';

  return (
    <SupportCenter
      initialTab={initialTab}
      initialTicketId={ticketParam}
      onBack={() => navigate('/login')}
      backLabel="Back to Login"
      embedded={false}
      showModeSwitcher={showModeSwitcher}
    />
  );
}
